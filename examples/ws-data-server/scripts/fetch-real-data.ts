/**
 * 从腾讯行情 API 拉取 20 只股票真实 4.30 分钟数据 + 日K历史
 *
 * 数据来源：腾讯财经行情接口
 * - 分钟线: web.ifzq.gtimg.cn/appstock/app/minute/query
 * - 日K线: web.ifzq.gtimg.cn/appstock/app/fqkline/get
 */

import * as fs from 'fs'
import * as path from 'path'
import * as https from 'https'

interface BarData {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

interface StockSpec {
  symbol: string
  name: string
  market: string
  /** 涨跌幅限制，ST 主板 5%，普通主板 10%，创业板/科创板 20% */
  limitRate: number
  /** 从日K中提取的 4.29 收盘价（昨收） */
  prevClose: number
}

// ===== 20 只股票定义 =====

const STOCKS: { symbol: string; name: string; isST: boolean }[] = [
  { symbol: '600379', name: '宝光股份', isST: false },
  { symbol: '002081', name: '金螳螂', isST: false },
  { symbol: '002192', name: '融捷股份', isST: false },
  { symbol: '002842', name: '翔鹭钨业', isST: false },
  { symbol: '300632', name: '光莆股份', isST: false },
  { symbol: '002645', name: '华宏科技', isST: false },
  { symbol: '688256', name: '寒武纪', isST: false },
  { symbol: '688521', name: '芯原股份', isST: false },
  { symbol: '000066', name: '中国长城', isST: false },
  { symbol: '600246', name: '万通发展', isST: false },
  { symbol: '000628', name: '高新发展', isST: false },
  { symbol: '603030', name: '全筑股份', isST: false },
  { symbol: '002297', name: '博云新材', isST: false },
  { symbol: '002989', name: '中天精装', isST: false },
  { symbol: '603698', name: '航天工程', isST: false },
  { symbol: '002210', name: '飞马国际', isST: false },
  { symbol: '001896', name: '豫能控股', isST: false },
  { symbol: '600821', name: '金开新能', isST: false },
  { symbol: '603516', name: '淳中科技', isST: false },
  { symbol: '002977', name: '*ST天箭', isST: true },
]

// ===== 工具函数 =====

function getPrefix (symbol: string): string {
  const code = parseInt(symbol, 10)
  if (code >= 600000) return 'sh'
  return 'sz'
}

function getLimitRate (symbol: string, isST: boolean): number {
  const code = parseInt(symbol, 10)
  // 创业板 300xxx, 301xxx → 20%
  if (code >= 300000 && code < 302000) return 0.20
  // 科创板 688xxx → 20%
  if (code >= 688000 && code < 689000) return 0.20
  // 主板 ST → 5%
  if (isST) return 0.05
  // 主板普通 → 10%
  return 0.10
}

function getMarket (symbol: string): string {
  const code = parseInt(symbol, 10)
  if (code >= 688000 && code < 689000) return 'kcb'
  if (code >= 300000 && code < 302000) return 'cyb'
  if (code >= 600000) return 'sh'
  return 'sz'
}

function httpGet (url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      let data = ''
      res.on('data', (chunk: Buffer) => { data += chunk.toString() })
      res.on('end', () => resolve(data))
      res.on('error', reject)
    }).on('error', reject)
  })
}

// ===== 时间戳生成 =====

function getBeijingTimestamps (year: number, month: number, day: number): Map<string, number> {
  const map = new Map<string, number>()
  // 上午 9:30-11:30 (UTC 1:30-3:30)
  for (let h = 9; h <= 11; h++) {
    const startMin = h === 9 ? 30 : 0
    const endMin = h === 11 ? 30 : 59
    for (let m = startMin; m <= endMin; m++) {
      const key = `${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}`
      map.set(key, Date.UTC(year, month - 1, day, h - 8, m, 0))
    }
  }
  // 下午 13:00-15:00 (UTC 5:00-7:00)
  for (let h = 13; h <= 15; h++) {
    const endMin = h === 15 ? 0 : 59
    for (let m = 0; m <= endMin; m++) {
      const key = `${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}`
      map.set(key, Date.UTC(year, month - 1, day, h - 8, m, 0))
    }
  }
  return map
}

