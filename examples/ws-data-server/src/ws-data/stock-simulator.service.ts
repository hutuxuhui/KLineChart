import { Injectable } from '@nestjs/common'
import type { Server } from 'socket.io'
import * as fs from 'fs'
import * as path from 'path'
import { encodeBarMessage, encodeStockSummaryList, encodeTradeSignal } from './bar-encoder'
import type { StockSummaryItem } from './bar-encoder'

interface BarData {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

interface StockConfig {
  symbol: string
  name: string
  market: string
  limitRate: number
  prevClose: number
  circulationCap: number
}

interface TradingSignalPoint {
  /** minuteBars 中的索引位置 */
  index: number
  type: 'buy' | 'sell'
}

interface StockState {
  symbol: string
  name: string
  limitRate: number
  prevClose: number
  circulationCap: number
  minuteBars: BarData[]
  currentIndex: number
  dailyBar: BarData
  /** 累计成交额（close * volume 逐笔累加） */
  dailyAmount: number
  /** 当前日K合并类型（随分时信号实时更新，null=无信号） */
  dailyType: 'B' | 'S' | 'T' | null
  /** 预计算的交易信号点索引 → 信号类型 */
  signalMap: Map<number, 'buy' | 'sell'>
}

/** 加载 stocks.json 配置 */
function loadStockConfigs (): StockConfig[] {
  const filePath = path.join(__dirname, '..', 'data', 'stocks.json')
  const raw = fs.readFileSync(filePath, 'utf-8')
  return JSON.parse(raw) as StockConfig[]
}

/** 加载 5 分钟原始数据 */
function loadRawData (symbol: string): BarData[] {
  const filePath = path.join(__dirname, '..', 'data', `minute_${symbol}.json`)
  const raw = fs.readFileSync(filePath, 'utf-8')
  return JSON.parse(raw) as BarData[]
}

/**
 * 分析分钟线收盘价，找出局部极值点作为交易信号
 * 窗口半径 15 根 bar（约 15 分钟），每只股票最多 8 个信号
 */
function detectSignalPoints (minuteBars: BarData[]): TradingSignalPoint[] {
  const signals: TradingSignalPoint[] = []
  const prices = minuteBars.map(b => b.close)
  const WINDOW = 15
  const n = prices.length

  if (n < WINDOW * 2 + 1) return signals

  const candidates: { index: number; type: 'buy' | 'sell'; strength: number }[] = []

  for (let i = WINDOW; i < n - WINDOW; i++) {
    const cur = prices[i]
    const leftSlice = prices.slice(Math.max(0, i - WINDOW), i)
    const rightSlice = prices.slice(i + 1, i + 1 + WINDOW)

    const leftMin = Math.min(...leftSlice)
    const leftMax = Math.max(...leftSlice)
    const rightMin = Math.min(...rightSlice)
    const rightMax = Math.max(...rightSlice)

    // 局部最小值 → BUY（金叉买入）
    if (cur <= leftMin && cur <= rightMin) {
      const depth = ((leftMin + rightMin) / 2 - cur) / cur
      candidates.push({ index: i, type: 'buy', strength: depth })
    }

    // 局部最大值 → SELL（死叉卖出）
    if (cur >= leftMax && cur >= rightMax) {
      const height = (cur - (leftMax + rightMax) / 2) / cur
      candidates.push({ index: i, type: 'sell', strength: height })
    }
  }

  // 按强度排序，同类信号至少间隔 20 根 bar
  candidates.sort((a, b) => b.strength - a.strength)
  const usedIndices = new Set<number>()

  for (const c of candidates) {
    if (signals.length >= 8) break
    // 检查间隔
    let tooClose = false
    for (const ui of usedIndices) {
      if (Math.abs(c.index - ui) < 20) { tooClose = true; break }
    }
    if (tooClose) continue
    usedIndices.add(c.index)
    signals.push({ index: c.index, type: c.type })
  }

  // 按索引排序
  signals.sort((a, b) => a.index - b.index)
  return signals
}

/** 将 5 分钟 K 线插值为 1 分钟分时数据 */
function interpolateToMinute (k5min: BarData[]): BarData[] {
  const result: BarData[] = []
  if (k5min.length === 0) return result

  const firstBar = k5min[0]
  const openPrice = firstBar.open
  const marketOpenTs = firstBar.timestamp

  result.push({
    timestamp: marketOpenTs,
    open: openPrice,
    high: openPrice,
    low: openPrice,
    close: openPrice,
    volume: 0
  })

  const startPrice = openPrice
  const endPrice = firstBar.close
  const vol5 = (firstBar.volume ?? 0) / 5
  for (let j = 0; j < 5; j++) {
    const progress = (j + 1) / 5
    const price = +(startPrice + (endPrice - startPrice) * progress).toFixed(2)
    const ts = marketOpenTs + (j + 1) * 60 * 1000
    const prevClose2 = j === 0 ? startPrice : (result[result.length - 1]?.close ?? startPrice)
    const c = price
    result.push({
      timestamp: ts,
      open: prevClose2,
      high: Math.max(prevClose2, c),
      low: Math.min(prevClose2, c),
      close: c,
      volume: Math.round(vol5)
    })
  }

  for (let i = 1; i < k5min.length; i++) {
    const cur = k5min[i]
    const prev = k5min[i - 1]
    const periodStart = cur.timestamp
    const segStartPrice = prev.close
    const segEndPrice = cur.close
    const vol5 = (cur.volume ?? 0) / 5

    for (let j = 0; j < 5; j++) {
      const progress = (j + 1) / 5
      const price = +(segStartPrice + (segEndPrice - segStartPrice) * progress).toFixed(2)
      const ts = periodStart + (j + 1) * 60 * 1000
      const prevClose2 = j === 0 ? segStartPrice : (result[result.length - 1]?.close ?? segStartPrice)
      const c = price
      result.push({
        timestamp: ts,
        open: prevClose2,
        high: Math.max(prevClose2, c),
        low: Math.min(prevClose2, c),
        close: c,
        volume: Math.round(vol5)
      })
    }
  }

  // 补充 15:00 收盘点
  const lastRaw = k5min[k5min.length - 1]
  const lastResult = result[result.length - 1]
  if (lastResult) {
    const marketClose = new Date(lastRaw.timestamp)
    marketClose.setHours(7, 0, 0, 0)
    const closeTs = marketClose.getTime()
    if (lastResult.timestamp < closeTs) {
      const c = lastRaw.close
      result.push({
        timestamp: closeTs,
        open: c,
        high: c,
        low: c,
        close: c,
        volume: 0
      })
    }
  }

  return result
}

/** 回放日期：2026-04-30（北京时区） */
const REPLAY_DATE_MS = new Date('2026-04-30T00:00:00+08:00').getTime()

/** 从分钟数据聚合出日K */
function aggregateDailyBar (minuteBars: BarData[]): BarData {
  if (minuteBars.length === 0) {
    return { timestamp: 0, open: 0, high: 0, low: 0, close: 0, volume: 0 }
  }
  let high = minuteBars[0].high
  let low = minuteBars[0].low
  let totalVol = 0
  for (const bar of minuteBars) {
    if (bar.high > high) high = bar.high
    if (bar.low < low) low = bar.low
    totalVol += bar.volume
  }
  return {
    timestamp: minuteBars[0].timestamp,
    open: minuteBars[0].open,
    high,
    low,
    close: minuteBars[minuteBars.length - 1].close,
    volume: totalVol
  }
}

@Injectable()
export class StockSimulatorService {
  private stocks: StockState[] = []
  private timer: ReturnType<typeof setInterval> | null = null
  private currentMinute = 0
  private server: Server | null = null
  private clientCount = 0
  private running = false

