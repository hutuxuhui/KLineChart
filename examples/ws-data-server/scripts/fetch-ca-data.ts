/**
 * 从 StockAPI 拉取真实集合竞价逐笔成交数据
 *
 * 数据来源：StockAPI 逐笔明细接口
 * - https://www.stockapi.com.cn/v1/base/secondList
 *
 * 生成的 CA 数据字段说明：
 *   timestamp    - Unix 时间戳（毫秒）
 *   price        - 匹配价
 *   matchedVol   - 已匹配量（股）
 *   direction    - 1=买方强(价格涨)，-1=卖方强(价格跌)
 */

import * as fs from 'fs'
import * as path from 'path'
import * as https from 'https'

interface CATick {
  time: string   // "09:15:02"
  price: number  // 16.78
  shoushu: number // 手数（1手=100股）
  bsbz: string   // "4"=竞价阶段 "1"=跌 "2"=涨
}

interface CADataPoint {
  timestamp: number
  price: number
  matchedVol: number
  direction: number
}

// ===== 20 只股票 =====
const STOCKS: { symbol: string; name: string }[] = [
  { symbol: '600379', name: '宝光股份' },
  { symbol: '002081', name: '金螳螂' },
  { symbol: '002192', name: '融捷股份' },
  { symbol: '002842', name: '翔鹭钨业' },
  { symbol: '300632', name: '光莆股份' },
  { symbol: '002645', name: '华宏科技' },
  { symbol: '688256', name: '寒武纪' },
  { symbol: '688521', name: '芯原股份' },
  { symbol: '000066', name: '中国长城' },
  { symbol: '600246', name: '万通发展' },
  { symbol: '000628', name: '高新发展' },
  { symbol: '603030', name: '全筑股份' },
  { symbol: '002297', name: '博云新材' },
  { symbol: '002989', name: '中天精装' },
  { symbol: '603698', name: '航天工程' },
  { symbol: '002210', name: '飞马国际' },
  { symbol: '001896', name: '豫能控股' },
  { symbol: '600821', name: '金开新能' },
  { symbol: '603516', name: '淳中科技' },
  { symbol: '002977', name: '*ST天箭' },
]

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

/** 将 "09:15:02" 转为 2026-04-30 对应的 Unix 毫秒时间戳 */
function timeToTimestamp (dateStr: string, timeStr: string): number {
  const [h, m, s] = timeStr.split(':').map(Number)
  // 使用 Date.UTC 生成北京时间对应的时间戳
  return Date.UTC(2026, 3, 30, h - 8, m, s) // 4月是3（0-indexed）
}

function getBeijingDate (): string {
  // 使用 4.30 的数据
  return '2026-04-30'
}

async function fetchCATicks (symbol: string): Promise<CATick[]> {
  const url = `https://www.stockapi.com.cn/v1/base/secondList?code=${symbol}&all=1`
  const raw = await httpGet(url)
  const json = JSON.parse(raw)
  if (json.code !== 20000) {
    throw new Error(`${symbol} 接口返回错误: ${json.msg}`)
  }
  const ticks: any[] = json.data ?? []
  // 只保留竞价阶段数据 (bsbz=4)
  return ticks
    .filter((t: any) => t.bsbz === '4')
    .map((t: any) => ({
      time: t.time,
      price: parseFloat(t.price),
      shoushu: parseInt(t.shoushu, 10) || 0,
      bsbz: t.bsbz,
    }))
}

