#!/usr/bin/env node

/**
 * 批量拉取所有示例股票数据
 * 用法: node scripts/fetch-all.cjs
 */

const http = require('http')
const fs = require('fs')
const path = require('path')

const DATA_DIR = path.resolve(__dirname, '../src/data')

const STOCKS = [
  { code: '605376', market: 'sh', name: '博迁新材', fileSuffix: '605376' },
  { code: '688256', market: 'sh', name: '寒武纪',   fileSuffix: '688256' },
  { code: '300885', market: 'sz', name: '海昌新材', fileSuffix: '300885' },
  { code: '603559', market: 'sh', name: 'ST通脉',   fileSuffix: '603559' },
  { code: '920125', market: 'bj', name: '鸿仕达',   fileSuffix: '920125' },
  { code: '301599', market: 'sz', name: 'N理奇',    fileSuffix: '301599' },
]

function fetchKLine (market, code, scale, len) {
  return new Promise((resolve, reject) => {
    const symbol = market + code
    const hostname = 'money.finance.sina.com.cn'
    const p = `/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${symbol}&scale=${scale}&ma=no&datalen=${len}`

    http.get({
      hostname,
      path: p,
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://finance.sina.com.cn' }
    }, (res) => {
      let data = ''
      res.on('data', (chunk) => { data += chunk })
      res.on('end', () => {
        try {
          resolve(JSON.parse(data))
        } catch (e) {
          reject(new Error(`JSON 解析失败: ${e.message}, 原始数据: ${data.slice(0, 100)}`))
        }
      })
    }).on('error', reject)
  })
}

function convertDaily (raw) {
  return raw.map((k) => ({
    timestamp: new Date(k.day + 'T00:00:00+08:00').getTime(),
    open: +k.open,
    high: +k.high,
    low: +k.low,
    close: +k.close,
    volume: Math.round(+k.volume / 100)
  }))
}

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

function getLastClose (daily) {
  if (daily.length < 2) return daily[daily.length - 1]?.close ?? 0
  return daily[daily.length - 2].close // 倒数第二天收盘 = 昨收
}

(async () => {
  const results = []

  for (const stock of STOCKS) {
    const { code, market, name, fileSuffix } = stock
    console.log(`📊 拉取 ${name} (${market}${code})...`)

    try {
      // 拉取日K
      const dailyRaw = await fetchKLine(market, code, 240, 250)
      if (!Array.isArray(dailyRaw) || dailyRaw.length === 0) {
        console.log(`  ⚠ 日K数据为空，跳过`)
        continue
      }
      const daily = convertDaily(dailyRaw)
      const dailyFile = path.join(DATA_DIR, `daily_${fileSuffix}.json`)
      fs.writeFileSync(dailyFile, JSON.stringify(daily))
      console.log(`  ✔ 日K: ${daily.length} 条`)

      // 拉取5分钟分时
      const minRaw = await fetchKLine(market, code, 5, 60)
      const dates = [...new Set(minRaw.map((k) => k.day?.split(' ')[0]).filter(Boolean))]
      const latestDate = dates.sort().pop() || ''

      let minute = []
      if (latestDate) {
        minute = convertMinute(minRaw, latestDate)
      }

      const minuteFile = path.join(DATA_DIR, `minute_${fileSuffix}.json`)
      fs.writeFileSync(minuteFile, JSON.stringify(minute))
      console.log(`  ✔ 分时: ${minute.length} 条 (${latestDate})`)

      const lastClose = getLastClose(daily)
      const lastDay = daily[daily.length - 1]
      const changePct = lastClose > 0
        ? (((lastDay.close - lastClose) / lastClose) * 100).toFixed(2)
        : 'N/A'

      results.push({
        name, code, market,
        lastClose,
        lastDayClose: lastDay.close,
        changePct,
        minuteDate: latestDate,
        dailyCount: daily.length,
        minuteCount: minute.length,
        dailyFile: `daily_${fileSuffix}.json`,
        minuteFile: `minute_${fileSuffix}.json`
      })

      console.log(`   昨收 ${lastClose} → 收盘 ${lastDay.close} (${changePct}%)\n`)
    } catch (e) {
      console.log(`  ❌ 失败: ${e.message}\n`)
    }
  }

  // 输出汇总
  console.log('===== 汇总 =====')
  for (const r of results) {
    console.log(`${r.name} (${r.code}) ${r.market} | 昨收 ${r.lastClose} | 收盘 ${r.lastDayClose} | ${r.changePct}% | 分时${r.minuteCount}条`)
  }

  // 保存索引文件供前端读取
  const indexFile = path.join(DATA_DIR, 'stocks.json')
  fs.writeFileSync(indexFile, JSON.stringify(results, null, 2))
  console.log(`\n✔ 索引文件已保存: stocks.json`)
})().catch((e) => {
  console.error('❌', e.message)
  process.exit(1)
})
