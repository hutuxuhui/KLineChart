/**
 * A 股 4.30 模拟数据生成器 v3
 *
 * 严格遵循 A 股涨跌停规则：
 * - 主板 10%、科创/创业板 20%、北交所 30%
 * - 涨停股：触及涨停板后封板或高位震荡
 * - 炸板股：触及涨停板后大幅回落
 * - 跌停股：触及跌停板后低位徘徊
 * - 每只股票的开盘价接近 prevClose（±2% 跳空）
 */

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

// ===== 4.30 交易时间戳（48 根 5 分钟线） =====
const TEST_Y = 2026; const TEST_M = 4; const TEST_D = 30
const MORNING: number[] = []
for (let i = 0; i < 24; i++) MORNING.push(Date.UTC(TEST_Y, TEST_M - 1, TEST_D, 1, 35 + i * 5, 0))
const AFTERNOON: number[] = []
for (let i = 0; i < 24; i++) AFTERNOON.push(Date.UTC(TEST_Y, TEST_M - 1, TEST_D, 5, 5 + i * 5, 0))
const ALL_TIMESTAMPS = [...MORNING, ...AFTERNOON]

// ===== 伪随机数 =====
function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

function clamp(v: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, v)) }

// ===== 股票配置 =====
type StockType = 'limitUp' | 'breakBoard' | 'limitDown'

interface StockSpec {
  symbol: string; name: string; market: string
  limitRate: number; prevClose: number; circulationCap: number
  type: StockType
  /** 开盘跳空幅度（相对 prevClose） */
  gapOpen: number
}

const STOCKS: StockSpec[] = [
  // ======== 10 只涨停股 ========
  { symbol: '603095', name: '越剑智能', market: 'sh', limitRate: 0.10, prevClose: 18.00, circulationCap: 46, type: 'limitUp', gapOpen: 0.025 },
  { symbol: '600379', name: '宝光股份', market: 'sh', limitRate: 0.10, prevClose: 12.50, circulationCap: 38, type: 'limitUp', gapOpen: 0.03 },
  { symbol: '603399', name: '永杉锂业', market: 'sh', limitRate: 0.10, prevClose: 19.50, circulationCap: 75, type: 'limitUp', gapOpen: 0.02 },
  { symbol: '002081', name: '金螳螂', market: 'sz', limitRate: 0.10, prevClose: 8.30, circulationCap: 210, type: 'limitUp', gapOpen: 0.01 },
  { symbol: '002192', name: '融捷股份', market: 'sz', limitRate: 0.10, prevClose: 58.00, circulationCap: 145, type: 'limitUp', gapOpen: 0.015 },
  { symbol: '002645', name: '华宏科技', market: 'sz', limitRate: 0.10, prevClose: 10.80, circulationCap: 32, type: 'limitUp', gapOpen: 0.02 },
  { symbol: '688256', name: '寒武纪', market: 'kcb', limitRate: 0.20, prevClose: 148.00, circulationCap: 550, type: 'limitUp', gapOpen: 0.04 },
  { symbol: '603030', name: '全筑股份', market: 'sh', limitRate: 0.10, prevClose: 6.50, circulationCap: 28, type: 'limitUp', gapOpen: 0.03 },
  { symbol: '002989', name: '中天精装', market: 'sz', limitRate: 0.10, prevClose: 14.20, circulationCap: 22, type: 'limitUp', gapOpen: 0.015 },
  { symbol: '603698', name: '航天工程', market: 'sh', limitRate: 0.10, prevClose: 16.00, circulationCap: 48, type: 'limitUp', gapOpen: 0.02 },

  // ======== 5 只炸板股 ========
  { symbol: '002842', name: '翔鹭钨业', market: 'sz', limitRate: 0.10, prevClose: 15.00, circulationCap: 42, type: 'breakBoard', gapOpen: 0.04 },
  { symbol: '300632', name: '光莆股份', market: 'cyb', limitRate: 0.20, prevClose: 22.00, circulationCap: 52, type: 'breakBoard', gapOpen: 0.05 },
  { symbol: '688521', name: '芯原股份', market: 'kcb', limitRate: 0.20, prevClose: 45.00, circulationCap: 210, type: 'breakBoard', gapOpen: 0.04 },
  { symbol: '000628', name: '高新发展', market: 'sz', limitRate: 0.10, prevClose: 26.00, circulationCap: 62, type: 'breakBoard', gapOpen: 0.03 },
  { symbol: '002297', name: '博云新材', market: 'sz', limitRate: 0.10, prevClose: 9.00, circulationCap: 36, type: 'breakBoard', gapOpen: 0.035 },

  // ======== 5 只跌停股 ========
  { symbol: '000639', name: 'ST西王', market: 'sz', limitRate: 0.10, prevClose: 3.20, circulationCap: 14, type: 'limitDown', gapOpen: -0.05 },
  { symbol: '002726', name: 'ST龙大', market: 'sz', limitRate: 0.10, prevClose: 5.50, circulationCap: 28, type: 'limitDown', gapOpen: -0.04 },
  { symbol: '001896', name: '豫能控股', market: 'sz', limitRate: 0.10, prevClose: 8.20, circulationCap: 120, type: 'limitDown', gapOpen: -0.04 },
  { symbol: '600821', name: '金开新能', market: 'sh', limitRate: 0.10, prevClose: 8.60, circulationCap: 168, type: 'limitDown', gapOpen: -0.03 },
  { symbol: '002210', name: '飞马国际', market: 'sz', limitRate: 0.10, prevClose: 4.50, circulationCap: 22, type: 'limitDown', gapOpen: -0.05 },
]

