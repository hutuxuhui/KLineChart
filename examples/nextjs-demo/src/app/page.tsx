'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { init, dispose, registerYAxis } from 'klinecharts'
import type { KLineData, YAxisTemplate, Chart } from 'klinecharts'

// ===== 各股票真实数据 =====
import daily605376 from '@/data/daily_605376.json'
import minute605376 from '@/data/minute_605376.json'
import daily688256 from '@/data/daily_688256.json'
import minute688256 from '@/data/minute_688256.json'
import daily300885 from '@/data/daily_300885.json'
import minute300885 from '@/data/minute_300885.json'
import daily603559 from '@/data/daily_603559.json'
import minute603559 from '@/data/minute_603559.json'
import daily920125 from '@/data/daily_920125.json'
import minute920125 from '@/data/minute_920125.json'
import daily301599 from '@/data/daily_301599.json'
import minute301599 from '@/data/minute_301599.json'
import daily001896 from '@/data/daily_001896.json'
import minute001896 from '@/data/minute_001896.json'

const DAILY_MAP: Record<string, KLineData[]> = {
  '605376': daily605376 as KLineData[],
  '688256': daily688256 as KLineData[],
  '300885': daily300885 as KLineData[],
  '603559': daily603559 as KLineData[],
  '920125': daily920125 as KLineData[],
  '301599': daily301599 as KLineData[],
  '001896': daily001896 as KLineData[],
}

const MINUTE_RAW_MAP: Record<string, KLineData[]> = {
  '605376': minute605376 as KLineData[],
  '688256': minute688256 as KLineData[],
  '300885': minute300885 as KLineData[],
  '603559': minute603559 as KLineData[],
  '920125': minute920125 as KLineData[],
  '301599': minute301599 as KLineData[],
  '001896': minute001896 as KLineData[],
}

// ===== 股票列表 =====
interface StockInfo {
  name: string
  code: string
  market: string
  limitRate: number
  axisType: string
  refPrice: number
  refLabel: string
}
const STOCK_LIST: StockInfo[] = [
  { name: '博迁新材', code: '605376', market: '主板',  limitRate: 0.10, axisType: 'limitUp10', refPrice: 119.62,  refLabel: '昨收' },
  { name: '寒武纪',   code: '688256', market: '科创板', limitRate: 0.20, axisType: 'limitUp20', refPrice: 1416.63, refLabel: '昨收' },
  { name: '海昌新材', code: '300885', market: '创业板', limitRate: 0.20, axisType: 'limitUp20', refPrice: 23.87,   refLabel: '昨收' },
  { name: 'ST通脉',   code: '603559', market: 'ST股',  limitRate: 0.05, axisType: 'limitUp5',  refPrice: 7.28,    refLabel: '昨收' },
  { name: '鸿仕达',   code: '920125', market: '北交所', limitRate: 0.30, axisType: 'limitUp30', refPrice: 67.08,   refLabel: '昨收' },
  { name: 'N理奇',    code: '301599', market: '新股',   limitRate: -1,    axisType: 'noLimit',  refPrice: 13.91,   refLabel: '发行价' },
  { name: '豫能控股', code: '001896', market: '主板',  limitRate: 0.10, axisType: 'limitUp10', refPrice: 16.93,   refLabel: '昨收' },
]

// ===== 动态参考价（涨停板坐标轴回调中使用，切换股票时更新） =====
let currentRefPrice = STOCK_LIST[0].refPrice

// ===== 涨停板 Y 轴模板工厂 =====
function createLimitUpTemplate (limitRate: number, axisName: string, tickPct: number): YAxisTemplate {
  return {
    name: axisName,
    gap: { top: 0.18, bottom: 0.01 },

    createRange: () => {
      const ref = currentRefPrice
      const limitUp = +(ref * (1 + limitRate)).toFixed(2)
      const limitDown = +(ref * (1 - limitRate)).toFixed(2)
      const priceRange = limitUp - limitDown
      return {
        from: limitDown, to: limitUp, range: priceRange,
        realFrom: limitDown, realTo: limitUp, realRange: priceRange,
        displayFrom: limitDown, displayTo: limitUp, displayRange: priceRange
      }
    },

    // 右侧显示涨跌幅百分比
    displayValueToText: (value: number) => {
      const ref = currentRefPrice
      const pct = ((value - ref) / ref * 100)
      const sign = pct >= 0 ? '+' : ''
      return `${sign}${pct.toFixed(2)}%`
    },

    // 左侧显示实际价格
    leftDisplayValueToText: (value: number, _precision: number) => {
      return value.toFixed(2)
    },

    createTicks: ({ range, bounding }) => {
      const ref = currentRefPrice
      const { realFrom, realRange } = range
      const height = bounding.height
      const labelMargin = Math.round(height * 0.02) // 标签不贴边，预留 2% 防裁切
      const ticks: { coord: number, value: number, text: string, leftText?: string }[] = []

      let pct = -limitRate
      while (pct <= limitRate + 0.0001) {
        const price = +(ref * (1 + pct)).toFixed(2)
        const rate = (price - realFrom) / realRange
        const rawCoord = Math.round((1 - rate) * height)
        const coord = Math.max(labelMargin, Math.min(height - labelMargin, rawCoord))
        const sign = pct >= 0 ? '+' : ''
        ticks.push({
          coord,
          value: price,
          text: `${sign}${(pct * 100).toFixed(2)}%`,
          leftText: price.toFixed(2)
        })
        pct = +(pct + tickPct).toFixed(10)
      }
      return ticks
    }
  }
}