// ===== 数据采集 =====

interface DailyBar {
  date: string
  open: number
  close: number
  high: number
  low: number
  volume: number
}

async function fetchDailyKline (symbol: string): Promise<DailyBar[]> {
  const prefix = getPrefix(symbol)
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?_var=kline&param=${prefix}${symbol},day,,,500,qfq`
  const raw = await httpGet(url)
  const match = raw.match(/kline=(\{.*\})/)
  if (!match) throw new Error(`${symbol} 日K解析失败`)
  const json = JSON.parse(match[1])
  const stockData = json?.data?.[`${prefix}${symbol}`]
  // 优先前复权，科创板等无前复权时退回不复权
  const rows: string[][] = stockData?.qfqday ?? stockData?.day ?? []
  if (rows.length === 0) throw new Error(`${symbol} 日K数据为空`)

  return rows.map((r: string[]) => ({
    date: r[0],
    open: parseFloat(r[1]),
    close: parseFloat(r[2]),
    high: parseFloat(r[3]),
    low: parseFloat(r[4]),
    volume: parseFloat(r[5]) * 100, // 腾讯单位是手，转为股
  }))
}

async function fetchMinuteData (symbol: string): Promise<BarData[]> {
  const prefix = getPrefix(symbol)
  const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?_var=min_data&code=${prefix}${symbol}`
  const raw = await httpGet(url)
  const match = raw.match(/min_data=(\{.*\})/)
  if (!match) throw new Error(`${symbol} 分钟数据解析失败`)
  const json = JSON.parse(match[1])
  if (json.code !== 0) throw new Error(`${symbol} 分钟数据返回错误: ${json.msg}`)
  const arr: string[] = json?.data?.[`${prefix}${symbol}`]?.data?.data ?? []
  if (arr.length === 0) throw new Error(`${symbol} 分钟数据为空`)

  const timestamps = getBeijingTimestamps(2026, 4, 30)
  const bars: BarData[] = []

  // 构建 9:30 开盘价参考点
  let prevClose = 0
  let dayOpen = 0
  let prevCumVolume = 0

  for (const entry of arr) {
    const parts = entry.split(' ')
    const timeKey = parts[0] // "0930"
    const price = parseFloat(parts[1])
    const cumVolume = parseFloat(parts[2]) * 100 // 腾讯原始单位是手，转为股；注意该值是截至当前分钟的累积量
    const ts = timestamps.get(timeKey)
    if (!ts) continue // 跳过集合竞价等非交易时间点

    if (dayOpen === 0) {
      dayOpen = price
      prevClose = price
    }

    // 去累积：当前分钟成交量 = 当前累计 - 上一累计
    const minuteVolume = cumVolume - prevCumVolume
    prevCumVolume = cumVolume

    const open = prevClose
    const close = price
    bars.push({
      timestamp: ts,
      open: +open.toFixed(2),
      high: +Math.max(open, close).toFixed(2),
      low: +Math.min(open, close).toFixed(2),
      close: +close.toFixed(2),
      volume: Math.round(minuteVolume),
    })
    prevClose = price
  }

  return bars
}

// ===== 重采样到 5 分钟 =====

/** 将 1 分钟数据重采样为 5 分钟 K 线（用 5 分钟聚合以兼容现有插值逻辑） */
function resampleTo5Min (minuteBars: BarData[]): BarData[] {
  const result: BarData[] = []
  for (let i = 0; i < minuteBars.length; i += 5) {
    const slice = minuteBars.slice(i, i + 5)
    if (slice.length === 0) continue
    const ts = slice[0].timestamp
    const open = slice[0].open
    const close = slice[slice.length - 1].close
    let high = slice[0].high
    let low = slice[0].low
    let volume = 0
    for (const bar of slice) {
      if (bar.high > high) high = bar.high
      if (bar.low < low) low = bar.low
      volume += bar.volume
    }
    result.push({
      timestamp: ts,
      open: +open.toFixed(2),
      high: +high.toFixed(2),
      low: +low.toFixed(2),
      close: +close.toFixed(2),
      volume: Math.round(volume),
    })
  }
  return result
}