  start (server: Server): void {
    this.server = server
    if (!this.running) {
      this.initStocks()
      this.running = true
      const count = this.stocks.length
      console.log(`模拟数据已启动（4.30 真实数据回放），${count} 只股票，每 3 秒推送`)
    }
    this.resumeTimer()
  }

  /** 客户端连接时调用 */
  onClientConnected (): void {
    if (this.clientCount === 0) {
      this.resumeTimer()
    }
    this.clientCount++
  }

  /** 客户端断开时调用，当无客户端时暂停定时器 */
  onClientDisconnected (): void {
    this.clientCount = Math.max(0, this.clientCount - 1)
    if (this.clientCount === 0) {
      this.pauseTimer()
      console.log('所有客户端已断开，暂停模拟器定时器')
    }
  }

  private resumeTimer (): void {
    if (this.timer !== null) return
    this.timer = setInterval(() => {
      this.tick()
    }, 3000)
  }

  private pauseTimer (): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** 广播盘前初始状态（currentMinute=0，所有股票涨跌幅=0） */
  broadcastInitialSummary (client?: Parameters<Server['to']>[0]): void {
    const server = this.server
    if (!server) return

    const summaries: StockSummaryItem[] = this.stocks.map(stock => ({
      symbol: stock.symbol,
      name: stock.name,
      price: stock.prevClose,
      changePct: 0,
      speed: 0,
      volume: 0,
      amount: 0,
      turnoverRate: 0,
      circulationCap: stock.circulationCap,
      high: stock.prevClose,
      low: stock.prevClose,
      open: stock.prevClose,
      limitRate: stock.limitRate,
      prevClose: stock.prevClose
    }))

    const encoded = encodeStockSummaryList({ currentMinute: 0, items: summaries })
    if (client) {
      server.to(client).emit('stock_summary', encoded)
    } else {
      server.to('stock_summary').emit('stock_summary', encoded)
    }
  }