// 注册各市场涨跌幅对应的 Y 轴类型
registerYAxis(createLimitUpTemplate(0.05, 'limitUp5',  0.01))
registerYAxis(createLimitUpTemplate(0.10, 'limitUp10', 0.02))
registerYAxis(createLimitUpTemplate(0.20, 'limitUp20', 0.04))
registerYAxis(createLimitUpTemplate(0.30, 'limitUp30', 0.05))

// ===== 新股无限涨跌幅 Y 轴 =====
registerYAxis({
  name: 'noLimit',
  gap: { top: 0.20, bottom: 0.10 },

  createRange: ({ defaultRange }) => {
    const ref = currentRefPrice
    const dataFrom = Math.min(defaultRange.from, ref * 0.85)
    const dataTo = defaultRange.to * 1.05
    const range = dataTo - dataFrom
    return {
      from: dataFrom, to: dataTo, range,
      realFrom: dataFrom, realTo: dataTo, realRange: range,
      displayFrom: dataFrom, displayTo: dataTo, displayRange: range
    }
  },

  displayValueToText: (value: number) => {
    const ref = currentRefPrice
    const pct = ((value - ref) / ref * 100)
    const sign = pct >= 0 ? '+' : ''
    return `${sign}${pct.toFixed(0)}%`
  },

  leftDisplayValueToText: (value: number, _precision: number) => {
    return value.toFixed(2)
  },

  createTicks: ({ range, bounding }) => {
    const ref = currentRefPrice
    const { realFrom } = range
    const realTo = range.realTo
    const realRange = range.realRange
    const height = bounding.height
    const idealTicks = 8
    const rawInterval = realRange / idealTicks
    const mag = Math.pow(10, Math.floor(Math.log10(rawInterval)))
    const n = rawInterval / mag
    let niceInterval: number
    if (n <= 1.5) niceInterval = 1 * mag
    else if (n <= 2.5) niceInterval = 2 * mag
    else if (n <= 5) niceInterval = 5 * mag
    else niceInterval = 10 * mag

    const ticks: { coord: number, value: number, text: string, leftText?: string }[] = []
    const firstTick = Math.ceil(realFrom / niceInterval) * niceInterval
    for (let price = firstTick; price <= realTo + 0.0001; price = +(price + niceInterval).toFixed(10)) {
      const rate = (price - realFrom) / realRange
      const coord = Math.round((1 - rate) * height)
      const pct = ((price - ref) / ref * 100)
      const sign = pct >= 0 ? '+' : ''
      ticks.push({ coord, value: price, text: `${sign}${pct.toFixed(0)}%`, leftText: price.toFixed(2) })
    }
    return ticks
  }
})

// ===== 工具函数 =====

/** 将 5 分钟 K 线插值为 1 分钟分时数据 */
function interpolateToMinute (k5min: KLineData[]): KLineData[] {
  const result: KLineData[] = []
  if (k5min.length === 0) return result

  const openPrice = k5min[0]?.open ?? 0

  for (let i = 0; i < k5min.length; i++) {
    const cur = k5min[i]
    const prev = i > 0 ? k5min[i - 1] : null
    const curTs = cur.timestamp
    const periodStart = curTs - 5 * 60 * 1000
    const startPrice = prev?.close ?? openPrice
    const endPrice = cur.close
    const vol = (cur.volume ?? 0) / 5
    // 使用原始 5 分钟 K 线的最高/最低价，避免人为扩大范围
    const barHigh = cur.high
    const barLow = cur.low

    for (let m = 0; m < 5; m++) {
      const ts = periodStart + m * 60 * 1000
      const t = (m + 1) / 5
      const c = +(startPrice + (endPrice - startPrice) * t).toFixed(2)
      result.push({
        timestamp: ts,
        open: startPrice,
        high: barHigh,
        low: barLow,
        close: c,
        volume: Math.round(vol)
      })
    }
  }
  return result
}