// ===== 分钟线生成 =====

interface PricePath {
  /** 0~1 之间的进度，1=涨停价，-1=跌停价，0=prevClose */
  position: number
  /** 日内随机波动幅度（相对 prevClose） */
  noise: number
}

/**
 * 生成 48 根 5 分钟 K 线的价格路径
 * 每根线的 position 定义了该 5 分钟区间收盘价的目标位置
 */
function makePricePath(stock: StockSpec, rng: () => number): PricePath[] {
  const paths: PricePath[] = []
  const limitUpPrice = stock.prevClose * (1 + stock.limitRate)
  const limitDownPrice = stock.prevClose * (1 - stock.limitRate)
  const N = 48

  if (stock.type === 'limitUp') {
    // 涨停：早盘快速拉升至涨停，封板后高位微幅波动
    const rallyEnd = 8 + Math.floor(rng() * 6) // 第 8~14 根触及涨停（约 10:10~10:40）
    const rallySpeed = 1.0 / rallyEnd
    for (let i = 0; i < N; i++) {
      let pos: number
      if (i < rallyEnd) {
        // 拉升阶段：从 gapOpen 位置加速到涨停
        const t = i / rallyEnd
        const base = stock.gapOpen / stock.limitRate
        // 使用二次曲线模拟加速拉升
        pos = base + (1.0 - base) * (t * t * (3 - 2 * t)) + (rng() - 0.5) * 0.08
      } else {
        // 封板阶段：在涨停价附近微幅震荡
        pos = 0.97 + rng() * 0.03
      }
      pos = clamp(pos, -1, 1)
      paths.push({ position: pos, noise: (1 - i / N) * 0.03 + 0.005 })
    }
  } else if (stock.type === 'breakBoard') {
    // 炸板：早盘拉涨停 → 开板回落 → 尾盘再尝试或继续回落
    const boardTime = 6 + Math.floor(rng() * 5) // 第 6~11 根触板
    const breakTime = boardTime + 3 + Math.floor(rng() * 5) // 触板后 3~8 根开始炸
    for (let i = 0; i < N; i++) {
      let pos: number
      if (i < boardTime) {
        // 拉升
        const t = i / boardTime
        const base = stock.gapOpen / stock.limitRate
        pos = base + (1.0 - base) * t * t + (rng() - 0.5) * 0.06
      } else if (i < breakTime) {
        // 封板震荡
        pos = 0.95 + rng() * 0.05
      } else if (i < breakTime + 8) {
        // 炸板回落
        const t = (i - breakTime) / 8
        pos = 0.98 - t * 0.7 - rng() * 0.1
      } else {
        // 尾盘低位震荡
        pos = 0.15 + rng() * 0.25
      }
      pos = clamp(pos, -1, 1)
      paths.push({ position: pos, noise: 0.01 + rng() * 0.04 })
    }
  } else {
    // 跌停：低开后持续下跌，触及跌停后低位徘徊
    const dropEnd = 8 + Math.floor(rng() * 8) // 第 8~16 根触及跌停
    for (let i = 0; i < N; i++) {
      let pos: number
      if (i < dropEnd) {
        const t = i / dropEnd
        const base = Math.abs(stock.gapOpen) / stock.limitRate
        pos = -base - (1.0 - base) * t * t - (rng() - 0.3) * 0.06
      } else {
        // 跌停板附近低位震荡
        pos = -0.96 - rng() * 0.04
      }
      pos = clamp(pos, -1, 1)
      paths.push({ position: pos, noise: 0.005 + rng() * 0.025 })
    }
  }

  return paths
}

