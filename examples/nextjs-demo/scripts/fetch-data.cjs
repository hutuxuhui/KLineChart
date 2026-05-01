#!/usr/bin/env node

/**
 * 数据刷新脚本 — 从新浪 API 拉取真实 A 股数据
 * 用法: node scripts/fetch-data.mjs [股票代码] [类型]
 * 示例: node scripts/fetch-data.mjs sh600519   # 拉取贵州茅台日K+分时数据
 *       node scripts/fetch-data.mjs sz000001   # 拉取平安银行数据
 */

const http = require('http')
const fs = require('fs')
const path = require('path')

const DATA_DIR = path.resolve(__dirname, '../src/data')

/**
 * 从新浪财经 API 拉取 K 线数据
 * @param {'sh'|'sz'} market - 市场
 * @param {string} code - 股票代码
 * @param {number} scale - 周期: 240=日K, 5=5分钟
 * @param {number} len - 数据条数
 */
function fetchKLine (market, code, scale, len) {
  return new Promise((resolve, reject) => {
    const symbol = market + code
    const hostname = 'money.finance.sina.com.cn'
    const p = `/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${symbol}&scale=${scale}&ma=no&datalen=${len}`

    const options = {
      hostname,
      path: p,
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Referer: 'https://finance.sina.com.cn'
      }
    }

    http.get(options, (res) => {
      let data = ''
      res.on('data', (chunk) => { data += chunk })
      res.on('end', () => {
        try {
          const result = JSON.parse(data)
          resolve({ market, code, symbol, data: result })
        } catch (e) {
          reject(new Error(`JSON 解析失败: ${e.message}`))
        }
      })
    }).on('error', reject)
  })
}

/**
 * 转换日K数据为 KLineChart 格式
 */
function convertDaily (raw) {
  return raw.map((k) => ({
    timestamp: new Date(k.day + 'T00:00:00+08:00').getTime(),
    open: +k.open,
    high: +k.high,
    low: +k.low,
    close: +k.close,
    volume: Math.round(+k.volume / 100) // 股 → 手
  }))
}

/**
 * 转换分时数据为 KLineChart 格式，提取指定日期
 */
function convertMinute (raw, dateStr) {
  return raw
    .filter((k) => k.day && k.day.startsWith(dateStr))
    .map((k) => ({
      timestamp: new Date(k.day.replace(' ', 'T') + '+08:00').getTime(),
      open: +k.open,
      high: +k.high,
      low: +k.low,
      close: +k.close,
      volume: Math.round(+k.volume / 100)
    }))
}

(async () => {
  const arg = process.argv[2] || 'sh600519'

  // 解析市场和代码
  const match = arg.match(/^(sh|sz)(\d{6})$/)
  if (!match) {
    console.error('格式错误，请使用: sh600519 或 sz000001')
    process.exit(1)
  }

  const market = match[1]
  const code = match[2]

  console.log(`📊 正在拉取 ${market.toUpperCase()}${code} 数据...\n`)

  // 拉取日K
  const { data: dailyRaw } = await fetchKLine(market, code, 240, 250)
  const daily = convertDaily(dailyRaw)
  fs.writeFileSync(path.join(DATA_DIR, 'daily.json'), JSON.stringify(daily))
  console.log(`✔ 日K: ${daily.length} 条 (${daily[0]?.close} → ${daily[daily.length - 1]?.close})`)

  // 拉取5分钟分时
  const { data: minRaw } = await fetchKLine(market, code, 5, 60)
  // 取最新一天
  const dates = [...new Set(minRaw.map((k) => k.day?.split(' ')[0]).filter(Boolean))]
  const latestDate = dates.sort().pop() || ''
  const minute = convertMinute(minRaw, latestDate)
  fs.writeFileSync(path.join(DATA_DIR, 'minute.json'), JSON.stringify(minute))
  console.log(`✔ 分时: ${minute.length} 条 (${latestDate})`)

  // 输出概要
  if (daily.length > 0) {
    const last = daily[daily.length - 1]
    const prev = daily[daily.length - 2]
    const pct = prev ? (((last.close - prev.close) / prev.close) * 100).toFixed(2) : '0.00'
    console.log(`\n📈 ${market.toUpperCase()}${code}`)
    console.log(`   收盘: ${last.close}  |  涨跌: ${pct}%`)
  }
})().catch((e) => {
  console.error('❌', e.message)
  process.exit(1)
})