  stop (): void {
    this.pauseTimer()
    this.running = false
  }

  resetStock (symbol: string): void {
    const stock = this.stocks.find(s => s.symbol === symbol)
    if (!stock) return
    stock.currentIndex = 0
    stock.dailyType = null
    const firstBar = stock.minuteBars[0]
    stock.dailyBar = {
      timestamp: REPLAY_DATE_MS,
      open: firstBar.open,
      high: firstBar.high,
      low: firstBar.low,
      close: firstBar.close,
      volume: firstBar.volume
    }
  }

  getStock (symbol: string): StockState | undefined {
    return this.stocks.find(s => s.symbol === symbol)
  }

  getDailyData (symbol: string): BarData[] {
    const filePath = path.join(__dirname, '..', 'data', `daily_${symbol}.json`)
    try {
      const raw = fs.readFileSync(filePath, 'utf-8')
      const data = JSON.parse(raw) as BarData[]
      const april30Ts = new Date('2026-04-30T00:00:00+08:00').getTime()
      return data.filter(d => d.timestamp < april30Ts)
    } catch {
      return []
    }
  }

  getInitialData (symbol: string, startMinute: number): { minuteBars: BarData[], dailyBar: BarData } {
    const stock = this.stocks.find(s => s.symbol === symbol)

    if (!stock || stock.minuteBars.length === 0) {
      return {
        minuteBars: [],
        dailyBar: { timestamp: REPLAY_DATE_MS, open: 0, high: 0, low: 0, close: 0, volume: 0 }
      }
    }

    const startIndex = Math.min(startMinute, stock.minuteBars.length)
    const minuteBars = stock.minuteBars.slice(0, startIndex)

    let dailyBar: BarData
    if (startIndex === 0) {
      const firstBar = stock.minuteBars[0]
      dailyBar = {
        timestamp: REPLAY_DATE_MS,
        open: firstBar.open,
        high: firstBar.high,
        low: firstBar.low,
        close: firstBar.close,
        volume: firstBar.volume
      }
    } else {
      dailyBar = { ...aggregateDailyBar(minuteBars), timestamp: REPLAY_DATE_MS }
    }

    return { minuteBars, dailyBar }
  }