/** 将价格路径转为 5 分钟 K 线 */
function pathsToBars(stock: StockSpec, paths: PricePath[], rng: () => number): BarData[] {
  const bars: BarData[] = []
  const baseVol = stock.circulationCap * 1e4 / stock.prevClose // 粗略成交量基数

  let prevClose = stock.prevClose * (1 + stock.gapOpen)
  for (let i = 0; i < 48; i++) {
    const ts = ALL_TIMESTAMPS[i]
    const p = paths[i]
    const targetPrice = stock.prevClose * (1 + p.position * stock.limitRate)

    // 构造 OHLC，控制在该区间内的波动
    const noiseAmt = stock.prevClose * p.noise
    const open = +(prevClose + (rng() - 0.5) * noiseAmt * 0.3).toFixed(2)
    const close = +(targetPrice + (rng() - 0.5) * noiseAmt * 0.5).toFixed(2)

    // 确保不超出涨跌停价
    const limitUp = +(stock.prevClose * (1 + stock.limitRate)).toFixed(2)
    const limitDown = +(stock.prevClose * (1 - stock.limitRate)).toFixed(2)
    const clampedClose = +clamp(close, limitDown, limitUp).toFixed(2)
    const clampedOpen = +clamp(open, limitDown, limitUp).toFixed(2)

    const body = Math.abs(clampedClose - clampedOpen)
    const wick = noiseAmt * (0.5 + rng() * 0.5)
    const high = +clamp(Math.max(clampedOpen, clampedClose) + wick * rng(), limitDown, limitUp).toFixed(2)
    const low = +clamp(Math.min(clampedOpen, clampedClose) - wick * rng(), limitDown, limitUp).toFixed(2)

    // 成交量：开盘和尾盘放大，封板期间缩量
    let volMult = 1.0
    if (i < 4) volMult = 2.5 // 早盘放量
    else if (i >= 44) volMult = 1.8 // 尾盘
    else if (i >= 24 && i < 27) volMult = 1.4 // 下午开盘
    else volMult = 0.6 + rng() * 0.6

    // 封板期间缩量
    if (Math.abs(p.position) > 0.95) volMult *= 0.3

    const volume = Math.max(100, Math.round(baseVol * 0.0003 * volMult * (0.6 + rng() * 1.0)))

    bars.push({
      timestamp: ts,
      open: clampedOpen,
      high: +Math.max(high, clampedOpen, clampedClose).toFixed(2),
      low: +Math.min(low, clampedOpen, clampedClose).toFixed(2),
      close: clampedClose,
      volume
    })

    prevClose = clampedClose
  }

  return bars
}

// ===== 日K 历史生成 =====

function isWeekday(ts: number): boolean {
  const day = new Date(ts).getDay()
  return day !== 0 && day !== 6
}

function beijingMidnight(y: number, m: number, d: number): number {
  return Date.UTC(y, m - 1, d, -8, 0, 0)
}

