/**
 * 从腾讯 qt 行情接口补全 stocks.json 中缺少的 circulationCap（流通市值，亿元）
 *
 * 腾讯 qt 字段 index 44 = 流通市值（亿元）
 */
import * as fs from 'fs'
import * as path from 'path'
import * as https from 'https'

interface StockConfig {
  symbol: string
  name: string
  market: string
  limitRate: number
  prevClose: number
  circulationCap?: number
}

function getPrefix (symbol: string): string {
  return parseInt(symbol, 10) >= 600000 ? 'sh' : 'sz'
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

async function main () {
  const dataDir = path.join(__dirname, '..', 'src', 'data')
  const stocksPath = path.join(dataDir, 'stocks.json')
  const stocks: StockConfig[] = JSON.parse(fs.readFileSync(stocksPath, 'utf-8'))

  for (const stock of stocks) {
    const prefix = getPrefix(stock.symbol)
    const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?_var=kline&param=${prefix}${stock.symbol},day,,,2,qfq`
    try {
      const raw = await httpGet(url)
      const match = raw.match(/kline=(\{.*\})/)
      if (!match) throw new Error('解析失败')
      const json = JSON.parse(match[1])
      const qtArr: string[] = json?.data?.[`${prefix}${stock.symbol}`]?.qt?.[`${prefix}${stock.symbol}`]

      if (!qtArr || qtArr.length < 45) throw new Error(`qt 数据不足: ${qtArr?.length}`)

      // qt[44] = 流通市值（亿元）
      const circCap = parseFloat(qtArr[44])
      if (isNaN(circCap) || circCap <= 0) throw new Error(`流通市值异常: ${qtArr[44]}`)

      stock.circulationCap = circCap
      console.log(`✓ ${stock.symbol} ${stock.name} 流通市值=${circCap}亿`)
    } catch (err: any) {
      // fallback: 用价格估算
      stock.circulationCap = Math.round(stock.prevClose * 3)
      console.log(`⚠ ${stock.symbol} ${stock.name} 使用估算值 circulationCap=${stock.circulationCap}亿 (${err.message})`)
    }
  }

  fs.writeFileSync(stocksPath, JSON.stringify(stocks, null, 2), 'utf-8')
  console.log(`\n✓ stocks.json 已更新 (${stocks.length} 只)`)
}

main().catch(err => { console.error(err); process.exit(1) })