  resetStockFrom (symbol: string, startMinute: number): BarData[] {
    const stock = this.stocks.find(s => s.symbol === symbol)
    if (!stock) return []

    const startIndex = Math.min(startMinute, stock.minuteBars.length)
    const historicalBars = stock.minuteBars.slice(0, startIndex)
    stock.currentIndex = startIndex

    stock.dailyBar = aggregateDailyBar(historicalBars.length > 0 ? historicalBars : [stock.minuteBars[0]])
    stock.dailyBar.timestamp = REPLAY_DATE_MS

    console.log(`${symbol} 已重置到第 ${startIndex} 根分钟线`)
    return historicalBars
  }

  // ===== 核心 tick =====

  private tick (): void {
    const server = this.server
    if (!server) return

    const allAdvanced = this.stocks.every(s => s.currentIndex >= s.minuteBars.length)

    if (allAdvanced) {
      this.currentMinute = 0
      for (const stock of this.stocks) {
        stock.currentIndex = 0
        const fb = stock.minuteBars[0]
        stock.dailyBar = {
          timestamp: REPLAY_DATE_MS,
          open: fb.open,
          high: fb.high,
          low: fb.low,
          close: fb.close,
          volume: fb.volume
        }
        stock.dailyAmount = 0
        stock.dailyType = null
      }
    }

    const summaries: StockSummaryItem[] = []

    for (const stock of this.stocks) {
      // 分时推送
      if (stock.currentIndex < stock.minuteBars.length) {
        const bar = stock.minuteBars[stock.currentIndex]
        server.to(`${stock.symbol}_minute_1`).emit('bar_data',
          encodeBarMessage({
            symbol: stock.symbol,
            periodType: 'minute',
            periodSpan: 1,
            data: { ...bar }
          })
        )

        // 交易信号检测：当前 bar 是否命中预计算信号点
        const signalType = stock.signalMap.get(stock.currentIndex)
        if (signalType) {
          const room = `${stock.symbol}_minute_1`
          server.to(room).emit('trade_signal',
            encodeTradeSignal({
              symbol: stock.symbol,
              periodType: 'minute',
              periodSpan: 1,
              timestamp: bar.timestamp,
              price: bar.close,
              type: signalType
            })
          )

          // 实时更新日K合并标记（跟随分时信号同步出现）
          const prevType = stock.dailyType
          const isBuy = signalType === 'buy'
          if (prevType === null) {
            stock.dailyType = isBuy ? 'B' : 'S'
          } else if ((prevType === 'B' && !isBuy) || (prevType === 'S' && isBuy)) {
            stock.dailyType = 'T'
          }
          // 否则保持 prevType 不变（B→B, S→S, T→T）

          // S 用日K最高价（图标在K线上方），B/T 用日K最低价（图标在K线下方）
          const signalPrice = stock.dailyType === 'S' ? stock.dailyBar.high : stock.dailyBar.low
          server.to(`${stock.symbol}_day_1`).emit('trade_signal',
            encodeTradeSignal({
              symbol: stock.symbol,
              periodType: 'day',
              periodSpan: 1,
              timestamp: REPLAY_DATE_MS,
              price: signalPrice,
              type: stock.dailyType!
            })
          )
        }

        // 更新日K聚合
        const dBar = stock.dailyBar
        if (bar.high > dBar.high) dBar.high = bar.high
        if (bar.low < dBar.low) dBar.low = bar.low
        dBar.close = bar.close
        dBar.volume += bar.volume

        // 累计成交额（close × volume）
        stock.dailyAmount += bar.close * bar.volume

        server.to(`${stock.symbol}_day_1`).emit('bar_data',
          encodeBarMessage({
            symbol: stock.symbol,
            periodType: 'day',
            periodSpan: 1,
            data: { ...dBar }
          })
        )

        // 构建摘要
        const price = bar.close
        const changePct = +(((price - stock.prevClose) / stock.prevClose) * 100).toFixed(2)
        const speedBar = stock.currentIndex >= 5 ? stock.minuteBars[stock.currentIndex - 5] : (stock.currentIndex > 0 ? stock.minuteBars[0] : null)
        const speed = speedBar ? +(((price - speedBar.close) / speedBar.close) * 100).toFixed(4) : 0

        const openPrice = stock.dailyBar.open
        const cumVol = dBar.volume
        const cumAmount = Math.round(stock.dailyAmount)
        const floatingShares = stock.circulationCap * 1e8 / stock.prevClose
        const turnoverRate = floatingShares > 0 ? +((cumVol / floatingShares) * 100).toFixed(4) : 0

        summaries.push({
          symbol: stock.symbol,
          name: stock.name,
          price: +price.toFixed(2),
          changePct,
          speed,
          volume: cumVol,
          amount: cumAmount,
          turnoverRate,
          circulationCap: stock.circulationCap,
          high: dBar.high,
          low: dBar.low,
          open: openPrice,
          limitRate: stock.limitRate,
          prevClose: stock.prevClose
        })

        stock.currentIndex++
      } else {
        // 该股票已回放完毕，保持最后一根的状态
        const lastBar = stock.minuteBars[stock.minuteBars.length - 1]
        const price = lastBar.close
        const changePct = +(((price - stock.prevClose) / stock.prevClose) * 100).toFixed(2)
        const dBar = stock.dailyBar
        const cumVol = dBar.volume
        const cumAmount = Math.round(stock.dailyAmount)
        const floatingShares = stock.circulationCap * 1e8 / stock.prevClose
        const turnoverRate = floatingShares > 0 ? +((cumVol / floatingShares) * 100).toFixed(4) : 0

        summaries.push({
          symbol: stock.symbol,
          name: stock.name,
          price: +price.toFixed(2),
          changePct,
          speed: 0,
          volume: cumVol,
          amount: cumAmount,
          turnoverRate,
          circulationCap: stock.circulationCap,
          high: dBar.high,
          low: dBar.low,
          open: dBar.open,
          limitRate: stock.limitRate,
          prevClose: stock.prevClose
        })
      }
    }

    const activeStock = this.stocks[0]
    if (activeStock && activeStock.currentIndex <= activeStock.minuteBars.length) {
      this.currentMinute = activeStock.currentIndex
    }

    server.to('stock_summary').emit('stock_summary',
      encodeStockSummaryList({
        currentMinute: this.currentMinute,
        items: summaries
      })
    )
  }