function generateDailyBars(prevClose: number, symbol: string): BarData[] {
  const rng = mulberry32(parseInt(symbol + '99', 10))
  const bars: BarData[] = []
  const startDate = new Date(Date.UTC(2025, 3, 21))
  const endDate = new Date(Date.UTC(2026, 3, 29))

  let price = prevClose
  const dailyVol = 0.025

  const cursor = new Date(startDate)
  while (cursor <= endDate) {
    if (!isWeekday(cursor.getTime())) {
      cursor.setDate(cursor.getDate() + 1)
      continue
    }
    const ts = beijingMidnight(cursor.getFullYear(), cursor.getMonth() + 1, cursor.getDate())
    const ret = (rng() - 0.49) * dailyVol * 1.8
    const close = +(price * (1 + ret)).toFixed(2)
    const open = +(price * (1 + (rng() - 0.5) * dailyVol * 0.5)).toFixed(2)
    const body = Math.abs(close - open)
    const wick = price * dailyVol * rng() * 0.6
    const high = +Math.max(open, close, open + body * rng() + wick).toFixed(2)
    const low = +Math.min(open, close, open - body * rng() - wick).toFixed(2)
    const volume = Math.round(price * 8000 * dailyVol * (0.4 + rng() * 1.8))
    bars.push({
      timestamp: ts,
      open,
      high: +Math.max(high, open, close).toFixed(2),
      low: +Math.min(low, open, close).toFixed(2),
      close,
      volume
    })
    price = close
    cursor.setDate(cursor.getDate() + 1)
  }
  return bars
}

// ===== 主流程 =====

function main() {
  const dataDir = path.join(__dirname, '..', 'src', 'data')
  console.log('生成 20 只 A 股 4.30 模拟数据（涨停10 + 炸板5 + 跌停5）\n')

  // 清理旧文件
  for (const fname of fs.readdirSync(dataDir)) {
    if (fname.match(/^(minute|daily)_\d+\.json$/)) {
      fs.unlinkSync(path.join(dataDir, fname))
    }
  }

  const categories: Record<StockType, number> = { limitUp: 0, breakBoard: 0, limitDown: 0 }

  for (const stock of STOCKS) {
    const rng = mulberry32(parseInt(stock.symbol, 10))
    const paths = makePricePath(stock, rng)
    const minuteBars = pathsToBars(stock, paths, rng)

    // 验证
    const limitUp = +(stock.prevClose * (1 + stock.limitRate)).toFixed(2)
    const limitDown = +(stock.prevClose * (1 - stock.limitRate)).toFixed(2)
    const maxHigh = Math.max(...minuteBars.map(b => b.high))
    const minLow = Math.min(...minuteBars.map(b => b.low))
    const finalClose = minuteBars[minuteBars.length - 1].close
    const finalPct = ((finalClose - stock.prevClose) / stock.prevClose * 100).toFixed(2)

    if (maxHigh > limitUp * 1.001 || minLow < limitDown * 0.999) {
      console.error(`  ⚠ ${stock.symbol} 超出涨跌停! maxHigh=${maxHigh} limitUp=${limitUp} minLow=${minLow} limitDown=${limitDown}`)
    }

    // 写入分钟数据
    fs.writeFileSync(path.join(dataDir, `minute_${stock.symbol}.json`), JSON.stringify(minuteBars), 'utf-8')

    // 生成并写入日K
    const dailyBars = generateDailyBars(stock.prevClose, stock.symbol)
    fs.writeFileSync(path.join(dataDir, `daily_${stock.symbol}.json`), JSON.stringify(dailyBars), 'utf-8')

    categories[stock.type]++
    const typeLabel = stock.type === 'limitUp' ? '涨停' : stock.type === 'breakBoard' ? '炸板' : '跌停'
    console.log(`✓ ${stock.symbol} ${stock.name} [${typeLabel}] prevClose=${stock.prevClose} 收=${finalClose} (${finalPct}%) 涨停价=${limitUp} 日K ${dailyBars.length}条`)
  }

  // 写入 stocks.json
  const stocksJson = STOCKS.map(s => ({
    symbol: s.symbol,
    name: s.name,
    market: s.market,
    limitRate: s.limitRate,
    prevClose: s.prevClose,
    circulationCap: s.circulationCap
  }))
  fs.writeFileSync(path.join(dataDir, 'stocks.json'), JSON.stringify(stocksJson, null, 2), 'utf-8')

  console.log(`\n✓ stocks.json (${stocksJson.length} 只)`)
  console.log(`  涨停 ${categories.limitUp} 只 | 炸板 ${categories.breakBoard} 只 | 跌停 ${categories.limitDown} 只`)
  console.log('\n生成完成！')
}

main()