// ===== 主流程 =====

async function main () {
  const dataDir = path.join(__dirname, '..', 'src', 'data')
  console.log('开始从腾讯行情拉取 20 只股票真实数据...\n')

  // 清理旧文件
  for (const fname of fs.readdirSync(dataDir)) {
    if (fname.match(/^(minute|daily)_\d+\.json$/) || fname === 'stocks.json') {
      fs.unlinkSync(path.join(dataDir, fname))
    }
  }

  const stockSpecs: StockSpec[] = []
  let successCount = 0
  let failCount = 0

  for (const spec of STOCKS) {
    try {
      // 1. 拉取日K历史
      const dailyBars = await fetchDailyKline(spec.symbol)

      // 2. 从日K中提取 prevClose（4.29 收盘价）
      const april29Bar = dailyBars.filter(d => d.date < '2026-04-30').slice(-1)[0]
      if (!april29Bar) {
        console.error(`  ⚠ ${spec.symbol} 无 4.29 日K数据，跳过`)
        failCount++
        continue
      }
      const prevClose = april29Bar.close

      // 3. 确定涨跌幅限制
      const limitRate = getLimitRate(spec.symbol, spec.isST)
      const market = getMarket(spec.symbol)

      // 4. 拉取分钟数据
      const minuteBars = await fetchMinuteData(spec.symbol)

      // 5. 重采样为 5 分钟粒度（服务端会插值回 1 分钟）
      const k5min = resampleTo5Min(minuteBars)

      // 6. 过滤日K：排除 4.30 及之后的交易日
      const historicalDaily = dailyBars.filter(d => d.date < '2026-04-30')
      const dailyOutput: BarData[] = historicalDaily.map(d => ({
        timestamp: Date.UTC(
          parseInt(d.date.slice(0, 4)),
          parseInt(d.date.slice(5, 7)) - 1,
          parseInt(d.date.slice(8, 10)),
          -8, 0, 0
        ),
        open: +d.open.toFixed(2),
        high: +d.high.toFixed(2),
        low: +d.low.toFixed(2),
        close: +d.close.toFixed(2),
        volume: Math.round(d.volume),
      }))

      // 7. 写入文件
      fs.writeFileSync(path.join(dataDir, `minute_${spec.symbol}.json`), JSON.stringify(k5min), 'utf-8')
      fs.writeFileSync(path.join(dataDir, `daily_${spec.symbol}.json`), JSON.stringify(dailyOutput), 'utf-8')

      // 8. 计算实际涨跌幅
      const finalClose = minuteBars.length > 0 ? minuteBars[minuteBars.length - 1].close : prevClose
      const changePct = ((finalClose - prevClose) / prevClose * 100).toFixed(2)
      const maxPrice = Math.max(...minuteBars.map(b => b.high))
      const limitUp = +(prevClose * (1 + limitRate)).toFixed(2)
      const hitLimit = maxPrice >= limitUp * 0.995 ? '🔴触板' : ''

      const stLabel = spec.isST ? '[ST]' : ''
      const typeLabel = changePct.startsWith('-') ? '跌' : '涨'
      console.log(`✓ ${spec.symbol} ${spec.name}${stLabel} prevClose=${prevClose} 收=${finalClose} (${changePct}%) ${typeLabel}停价=${limitUp} ${hitLimit}`)

      stockSpecs.push({
        symbol: spec.symbol,
        name: spec.name,
        market,
        limitRate,
        prevClose,
      })

      successCount++
    } catch (err: any) {
      console.error(`  ✗ ${spec.symbol} ${spec.name} 失败: ${err.message}`)
      failCount++
    }
  }

  // 写入 stocks.json
  if (stockSpecs.length > 0) {
    fs.writeFileSync(path.join(dataDir, 'stocks.json'), JSON.stringify(stockSpecs, null, 2), 'utf-8')
  }

  console.log(`\n✓ stocks.json (${stockSpecs.length} 只)`)
  console.log(`  成功 ${successCount} 只 | 失败 ${failCount} 只`)
  console.log('\n拉取完成！')
}

main().catch(err => {
  console.error('脚本异常:', err)
  process.exit(1)
})
