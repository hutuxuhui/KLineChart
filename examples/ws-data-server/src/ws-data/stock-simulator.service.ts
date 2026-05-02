import { Injectable } from '@nestjs/common'
import type { Server } from 'socket.io'
import * as fs from 'fs'
import * as path from 'path'

interface BarData {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

interface KLineRaw {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume?: number
}

interface StockState {
  symbol: string
  name: string
  /** 1分钟分时数据（预插值） */
  minuteBars: BarData[]
  /** 当前回放索引 */
  currentIndex: number
  /** 日K：基于分钟数据聚合 */
  dailyBar: BarData
}

const STOCK_CONFIGS = [
  { symbol: '605376', name: '博迁新材' },
  { symbol: '688256', name: '寒武纪' },
  { symbol: '300885', name: '海昌新材' },
]

/** 加载 5 分钟原始数据 */
function loadRawData (symbol: string): KLineRaw[] {
  const filePath = path.join(__dirname, '..', 'data', `minute_${symbol}.json`)
  const raw = fs.readFileSync(filePath, 'utf-8')
  return JSON.parse(raw) as KLineRaw[]
}

/** 将 5 分钟 K 线插值为 1 分钟分时数据 */
function interpolateToMinute (k5min: KLineRaw[]): BarData[] {
  const result: BarData[] = []
  if (k5min.length === 0) return result

  // 9:30 开盘第一条 bar
  const firstBar = k5min[0]
  const openPrice = firstBar.open
  const marketOpenTs = firstBar.timestamp - 5 * 60 * 1000 // 9:30

  // 添加 9:30 开盘数据点（确保分时图从 9:30 开始）
  result.push({
    timestamp: marketOpenTs,
    open: openPrice,
    high: openPrice,
    low: openPrice,
    close: openPrice,
    volume: 0
  })

  // 初始 5 分钟（9:30-9:35），从开盘价到第一条 5 分钟线的收盘价
  const startPrice = openPrice
  const endPrice = firstBar.close
  const vol5 = (firstBar.volume ?? 0) / 5
  for (let j = 0; j < 5; j++) {
    const progress = (j + 1) / 5
    const price = +(startPrice + (endPrice - startPrice) * progress).toFixed(2)
    const ts = marketOpenTs + (j + 1) * 60 * 1000
    const prevClose = j === 0 ? startPrice : (result[result.length - 1]?.close ?? startPrice)
    const c = price
    result.push({
      timestamp: ts,
      open: prevClose,
      high: Math.max(prevClose, c),
      low: Math.min(prevClose, c),
      close: c,
      volume: Math.round(vol5)
    })
  }

  // 后续 5 分钟区间
  for (let i = 1; i < k5min.length; i++) {
    const cur = k5min[i]
    const prev = k5min[i - 1]
    const periodStart = cur.timestamp - 5 * 60 * 1000
    const segStartPrice = prev.close
    const segEndPrice = cur.close
    const vol5 = (cur.volume ?? 0) / 5

    for (let j = 0; j < 5; j++) {
      const progress = (j + 1) / 5
      const price = +(segStartPrice + (segEndPrice - segStartPrice) * progress).toFixed(2)
      const ts = periodStart + (j + 1) * 60 * 1000
      const prevClose = j === 0 ? segStartPrice : (result[result.length - 1]?.close ?? segStartPrice)
      const c = price
      result.push({
        timestamp: ts,
        open: prevClose,
        high: Math.max(prevClose, c),
        low: Math.min(prevClose, c),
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
    marketClose.setHours(7, 0, 0, 0) // UTC+0, 15:00 Beijing = 07:00 UTC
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

function isWeekday (ts: number): boolean {
  const d = new Date(ts)
  const day = d.getDay()
  return day !== 0 && day !== 6
}

function nextTradingDay (ts: number): Date {
  const d = new Date(ts)
  d.setDate(d.getDate() + 1)
  d.setHours(0, 0, 0, 0)
  while (!isWeekday(d.getTime())) {
    d.setDate(d.getDate() + 1)
  }
  return d
}

function marketOpen (ts: number): number {
  const d = new Date(ts)
  d.setHours(9, 30, 0, 0)
  return d.getTime()
}

@Injectable()
export class StockSimulatorService {
  private stocks: StockState[] = []
  private timer: ReturnType<typeof setInterval> | null = null
  private totalBars = 0

  start (server: Server): void {
    this.initStocks()
    console.log(`模拟数据已启动（4.30 真实数据回放），${this.stocks.length} 只股票，每 3 秒推送`)

    this.timer = setInterval(() => {
      for (const stock of this.stocks) {
        // 分时：推送下一根真实分钟线
        if (stock.currentIndex < stock.minuteBars.length) {
          const bar = stock.minuteBars[stock.currentIndex]
          server.to(`${stock.symbol}_minute_1`).emit('bar_data', {
            symbol: stock.symbol,
            periodType: 'minute',
            periodSpan: 1,
            data: { ...bar }
          })

          // 更新日K聚合值
          const dBar = stock.dailyBar
          if (bar.high > dBar.high) dBar.high = bar.high
          if (bar.low < dBar.low) dBar.low = bar.low
          dBar.close = bar.close
          dBar.volume += bar.volume

          server.to(`${stock.symbol}_day_1`).emit('bar_data', {
            symbol: stock.symbol,
            periodType: 'day',
            periodSpan: 1,
            data: { ...dBar }
          })

          stock.currentIndex++
        } else {
          // 回放完毕，跳到下一交易日继续循环
          stock.currentIndex = 0
          const today = new Date()
          today.setHours(0, 0, 0, 0)
          stock.dailyBar = {
            timestamp: today.getTime(),
            open: stock.minuteBars[0].open,
            high: stock.minuteBars[0].high,
            low: stock.minuteBars[0].low,
            close: stock.minuteBars[0].close,
            volume: 0
          }
        }
      }
      this.totalBars++
    }, 3000)
  }

  stop (): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  resetStock (symbol: string): void {
    const stock = this.stocks.find(s => s.symbol === symbol)
    if (!stock) return
    stock.currentIndex = 0
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const firstBar = stock.minuteBars[0]
    stock.dailyBar = {
      timestamp: today.getTime(),
      open: firstBar.open,
      high: firstBar.high,
      low: firstBar.low,
      close: firstBar.close,
      volume: firstBar.volume
    }
    console.log(`${symbol} 已重置到 9:30`)
  }

  /** 获取股票状态（供网关读取） */
  getStock (symbol: string): StockState | undefined {
    return this.stocks.find(s => s.symbol === symbol)
  }

  /** 加载日K历史数据（不含 4.30 测试日） */
  getDailyData (symbol: string): BarData[] {
    const filePath = path.join(__dirname, '..', 'data', `daily_${symbol}.json`)
    try {
      const raw = fs.readFileSync(filePath, 'utf-8')
      const data = JSON.parse(raw) as BarData[]
      // 过滤掉 2026-04-30 的数据（日K时间戳为北京时间 00:00）
      const april30Ts = new Date('2026-04-30T00:00:00+08:00').getTime()
      return data.filter(d => d.timestamp < april30Ts)
    } catch {
      return []
    }
  }

  /**
   * 获取初始数据（只读，不改变服务端推送状态）
   * @param symbol 股票代码
   * @param startMinute 从开盘起算的分钟数
   * @returns 截止到 startMinute 的分时历史 + 日K聚合状态
   */
  getInitialData (symbol: string, startMinute: number): { minuteBars: BarData[], dailyBar: BarData } {
    const stock = this.stocks.find(s => s.symbol === symbol)
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    if (!stock || stock.minuteBars.length === 0) {
      return {
        minuteBars: [],
        dailyBar: { timestamp: today.getTime(), open: 0, high: 0, low: 0, close: 0, volume: 0 }
      }
    }

    const startIndex = Math.min(startMinute, stock.minuteBars.length)
    const minuteBars = stock.minuteBars.slice(0, startIndex)

    let dailyBar: BarData
    if (startIndex === 0) {
      const firstBar = stock.minuteBars[0]
      dailyBar = {
        timestamp: today.getTime(),
        open: firstBar.open,
        high: firstBar.high,
        low: firstBar.low,
        close: firstBar.close,
        volume: firstBar.volume
      }
    } else {
      dailyBar = { ...aggregateDailyBar(minuteBars), timestamp: today.getTime() }
    }

    return { minuteBars, dailyBar }
  }

  /** 从盘中指定分钟数开始回放，返回该时刻之前的历史分钟线 */
  resetStockFrom (symbol: string, startMinute: number): BarData[] {
    const stock = this.stocks.find(s => s.symbol === symbol)
    if (!stock) return []

    const startIndex = Math.min(startMinute, stock.minuteBars.length)
    const historicalBars = stock.minuteBars.slice(0, startIndex)
    stock.currentIndex = startIndex

    // 日K：聚合历史分钟线，反映截止到 startIndex 的盘中状态
    stock.dailyBar = aggregateDailyBar(historicalBars.length > 0 ? historicalBars : [stock.minuteBars[0]])
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    stock.dailyBar.timestamp = today.getTime()

    console.log(`${symbol} 已重置到第 ${startIndex} 根分钟线（盘中 ${Math.floor(startIndex / 60) + 9}:${String(startIndex % 60).padStart(2, '0')} 附近）`)
    return historicalBars
  }

  private initStocks (): void {
    this.stocks = STOCK_CONFIGS.map(config => {
      const raw = loadRawData(config.symbol)
      const minuteBars = interpolateToMinute(raw)
      console.log(`${config.symbol}: 加载 ${raw.length} 条 5 分钟线，插值为 ${minuteBars.length} 条 1 分钟线`)
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      // 日K初始状态：仅反映第一根分钟线的开盘值，后续每根分钟线逐步累积
      const firstBar = minuteBars[0]
      const dailyBar: BarData = {
        timestamp: today.getTime(),
        open: firstBar.open,
        high: firstBar.high,
        low: firstBar.low,
        close: firstBar.close,
        volume: firstBar.volume
      }
      return {
        symbol: config.symbol,
        name: config.name,
        minuteBars,
        currentIndex: 0,
        dailyBar
      }
    })
  }
}