/** 从 interpolated 1 分钟数据中等距采样 N 个点 */
function sampleData (data: KLineData[], targetCount: number): KLineData[] {
  if (targetCount >= data.length) return data
  const result: KLineData[] = []
  const step = data.length / targetCount
  for (let i = 0; i < targetCount; i++) {
    result.push(data[Math.floor(i * step)])
  }
  return result
}

// 预计算所有股票的 1 分钟分时数据
function buildMinuteDataMap (): Record<string, KLineData[]> {
  const map: Record<string, KLineData[]> = {}
  for (const code of Object.keys(MINUTE_RAW_MAP)) {
    map[code] = interpolateToMinute(MINUTE_RAW_MAP[code])
  }
  return map
}
const MINUTE_1M_DATA_MAP = buildMinuteDataMap()

// 计算某股票最新收盘信息
function getCloseInfo (code: string): { close: number, prevClose: number, changePct: string, dateStr: string } {
  const daily = DAILY_MAP[code] ?? []
  if (daily.length === 0) return { close: 0, prevClose: 0, changePct: '0.00', dateStr: '' }
  const last = daily[daily.length - 1]
  const prev = daily.length >= 2 ? daily[daily.length - 2] : last
  const pct = prev.close !== 0 ? ((last.close - prev.close) / prev.close * 100).toFixed(2) : '0.00'
  const d = new Date(last.timestamp)
  return {
    close: last.close,
    prevClose: prev.close,
    changePct: pct,
    dateStr: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
}

// ===== 组件 =====
export default function Home () {
  const [selectedIdx, setSelectedIdx] = useState(0)
  const selected = STOCK_LIST[selectedIdx]
  const closeInfo = getCloseInfo(selected.code)

  const dailyRef = useRef<HTMLDivElement>(null)
  const minuteRef = useRef<HTMLDivElement>(null)
  const dailyChartRef = useRef<Chart | null>(null)
  const minuteChartRef = useRef<Chart | null>(null)

  /** 对分时图应用自适应宽度采样 */
  const applyBarSpaceFit = useCallback((chart: Chart, data: KLineData[]) => {
    const mainBounding = chart.getSize('candle_pane', 'main')
    if (!mainBounding) return
    const mainWidth = mainBounding.width
    const barSpace = 5
    const targetCount = Math.round(mainWidth / barSpace)
    const sampled = sampleData(data, targetCount)
    chart.setBarSpace(barSpace)
    chart.setOffsetRightDistance(0)
    chart.setDataLoader({
      getBars ({ callback }) { callback(sampled, false) }
    })
  }, [])

  // 切换股票
  const switchStock = useCallback((idx: number) => {
    if (idx === selectedIdx) return
    setSelectedIdx(idx)
    const stock = STOCK_LIST[idx]
    const minuteChart = minuteChartRef.current
    const dailyChart = dailyChartRef.current

    // 更新参考价（Y 轴回调使用时读取此值）
    currentRefPrice = stock.refPrice

    // 更新分时图
    if (minuteChart) {
      minuteChart.setPaneOptions({ id: 'candle_pane', axis: { name: stock.axisType, zeroValue: stock.refPrice } })
      const data = MINUTE_1M_DATA_MAP[stock.code]
      if (data) {
        applyBarSpaceFit(minuteChart, data)
      }
    }

    // 更新日K图
    if (dailyChart) {
      dailyChart.setSymbol({ ticker: stock.code })
    }
  }, [selectedIdx, applyBarSpaceFit])

  useEffect(() => {
    const firstCode = STOCK_LIST[0].code

    // ===== 日K 图 =====
    if (dailyRef.current && !dailyChartRef.current) {
      const chart = init(dailyRef.current, {
        styles: 'dark',
        locale: 'zh-CN',
        timezone: 'Asia/Shanghai'
      })
      if (!chart) return
      dailyChartRef.current = chart

      // 增加 candle 主图顶部间距（避免蜡烛图和虚线标签与MA文字重叠，AMOUNT 面板需要更大间隙）
      chart.setPaneOptions({ id: 'candle_pane', axis: { gap: { top: 0.40, bottom: 0.15 } } })

      // A 股配色：涨红跌绿
      chart.setStyles({
        candle: {
          bar: {
            upColor: '#EF5350',
            downColor: '#26A69A',
            noChangeColor: '#888888',
            upBorderColor: '#EF5350',
            downBorderColor: '#26A69A',
            noChangeBorderColor: '#888888',
            upWickColor: '#EF5350',
            downWickColor: '#26A69A',
            noChangeWickColor: '#888888'
          }
        },
        indicator: {
          bars: [{
            upColor: '#EF5350',
            downColor: '#26A69A',
            noChangeColor: '#888888'
          }]
        }
      })

      // 成交量/成交额格式化：数据已是手或元，万/亿为单位
      chart.setFormatter({
        formatBigNumber: (value: string | number) => {
          const v = typeof value === 'string' ? parseFloat(value) : value
          if (isNaN(v)) return `${value}`
          if (v >= 100000000) {
            return `${(v / 100000000).toFixed(2)}亿`
          }
          if (v >= 10000) {
            return `${(v / 10000).toFixed(2)}万`
          }
          return `${Math.round(v)}`
        }
      })

      chart.setSymbol({ ticker: firstCode })
      chart.setPeriod({ type: 'day', span: 1 })

      // 数据加载器根据 symbol 返回对应股票的日K数据
      chart.setDataLoader({
        getBars ({ symbol, callback }) {
          const data = DAILY_MAP[symbol?.ticker ?? ''] ?? []
          callback(data, false)
        }
      })

      chart.createIndicator({ name: 'MA', calcParams: [5, 10, 30, 60] }, false, {
        id: 'candle_pane'
      })
      chart.createIndicator({ name: 'VOL', calcParams: [5, 10, 20] }, false, { height: 90 })
      chart.createIndicator({ name: 'AMOUNT', calcParams: [5, 10, 20] }, false, { height: 90 })
    }

    // ===== 分时图 =====
    if (minuteRef.current && !minuteChartRef.current) {
      const chart = init(minuteRef.current, {
        styles: 'dark',
        locale: 'zh-CN',
        timezone: 'Asia/Shanghai'
      })
      if (!chart) return
      minuteChartRef.current = chart

      chart.setStyles({
        candle: {
          type: 'area',
          area: {
            lineSize: 1,
            lineColor: '#4A90D9',
            value: 'close',
            smooth: true,
            backgroundColor: [
              { offset: 0, color: 'rgba(74,144,217,0.15)' },
              { offset: 1, color: 'rgba(74,144,217,0.0)' }
            ],
            point: { show: false }
          },
          // 分时图关闭所有价格标记（最高/最低/最新价虚线）
          priceMark: { show: false }
        },
        // 关闭指标末值标签（避免VOL标签重叠）
        indicator: {
          lastValueMark: { show: false },
          bars: [{
            upColor: '#EF5350',
            downColor: '#26A69A',
            noChangeColor: '#888888'
          }]
        }
      })

      // 成交量/成交额格式化：数据已是手或元，万/亿为单位
      chart.setFormatter({
        formatBigNumber: (value: string | number) => {
          const v = typeof value === 'string' ? parseFloat(value) : value
          if (isNaN(v)) return `${value}`
          if (v >= 100000000) {
            return `${(v / 100000000).toFixed(2)}亿`
          }
          if (v >= 10000) {
            return `${(v / 10000).toFixed(2)}万`
          }
          return `${Math.round(v)}`
        }
      })

      chart.setScrollEnabled(false)
      chart.setZoomEnabled(false)

      chart.setSymbol({ ticker: firstCode })
      chart.setPeriod({ type: 'minute', span: 1 })
      chart.setPaneOptions({ id: 'candle_pane', axis: { name: selected.axisType, zeroValue: selected.refPrice } })

      const initialData = MINUTE_1M_DATA_MAP[firstCode]
      chart.setDataLoader({
        getBars ({ callback }) { callback(initialData, false) }
      })

      chart.createIndicator({ name: 'VOL', calcParams: [5, 10, 20] }, false, { height: 80 })
      chart.createIndicator({ name: 'AMOUNT', calcParams: [5, 10, 20] }, false, { height: 80 })

      const minuteChart = chart
      setTimeout(() => {
        applyBarSpaceFit(minuteChart, initialData)
      }, 150)
    }

    const handleResize = () => {
      dailyChartRef.current?.resize()
      minuteChartRef.current?.resize()
    }
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      if (dailyChartRef.current) { dispose(dailyChartRef.current); dailyChartRef.current = null }
      if (minuteChartRef.current) { dispose(minuteChartRef.current); minuteChartRef.current = null }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const isNoLimit = selected.limitRate === -1
  const changeSign = +closeInfo.changePct >= 0 ? '+' : ''

  return (
    <div style={s.page}>
      {/* 选股切换栏 */}
      <div style={s.selectorBar}>
        {STOCK_LIST.map((stock, idx) => (
          <button
            key={stock.code}
            style={idx === selectedIdx ? s.btnActive : s.btn}
            onClick={() => switchStock(idx)}
          >
            {stock.name}
            <span style={s.btnSub}>
              {stock.market}
              {stock.limitRate === -1 ? ' 无限制' : ` ±${(stock.limitRate * 100).toFixed(0)}%`}
            </span>
          </button>
        ))}
      </div>

      {/* 股票信息 */}
      <header style={s.header}>
        <h1 style={s.stockName}>
          {selected.name}
          <span style={s.stockCode}>{selected.code}</span>
          <span style={s.marketTag}>{selected.market}</span>
        </h1>
        <span style={s.refPrice}>
          {selected.refLabel} {selected.refPrice}
        </span>
        <span style={s.date}>{closeInfo.dateStr}</span>
        <span style={s.closePrice}>收盘 {closeInfo.close}</span>
        <span style={+closeInfo.changePct >= 0 ? s.changeUp : s.changeDown}>
          {changeSign}{closeInfo.changePct}%
        </span>
        {isNoLimit && (
          <span style={s.noLimitTag}>首日无涨跌幅限制</span>
        )}
      </header>

      <section style={s.section}>
        <h2 style={s.sectionTitle}>日K线</h2>
        <div ref={dailyRef} style={s.dailyChart} />
      </section>

      <section style={s.section}>
        <h2 style={s.sectionTitle}>
          分时图（1分钟）
          <span style={s.axisTag}>
            {isNoLimit ? '无限坐标' : '涨停板坐标'}
          </span>
        </h2>
        <div ref={minuteRef} style={s.minuteChart} />
      </section>
    </div>
  )
}

// ===== 样式 =====
const btnBase: React.CSSProperties = {
  padding: '6px 14px',
  borderRadius: 6,
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: '#334',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 600,
  transition: 'all 0.15s',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 2,
  background: '#1a1a2e',
  color: '#aaa'
}

const s: Record<string, React.CSSProperties> = {
  page: { maxWidth: 1200, margin: '0 auto', padding: '20px', background: '#1a1a2e', minHeight: '100vh', color: '#e0e0e0' },
  selectorBar: { display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' as const },
  btn: btnBase,
  btnActive: { ...btnBase, background: '#2a3a5e', color: '#fff', borderColor: '#4A90D9' },
  btnSub: { fontSize: 10, color: '#888', fontWeight: 400 },
  header: { display: 'flex', alignItems: 'baseline', gap: 16, padding: '16px 20px', background: '#16213e', borderRadius: 8, marginBottom: 20, flexWrap: 'wrap' as const },
  stockName: { fontSize: 22, fontWeight: 700, color: '#fff', margin: 0 },
  stockCode: { fontSize: 14, color: '#888', marginLeft: 10, fontWeight: 400 },
  marketTag: { fontSize: 11, color: '#4A90D9', marginLeft: 8, padding: '2px 6px', borderRadius: 4, background: 'rgba(74,144,217,0.15)', fontWeight: 500 },
  date: { fontSize: 14, color: '#aaa' },
  refPrice: { fontSize: 14, color: '#aaa' },
  closePrice: { fontSize: 16, color: '#fff', fontWeight: 600 },
  changeUp: { fontSize: 14, color: '#EF5350', fontWeight: 600 },
  changeDown: { fontSize: 14, color: '#4CAF50', fontWeight: 600 },
  noLimitTag: { fontSize: 13, color: '#FF9800', fontWeight: 600, padding: '2px 8px', borderRadius: 4, background: 'rgba(255,152,0,0.15)' },
  section: { marginBottom: 20, background: '#16213e', borderRadius: 8, overflow: 'hidden' },
  sectionTitle: { fontSize: 14, fontWeight: 600, color: '#aaa', padding: '10px 20px 8px', margin: 0, display: 'flex', alignItems: 'center', gap: 10 },
  axisTag: { fontSize: 10, color: '#4A90D9', padding: '2px 6px', borderRadius: 4, background: 'rgba(74,144,217,0.15)', fontWeight: 500 },
  dailyChart: { width: '100%', height: 500 },
  minuteChart: { width: '100%', height: 480 }
}