  // ===== 初始化 =====

  private initStocks (): void {
    const configs = loadStockConfigs()

    this.stocks = configs.map(config => {
      const raw = loadRawData(config.symbol)
      const minuteBars = interpolateToMinute(raw)

      // 预计算交易信号点
      const signalPoints = detectSignalPoints(minuteBars)
      const signalMap = new Map<number, 'buy' | 'sell'>()
      for (const sp of signalPoints) {
        signalMap.set(sp.index, sp.type)
      }

      const buyCount = signalPoints.filter(s => s.type === 'buy').length
      const sellCount = signalPoints.filter(s => s.type === 'sell').length
      console.log(`${config.symbol} ${config.name}: ${raw.length} 条 5min 线 → ${minuteBars.length} 条 1min 线 | 信号: ${buyCount}B ${sellCount}S`)

      const firstBar = minuteBars[0]
      const dailyBar: BarData = {
        timestamp: REPLAY_DATE_MS,
        open: firstBar.open,
        high: firstBar.high,
        low: firstBar.low,
        close: firstBar.close,
        volume: firstBar.volume
      }
      return {
        symbol: config.symbol,
        name: config.name,
        limitRate: config.limitRate,
        prevClose: config.prevClose,
        circulationCap: config.circulationCap,
        minuteBars,
        currentIndex: 0,
        dailyBar,
        dailyAmount: 0,
        dailyType: null,
        signalMap
      }
    })
  }
}