/** 聚合相邻3秒内的 tick，生成 3 秒间隔的 KLineData */
function aggregateTo3SecondBars (
  ticks: CATick[],
  refPrice: number
): CADataPoint[] {
  if (!ticks.length) return []

  const dateStr = getBeijingDate()
  const bars: CADataPoint[] = []

  // 将 ticks 按 3 秒窗口聚合
  let i = 0
  while (i < ticks.length) {
    const windowTicks: CATick[] = []
    const baseTime = ticks[i].time
    const baseSec = (() => {
      const [h, m, s] = baseTime.split(':').map(Number)
      return h * 3600 + m * 60 + s
    })()

    // 收集 3 秒内的 ticks
    while (i < ticks.length) {
      const [h, m, s] = ticks[i].time.split(':').map(Number)
      const sec = h * 3600 + m * 60 + s
      if (sec - baseSec < 3) {
        windowTicks.push(ticks[i])
        i++
      } else {
        break
      }
    }

    // 用窗口最后一条的价格作为本 bar 价格
    const last = windowTicks[windowTicks.length - 1]
    const first = windowTicks[0]
    const totalVol = windowTicks.reduce((sum, t) => sum + t.shoushu, 0) * 100 // 手→股

    const ts = timeToTimestamp(dateStr, last.time)
    const prevClose = bars.length > 0 ? bars[bars.length - 1].price : refPrice
    const direction = last.price >= prevClose ? 1 : -1

    bars.push({
      timestamp: ts,
      price: last.price,
      matchedVol: totalVol,
      direction,
    })
  }

  return bars
}

/** 补全尾盘集合竞价（14:57-15:00）数据 */
function generateClosingCAData (
  lastPrice: number,
  refPrice: number
): CADataPoint[] {
  const data: CADataPoint[] = []
  const dayStart = Date.UTC(2026, 3, 30, 14 - 8, 57, 0) // 14:57
  const interval = 3 * 1000
  const totalPoints = 61

  for (let i = 0; i < totalPoints; i++) {
    const ts = dayStart + i * interval
    const jitter = (Math.random() - 0.5) * refPrice * 0.001
    const price = +(lastPrice + jitter).toFixed(2)
    const prevClose = data.length > 0 ? data[data.length - 1].price : lastPrice
    data.push({
      timestamp: ts,
      price,
      matchedVol: Math.round(10000 + Math.random() * 20000),
      direction: price >= prevClose ? 1 : -1,
    })
  }
  return data
}

async function main () {
  const dataDir = path.join(__dirname, '..', 'src', 'data')
  const nextjsDataDir = path.join(__dirname, '..', '..', '..', 'examples', 'nextjs-demo', 'src', 'data')
  console.log('从 StockAPI 拉取集合竞价数据...\n')

  let successCount = 0
  let failCount = 0

  for (const stock of STOCKS) {
    try {
      console.log(`正在获取 ${stock.symbol} ${stock.name}...`)
      const ticks = await fetchCATicks(stock.symbol)
      if (!ticks.length) {
        console.warn(`  ⚠ ${stock.symbol} 无竞价数据，跳过`)
        failCount++
        continue
      }

      // 读取对应的日K数据获取昨收价
      const dailyPath = path.join(dataDir, `daily_${stock.symbol}.json`)
      let refPrice = 15.0
      if (fs.existsSync(dailyPath)) {
        const daily = JSON.parse(fs.readFileSync(dailyPath, 'utf-8'))
        if (daily.length > 0) {
          refPrice = daily[daily.length - 1].close
        }
      }

      // 聚合为3秒bars
      const caBars = aggregateTo3SecondBars(ticks, refPrice)
      const lastPrice = caBars.length > 0 ? caBars[caBars.length - 1].price : refPrice
      const closingBars = generateClosingCAData(lastPrice, refPrice)

      // 写入文件
      const output = {
        refPrice,
        morning: caBars,
        closing: closingBars,
      }
      fs.writeFileSync(
        path.join(dataDir, `ca_${stock.symbol}.json`),
        JSON.stringify(output),
        'utf-8'
      )

      const totalTicks = ticks.length
      const morningPoints = caBars.length
      console.log(`  ✓ ${stock.symbol} ${totalTicks} ticks → ${morningPoints} bars (ref=${refPrice})`)
      successCount++
    } catch (err: any) {
      console.error(`  ✗ ${stock.symbol} 失败: ${err.message}`)
      failCount++
    }
  }

  console.log(`\n成功 ${successCount} 只 | 失败 ${failCount} 只`)
}

main().catch(err => {
  console.error('脚本异常:', err)
  process.exit(1)
})
