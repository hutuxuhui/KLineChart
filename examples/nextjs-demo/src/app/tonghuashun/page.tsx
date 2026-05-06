'use client'

import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { init, dispose, registerYAxis, registerOverlay, registerIndicator } from 'klinecharts'
import type { KLineData, YAxisTemplate, Chart, OverlayTemplate } from 'klinecharts'
import CallAuctionChart from './CallAuctionChart'
import MiniTimeShareChart from './MiniTimeShareChart'
import AxisRuler from './AxisRuler'
import TimeRuler from './TimeRuler'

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
import daily600379 from '@/data/daily_600379.json'
import minute600379 from '@/data/minute_600379.json'
import ca600379 from '@/data/ca_600379.json'

interface CADataFile {
  refPrice: number
  morning: Array<{ timestamp: number; price: number; matchedVol: number; direction: number }>
  closing: Array<{ timestamp: number; price: number; matchedVol: number; direction: number }>
}

/** 真实CA数据文件映射 */
const CA_DATA_FILE_MAP: Record<string, CADataFile> = {
  '600379': ca600379 as CADataFile,
}

const DAILY_MAP: Record<string, KLineData[]> = {
  '605376': daily605376 as KLineData[],
  '688256': daily688256 as KLineData[],
  '300885': daily300885 as KLineData[],
  '603559': daily603559 as KLineData[],
  '920125': daily920125 as KLineData[],
  '301599': daily301599 as KLineData[],
  '001896': daily001896 as KLineData[],
  '600379': daily600379 as KLineData[],
}

const MINUTE_RAW_MAP: Record<string, KLineData[]> = {
  '605376': minute605376 as KLineData[],
  '688256': minute688256 as KLineData[],
  '300885': minute300885 as KLineData[],
  '603559': minute603559 as KLineData[],
  '920125': minute920125 as KLineData[],
  '301599': minute301599 as KLineData[],
  '001896': minute001896 as KLineData[],
  '600379': minute600379 as KLineData[],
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
  circCap: number // 流通股本（股），用于计算换手率
}
const STOCK_LIST: StockInfo[] = [
  { name: '博迁新材', code: '605376', market: '主板',  limitRate: 0.10, axisType: 'limitUp10', refPrice: 119.62,  refLabel: '昨收', circCap: 150_000_000 },
  { name: '寒武纪',   code: '688256', market: '科创板', limitRate: 0.20, axisType: 'limitUp20', refPrice: 1416.63, refLabel: '昨收', circCap: 400_000_000 },
  { name: '海昌新材', code: '300885', market: '创业板', limitRate: 0.20, axisType: 'limitUp20', refPrice: 23.87,   refLabel: '昨收', circCap: 150_000_000 },
  { name: 'ST通脉',   code: '603559', market: 'ST股',  limitRate: 0.05, axisType: 'limitUp5',  refPrice: 7.28,    refLabel: '昨收', circCap: 100_000_000 },
  { name: '鸿仕达',   code: '920125', market: '北交所', limitRate: 0.30, axisType: 'limitUp30', refPrice: 67.08,   refLabel: '昨收', circCap: 50_000_000 },
  { name: 'N理奇',    code: '301599', market: '新股',   limitRate: -1,    axisType: 'noLimit',  refPrice: 13.91,   refLabel: '发行价', circCap: 50_000_000 },
  { name: '豫能控股', code: '001896', market: '主板',  limitRate: 0.10, axisType: 'limitUp10', refPrice: 16.93,   refLabel: '昨收', circCap: 500_000_000 },
  { name: '宝光股份', code: '600379', market: '主板',  limitRate: 0.10, axisType: 'limitUp10', refPrice: 15.25,   refLabel: '昨收', circCap: 300_000_000 },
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
    // 对称范围：以参考价为中心，取最大偏离的同向值再加倍
    const maxUp = Math.max(defaultRange.to - ref, 0)
    const maxDown = Math.max(ref - defaultRange.from, 0)
    const halfRange = Math.max(maxUp, maxDown, ref * 0.02)
    const paddedHalf = halfRange * 1.10
    const dataFrom = ref - paddedHalf
    const dataTo = ref + paddedHalf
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
    const { realFrom, realTo, realRange } = range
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

    // 以 refPrice 为中心对称生成刻度，确保0轴两侧数量一致
    const ticks: { coord: number, value: number, text: string, leftText?: string }[] = []
    const stepsPerSide = Math.ceil((realTo - ref) / niceInterval)
    for (let i = -stepsPerSide; i <= stepsPerSide; i++) {
      const price = +(ref + i * niceInterval).toFixed(2)
      if (price < realFrom || price > realTo) continue
      const rate = (price - realFrom) / realRange
      const coord = Math.round((1 - rate) * height)
      const pct = ((price - ref) / ref * 100)
      const sign = pct >= 0 ? '+' : ''
      ticks.push({ coord, value: price, text: `${sign}${pct.toFixed(0)}%`, leftText: price.toFixed(2) })
    }
    return ticks
  }
})

// ===== 自定义覆盖物：B/S/T 买卖点标记 =====

// 只阻止点击/拖拽事件，保留 mouseMove（hover 检测必需）和 mouseEnter/mouseLeave
const FIGURE_ALLOW_HOVER_ONLY = ['onClick', 'onDoubleClick', 'onRightClick', 'onPressedMoveStart', 'onPressedMoving', 'onPressedMoveEnd', 'onSelected', 'onDeselected']

// Hover 回调（由 React 组件设置）
type SignalHoverData = { text: string, bgColor: string, price: number, x: number, y: number }
let onSignalHover: ((data: SignalHoverData | null) => void) | null = null
let onSignalLeave: (() => void) | null = null

// 跟踪原生鼠标位置（viewport 坐标，供 tooltip 定位用）
let gMouseX = 0
let gMouseY = 0

const SIGNAL_COLORS: Record<string, string> = {
  'B': '#FF6D00',
  'S': '#2979FF',
  'T': '#AA00FF'
}

interface BuySellExtend {
  text: string
  bgColor: string
  chartType: 'daily' | 'minute'
}

const buySellMarker: OverlayTemplate<BuySellExtend> = {
  name: 'buySellMarker',
  totalStep: 2,
  needDefaultPointFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ coordinates, overlay, yAxis }) => {
    const cx = coordinates[0]?.x ?? 0
    const cy = coordinates[0]?.y ?? 0
    const px = coordinates[1]?.x ?? cx
    const py = coordinates[1]?.y ?? cy
    const text = overlay.extendData?.text ?? 'B'
    const bgColor = overlay.extendData?.bgColor ?? '#EF5350'
    const chartType = overlay.extendData?.chartType ?? 'daily'
    const figures: Array<Record<string, unknown>> = []

    // 方向：S在上方，B/T在下方
    const dir = text === 'S' ? -1 : 1
    const isMinute = chartType === 'minute'

    if (isMinute) {
      // 分时图：圆点圆心在分时线上，图标距圆点5px
      // 价格高于0轴→图标在下方，低于0轴→图标在上方
      const dotR = 3
      const dotY = cy
      const iconHalfH = 9
      const aboveZero = yAxis ? (cy < yAxis.convertToPixel(yAxis.getZeroValue() ?? 0)) : true
      const minuteDir = aboveZero ? 1 : -1
      const iconY = dotY + minuteDir * (dotR + iconHalfH + 5)

      figures.push({
        type: 'circle',
        attrs: { x: cx, y: dotY, r: dotR, isStroke: false },
        styles: { color: bgColor },
        ignoreEvent: true
      })
      figures.push({
        type: 'text',
        attrs: { x: cx, y: iconY, text, align: 'center', baseline: 'middle' },
        styles: {
          color: '#FFFFFF',
          backgroundColor: bgColor,
          size: 11,
          weight: 'bold',
          paddingLeft: 5,
          paddingRight: 5,
          paddingTop: 3,
          paddingBottom: 3
        },
        ignoreEvent: FIGURE_ALLOW_HOVER_ONLY
      })
    } else {
      // 日K：圆点距K线极端2px，图标边缘距圆点中心5px
      const dotR = 3
      const dotY = py + dir * 2
      const iconHalfH = 9
      const iconY = dotY + dir * (iconHalfH + 10)

      // 小圆点在 K 线影线位置
      figures.push({
        type: 'circle',
        attrs: { x: px, y: dotY, r: dotR, isStroke: false },
        styles: { color: bgColor },
        ignoreEvent: true
      })
      // 图标
      figures.push({
        type: 'text',
        attrs: { x: cx, y: iconY, text, align: 'center', baseline: 'middle' },
        styles: {
          color: '#FFFFFF',
          backgroundColor: bgColor,
          size: 11,
          weight: 'bold',
          paddingLeft: 5,
          paddingRight: 5,
          paddingTop: 3,
          paddingBottom: 3
        },
        ignoreEvent: FIGURE_ALLOW_HOVER_ONLY
      })
    }

    return figures as any
  }
}
registerOverlay(buySellMarker)

// ===== 自定义指标：量比曲线（当日分钟量比 = 当前量 / 日均分钟量） =====
registerIndicator({
  name: 'VolumeRatio',
  shortName: '量比',
  series: 'normal',
  precision: 2,
  figures: [
    { key: 'vr', title: '量比: ', type: 'line' }
  ],
  calc: (dataList) => {
    if (!dataList.length) return []
    const totalVol = dataList.reduce((s, d) => s + (d.volume ?? 0), 0)
    const avgVol = totalVol / dataList.length
    if (avgVol <= 0) return dataList.map(() => ({ vr: 1 }))
    return dataList.map(d => ({ vr: +((d.volume ?? 0) / avgVol).toFixed(4) }))
  }
})

// ===== 当前股票的涨跌幅限制（LimitMark / 涨停板坐标共用） =====
let currentLimitRate = 0.10

// ===== 自定义指标：涨停/跌停/炸板标记 + 连续涨停计数 =====
registerIndicator({
  name: 'LimitMark',
  shortName: '',
  series: 'price',
  calc: (dataList) => dataList.map(() => ({})),
  draw: ({ ctx, chart, xAxis, yAxis }) => {
    const dataList = chart.getDataList()
    const visibleRange = chart.getVisibleRange()
    const barSpace = chart.getBarSpace()
    const chartPeriod = chart.getPeriod()
    if (!visibleRange || !dataList.length) return true
    // 仅日K适用涨跌停标记
    if (chartPeriod?.type !== 'day') return true
    const { from, to } = visibleRange
    const limitRate = currentLimitRate
    const hasLimit = limitRate > 0

    const barW = (barSpace?.bar ?? 4) * 1.2
    const halfBarW = barW / 2

    let consecutiveUp = 0

    for (let i = from; i < to && i < dataList.length; i++) {
      const data = dataList[i]
      if (i === 0) { consecutiveUp = 0; continue }

      const prevClose = dataList[i - 1].close
      const limitUp = hasLimit ? +(prevClose * (1 + limitRate)).toFixed(2) : 0
      const limitDown = hasLimit ? +(prevClose * (1 - limitRate)).toFixed(2) : 0

      const isLimitUp = hasLimit && data.close >= limitUp
      const isLimitDown = hasLimit && data.close <= limitDown
      const isBlown = hasLimit && data.high >= limitUp && data.close < limitUp

      const x = xAxis.convertTimestampToPixel(data.timestamp)
      if (x == null) continue
      const openY = yAxis.convertToPixel(data.open)
      const closeY = yAxis.convertToPixel(data.close)
      const highY = yAxis.convertToPixel(data.high)
      if (openY == null || closeY == null) continue

      if (isLimitUp) {
        consecutiveUp++
        // 涨 停：黄色 K 线实体
        ctx.fillStyle = '#FFD700'
        const y = Math.min(openY, closeY)
        const h = Math.max(Math.abs(closeY - openY), 1)
        ctx.fillRect(x - halfBarW, y, barW, h)
        // K 线顶部标记连续涨停次数（至少 2px 间距）
        const topY = (highY ?? openY) - 2
        ctx.fillStyle = '#FFD700'
        ctx.font = 'bold 11px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'bottom'
        ctx.fillText(String(consecutiveUp), x, topY)
      } else if (isLimitDown) {
        consecutiveUp = 0
        // 跌停：深绿色 K 线实体（区别于普通下跌）
        ctx.fillStyle = '#1B5E20'
        const y = Math.min(openY, closeY)
        const h = Math.max(Math.abs(closeY - openY), 1)
        ctx.fillRect(x - halfBarW, y, barW, h)
      } else if (isBlown) {
        consecutiveUp = 0
        // 炸板：深蓝色 K 线实体（触及涨停但未封住）
        ctx.fillStyle = '#1565C0'
        const y = Math.min(openY, closeY)
        const h = Math.max(Math.abs(closeY - openY), 1)
        ctx.fillRect(x - halfBarW, y, barW, h)
      } else {
        consecutiveUp = 0
      }
    }
    return true
  }
})

// ===== 信号计算：MACD 金叉/死叉 → 覆盖物 =====
interface SignalPoint {
  dataIndex: number
  timestamp: number
  value: number
  pointerValue: number
  text: string
  bgColor: string
}
function computeSignals (dataList: KLineData[], isMinute: boolean): SignalPoint[] {
  const signals: SignalPoint[] = []
  if (dataList.length < 27) return signals

  const ema12s: number[] = []
  const ema26s: number[] = []
  const difs: number[] = []
  const deas: number[] = []

  for (let i = 0; i < dataList.length; i++) {
    const c = dataList[i].close
    ema12s[i] = i === 0 ? c : (c * 2 / 13) + (ema12s[i - 1] * 11 / 13)
    ema26s[i] = i === 0 ? c : (c * 2 / 27) + (ema26s[i - 1] * 25 / 27)
    difs[i] = ema12s[i] - ema26s[i]
    deas[i] = i === 0 ? difs[i] : (difs[i] * 2 / 10) + (deas[i - 1] * 8 / 10)
  }

  let maxHist = 0
  for (let i = 26; i < difs.length; i++) {
    maxHist = Math.max(maxHist, Math.abs(difs[i] - deas[i]))
  }

  let lastSignalIndex = -999
  const minSpacing = isMinute ? 15 : 3

  for (let i = 1; i < dataList.length; i++) {
    const goldenCross = difs[i] > deas[i] && difs[i - 1] <= deas[i - 1]
    const deadCross = difs[i] < deas[i] && difs[i - 1] >= deas[i - 1]
    const hist = Math.abs(difs[i] - deas[i])

    if (i - lastSignalIndex < minSpacing) continue

    let signal: SignalPoint | null = null

    if (goldenCross) {
      const base = isMinute ? dataList[i].close : dataList[i].low
      signal = {
        dataIndex: i,
        timestamp: dataList[i].timestamp,
        value: base,
        pointerValue: base,
        text: 'B',
        bgColor: SIGNAL_COLORS['B']
      }
    } else if (deadCross) {
      const base = isMinute ? dataList[i].close : dataList[i].high
      signal = {
        dataIndex: i,
        timestamp: dataList[i].timestamp,
        value: base,
        pointerValue: base,
        text: 'S',
        bgColor: SIGNAL_COLORS['S']
      }
    } else if (!isMinute && maxHist > 0 && hist < maxHist * 0.08 && i > 26) {
      signal = {
        dataIndex: i,
        timestamp: dataList[i].timestamp,
        value: dataList[i].low,
        pointerValue: dataList[i].low,
        text: 'T',
        bgColor: SIGNAL_COLORS['T']
      }
    }

    if (signal) {
      signals.push(signal)
      lastSignalIndex = i
    }
  }
  return signals
}

/** 在图表上创建买卖点覆盖物 */
function createSignalOverlays (chart: Chart, dataList: KLineData[], isMinute = false): void {
  chart.removeOverlay({ name: 'buySellMarker' })
  const signals = computeSignals(dataList, isMinute)
  const chartType = isMinute ? 'minute' : 'daily'
  signals.forEach((signal, idx) => {
    chart.createOverlay({
      name: 'buySellMarker',
      paneId: 'candle_pane',
      id: `signal_${idx}`,
      points: [
        { dataIndex: signal.dataIndex, timestamp: signal.timestamp, value: signal.value },
        { dataIndex: signal.dataIndex, timestamp: signal.timestamp, value: signal.pointerValue }
      ],
      extendData: { text: signal.text, bgColor: signal.bgColor, chartType },
      lock: true,
      onMouseEnter: () => {
        onSignalHover?.({
          text: signal.text,
          bgColor: signal.bgColor,
          price: signal.value,
          x: gMouseX,
          y: gMouseY
        })
      },
      onMouseLeave: () => {
        onSignalLeave?.()
      }
    })
  })
}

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
        volume: Math.round(vol),
        turnover: +(c * vol).toFixed(2)
      })
    }
  }
  // 补充 15:00 收盘时刻
  const last = k5min[k5min.length - 1]
  result.push({
    timestamp: last.timestamp,
    open: last.close,
    high: last.high,
    low: last.low,
    close: last.close,
    volume: Math.round((last.volume ?? 0) / 5),
    turnover: +((last.close ?? 0) * (last.volume ?? 0) / 5).toFixed(2)
  })
  return result
}

/** 根据日K线 OHLC 模拟生成当天的 1 分钟分时数据（9:30-15:00，共241根） */
function generateSimulatedMinuteData (dailyBar: KLineData): KLineData[] {
  const { open, high, low, close, timestamp, volume: dailyVol } = dailyBar
  const result: KLineData[] = []

  const d = new Date(timestamp)
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 30, 0, 0).getTime()
  const totalBars = 241
  const avgVol = Math.round((dailyVol ?? 100000) / totalBars)

  // 随机游走：从 open 走向 close，在 [low, high] 区间内波动
  let price = open
  for (let i = 0; i < totalBars; i++) {
    const ts = dayStart + i * 60 * 1000
    const progress = i / (totalBars - 1)
    // 目标价：从 open 线性过渡到 close
    const target = open + (close - open) * progress
    // 随机波动幅度为当日振幅的 8%
    const amp = (high - low) * 0.08
    const noise = (Math.random() - 0.5) * amp * 2
    const halfRange = (high - low) / 2
    // 靠近边界时拉回
    const midPrice = (high + low) / 2
    const bounceForce = (price - midPrice) / (halfRange || 1)
    const bounce = -bounceForce * amp * 0.3
    price = Math.min(high, Math.max(low, price + noise + bounce + (target - price) * 0.15))

    // 每根1分钟线的 OHLC 在 price 附近微调
    const barHigh = Math.min(high, price + Math.random() * amp * 0.5)
    const barLow = Math.max(low, price - Math.random() * amp * 0.5)
    const barOpen = i === 0 ? open : result[i - 1]?.close ?? price
    const barClose = i === totalBars - 1 ? close : price
    const vol = Math.round(avgVol * (0.3 + Math.random() * 1.4))

    result.push({
      timestamp: ts,
      open: +(barOpen.toFixed(2)),
      high: +(Math.max(barOpen, barClose, barHigh).toFixed(2)),
      low: +(Math.min(barOpen, barClose, barLow).toFixed(2)),
      close: +(barClose.toFixed(2)),
      volume: vol,
      turnover: +(price * vol).toFixed(2)
    })
  }
  return result
}

// ===== 集合竞价数据生成 =====

/** 回放日期（北京时区） */
const CA_REPLAY_DATE = '2026-04-30T00:00:00+08:00'

/**
 * 生成早盘集合竞价模拟数据（9:15-9:25，10 秒间隔）
 * 匹配价从昨收逐步收敛到开盘价，白色点线 + 红色已匹配量柱 + 红/绿未匹配量柱
 * volume=0 避免干扰 VOL 等指标（量柱由 overlay 绘制）
 */
function generateCallAuctionData (
  refPrice: number,
  firstMinuteBar: KLineData
): KLineData[] {
  const data: KLineData[] = []
  const dayStart = new Date(CA_REPLAY_DATE).getTime()
  const baseTime = dayStart + 9 * 3600 * 1000 + 15 * 60 * 1000 // 9:15
  const interval = 3 * 1000 // 3 秒
  const totalPoints = 201 // 9:15:00 ~ 9:25:00（10分钟），含两端
  const openPrice = firstMinuteBar.open
  const jitterAmp = refPrice * 0.0015
  const baseVol = Math.round((firstMinuteBar.volume ?? 10000) * 0.3)

  function getVolScale (p: number): number {
    if (p < 0.6) return 0.15 + 0.85 * (p / 0.6)
    return 1.0 - 0.7 * ((p - 0.6) / 0.4)
  }

  for (let i = 0; i < totalPoints; i++) {
    const ts = baseTime + i * interval
    const progress = i / (totalPoints - 1)
    // 匹配价：昨收 → 开盘价，带随机抖动（抖动幅度递减）
    const rawPrice = refPrice + (openPrice - refPrice) * progress
    const jitter = (Math.random() - 0.5) * jitterAmp * (1 - progress * 0.6)
    const matchPrice = +(rawPrice + jitter).toFixed(2)

    // 已匹配量（按轮廓比例放大）
    const matchedVol = Math.round(baseVol * getVolScale(progress))
    // direction=1 买方强（未匹配量红柱），-1 卖方强（绿柱）
    const direction = matchPrice >= openPrice ? 1 : -1
    // 未匹配量：方向越大，量越大
    const absDiff = Math.abs(matchPrice - refPrice) / refPrice
    const unmatchedRatio = 0.15 + absDiff * 3 + Math.random() * 0.25
    const unmatchedVol = Math.round(matchedVol * Math.min(unmatchedRatio, 1.2))

    data.push({
      timestamp: ts,
      open: matchPrice,
      high: matchPrice,
      low: matchPrice,
      close: matchPrice,
      volume: 0,
      turnover: 0,
      _matchedVol: matchedVol,
      _unmatchedVol: unmatchedVol,
      _direction: direction
    } as any)
  }
  return data
}

/**
 * 尾盘集合竞价模拟数据（14:57-15:00，10 秒间隔）
 * 匹配价在最后一根分钟线收盘价附近小幅波动，最终定盘
 */
function generateClosingCallAuctionData (
  lastMinuteBar: KLineData
): KLineData[] {
  const data: KLineData[] = []
  const dayStart = new Date(CA_REPLAY_DATE).getTime()
  const baseTime = dayStart + 14 * 3600 * 1000 + 57 * 60 * 1000 // 14:57
  const interval = 3 * 1000 // 3 秒
  const totalPoints = 61 // 14:57:00 ~ 15:00:00（3分钟），含两端
  const basePrice = lastMinuteBar.close
  const jitterAmp = basePrice * 0.001
  const baseVol = Math.round((lastMinuteBar.volume ?? 8000) * 0.3)

  function getClosingVolScale (p: number): number {
    if (p < 0.65) return 0.3 + 0.7 * (p / 0.65)
    return 1.0 - 0.5 * ((p - 0.65) / 0.35)
  }

  for (let i = 0; i < totalPoints; i++) {
    const ts = baseTime + i * interval
    const progress = i / (totalPoints - 1)
    const jitter = (Math.random() - 0.5) * jitterAmp * (1 - progress * 0.5)
    const matchPrice = +(basePrice + jitter).toFixed(2)
    const direction = matchPrice >= basePrice ? 1 : -1

    const matchedVol = Math.round(baseVol * getClosingVolScale(progress))
    const absDiff = Math.abs(matchPrice - basePrice) / basePrice
    const unmatchedRatio = 0.1 + absDiff * 2 + Math.random() * 0.2
    const unmatchedVol = Math.round(matchedVol * Math.min(unmatchedRatio, 0.8))

    data.push({
      timestamp: ts,
      open: matchPrice,
      high: matchPrice,
      low: matchPrice,
      close: matchPrice,
      volume: 0,
      turnover: 0,
      _matchedVol: matchedVol,
      _unmatchedVol: unmatchedVol,
      _direction: direction
    } as any)
  }
  return data
}

/** 集合竞价数据缓存 */
const CA_DATA_MAP: Record<string, KLineData[]> = {}
const CA_CLOSING_MAP: Record<string, KLineData[]> = {}

/** 真实CA数据 → KLineData[] 转换 */
function convertRealCAData (
  bars: Array<{ timestamp: number; price: number; matchedVol: number; direction: number }>,
  refPrice: number
): KLineData[] {
  let prevPrice = refPrice
  return bars.map(b => {
    const absDiff = Math.abs(b.price - prevPrice) / refPrice
    const unmatchedVol = Math.round(b.matchedVol * Math.min(0.1 + absDiff * 5 + Math.random() * 0.2, 0.8))
    const result: any = {
      timestamp: b.timestamp,
      open: b.price,
      high: b.price,
      low: b.price,
      close: b.price,
      volume: 0,
      turnover: 0,
      _matchedVol: b.matchedVol,
      _unmatchedVol: unmatchedVol,
      _direction: b.direction,
    }
    prevPrice = b.price
    return result
  })
}

function getCAData (code: string, refPrice: number, firstBar: KLineData): KLineData[] {
  const realFile = CA_DATA_FILE_MAP[code]
  if (realFile) {
    return convertRealCAData(realFile.morning, realFile.refPrice)
  }
  if (!CA_DATA_MAP[code]) {
    CA_DATA_MAP[code] = generateCallAuctionData(refPrice, firstBar)
  }
  return CA_DATA_MAP[code]
}

function getCAClosingData (code: string, lastBar: KLineData): KLineData[] {
  const realFile = CA_DATA_FILE_MAP[code]
  if (realFile) {
    return convertRealCAData(realFile.closing, realFile.refPrice)
  }
  if (!CA_CLOSING_MAP[code]) {
    CA_CLOSING_MAP[code] = generateClosingCallAuctionData(lastBar)
  }
  return CA_CLOSING_MAP[code]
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

/** 将日K数据聚合成周K/月K */
function aggregateToPeriod (dailyData: KLineData[], periodType: string, span: number): KLineData[] {
  if (periodType === 'day' && span === 1) return dailyData
  const map = new Map<string, KLineData>()
  for (const bar of dailyData) {
    const d = new Date(bar.timestamp)
    let key: string
    if (periodType === 'week') {
      const dayOfWeek = d.getDay()
      const diff = d.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1)
      const monday = new Date(d.getFullYear(), d.getMonth(), diff)
      key = monday.toISOString().slice(0, 10)
    } else if (periodType === 'month') {
      key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    } else {
      return dailyData
    }
    const existing = map.get(key)
    if (existing) {
      existing.high = Math.max(existing.high, bar.high)
      existing.low = Math.min(existing.low, bar.low)
      existing.close = bar.close
      existing.volume = (existing.volume ?? 0) + (bar.volume ?? 0)
    } else {
      map.set(key, { ...bar, volume: bar.volume ?? 0 })
    }
  }
  return Array.from(map.values())
}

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
export default function TonghuashunPage () {
  const [selectedIdx, setSelectedIdx] = useState(0)
  const selected = STOCK_LIST[selectedIdx]
  const closeInfo = getCloseInfo(selected.code)

  const dailyRef = useRef<HTMLDivElement>(null)
  const minuteRef = useRef<HTMLDivElement>(null)
  const dailyChartRef = useRef<Chart | null>(null)
  const minuteChartRef = useRef<Chart | null>(null)

  const caChartRef = useRef<HTMLDivElement>(null)

  // ===== 跨图十字线覆盖层 =====
  const gridRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const caTooltipRef = useRef<HTMLDivElement>(null)
  const tooltipSideRef = useRef(true) // true=左侧, false=右侧
  const lastFlipTimeRef = useRef(0)
  const [, setFlipTick] = useState(0)
  const crosshairRef = useRef<{ show: boolean; y: number; price: number; percent: number }>({ show: false, y: 0, price: 0, percent: 0 })

  /** 在 canvas 上绘制跨图十字线 */
  function drawCrosshair (canvas: HTMLCanvasElement, grid: HTMLDivElement): void {
    const dpr = window.devicePixelRatio || 1
    const rect = grid.getBoundingClientRect()
    const w = Math.round(rect.width * dpr)
    const h = Math.round(rect.height * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, rect.width, rect.height)

    const ch = crosshairRef.current
    if (!ch.show) return

    const W = rect.width
    const { y, price, percent } = ch

    // 水平虚线（贯穿整个网格）
    ctx.save()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.lineWidth = 1
    ctx.setLineDash([3, 4])
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(W, y)
    ctx.stroke()
    ctx.restore()

    // 左侧价格标签
    const priceText = price.toFixed(2)
    ctx.font = 'bold 10px "SF Mono", Monaco, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const pBgW = Math.max(ctx.measureText(priceText).width + 10, 48)
    ctx.fillStyle = 'rgba(17, 24, 39, 0.85)'
    ctx.fillRect(2, y - 7, pBgW, 14)
    ctx.fillStyle = '#4A90D9'
    ctx.fillText(priceText, 2 + pBgW / 2, y)

    // 右侧百分比标签
    const pctText = `${percent >= 0 ? '+' : ''}${percent.toFixed(2)}%`
    const pctBgW = Math.max(ctx.measureText(pctText).width + 10, 48)
    ctx.fillStyle = 'rgba(17, 24, 39, 0.85)'
    ctx.fillRect(W - pctBgW - 2, y - 7, pctBgW, 14)
    ctx.fillStyle = '#FFD700'
    ctx.fillText(pctText, W - 2 - pctBgW / 2, y)
  }

  // canvas 尺寸随网格变化
  useEffect(() => {
    const onResize = () => {
      const canvas = overlayRef.current
      const grid = gridRef.current
      if (!canvas || !grid) return
      drawCrosshair(canvas, grid)
    }
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // ===== 集合竞价显示/隐藏 =====
  const [caVisible, setCaVisible] = useState(true)

  // ===== 浮动信息浮窗（三个图表各自独立） =====
  const [floatingCa, setFloatingCa] = useState(true)
  const [floatingDaily, setFloatingDaily] = useState(true)
  const [floatingMinute, setFloatingMinute] = useState(true)
  const floatingCaRef = useRef(true)
  const floatingDailyRef = useRef(true)
  const floatingMinuteRef = useRef(true)
  floatingCaRef.current = floatingCa
  floatingDailyRef.current = floatingDaily
  floatingMinuteRef.current = floatingMinute

  // 滚动 tick — 用于强制 tooltip 重新计算 viewport 位置
  const [, setScrollTick] = useState(0)
  useEffect(() => {
    const onScroll = () => setScrollTick(t => t + 1)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  interface TooltipInfo {
    time: string
    timeY?: string // 日K年份单独一行
    open: number
    high: number
    low: number
    close: number
    volume: number
    turnover: number
    changePct: number
    avgPrice: number | null
    change?: number // 涨跌额（close - refPrice）
    turnoverRate?: number // 仅日K
    mouseX: number
    mouseY: number
    stockName: string
    stockCode: string
    source: 'ca' | 'minute' | 'daily'
  }
  const [tooltipInfo, setTooltipInfo] = useState<TooltipInfo | null>(null)

  // ===== 内置 tooltip 显隐（各图分开控制） =====
  // 注意：不修改 indicator.tooltip.showRule，否则 VOL/MACD 等副图指标名称标签会被隐藏
  useEffect(() => {
    if (!dailyChartRef.current) return
    const defaultLegends = [
      { title: 'time', value: '{time}' },
      { title: 'open', value: '{open}' },
      { title: 'high', value: '{high}' },
      { title: 'low', value: '{low}' },
      { title: 'close', value: '{close}' },
      { title: 'volume', value: '{volume}' }
    ]
    dailyChartRef.current.setStyles({
      candle: { tooltip: { showRule: 'always', legend: { template: floatingDaily ? [] : defaultLegends } } },
      crosshair: { show: true }
    })
  }, [floatingDaily])

  useEffect(() => {
    const chart = minuteChartRef.current
    if (!chart) return
    const defaultLegends = [
      { title: 'time', value: '{time}' },
      { title: 'open', value: '{open}' },
      { title: 'high', value: '{high}' },
      { title: 'low', value: '{low}' },
      { title: 'close', value: '{close}' },
      { title: 'volume', value: '{volume}' }
    ]
    chart.setStyles({
      candle: { tooltip: { showRule: 'always', legend: { template: floatingMinute ? [] : defaultLegends } } },
      crosshair: { show: true }
    })
    // 浮窗开启时隐藏 AVP tooltip 数据行（保留黄线）
    const avpList = chart.getIndicators({ name: 'AVP' })
    if (avpList.length > 0) {
      const avp = avpList[0] as any
      if (floatingMinute) {
        if (!avp._savedAvpTooltip) avp._savedAvpTooltip = avp.createTooltipDataSource
        chart.overrideIndicator({ name: 'AVP', createTooltipDataSource: () => ({ name: '', calcParamsText: '', legends: [], features: [] }) })
      } else {
        const saved = avp._savedAvpTooltip
        if (saved) chart.overrideIndicator({ name: 'AVP', createTooltipDataSource: saved })
      }
    }
  }, [floatingMinute])

  // 集合竞价浮窗侧边切换（在 grid onMouseMove 中处理，此处不再需要）
  // 保留空 effect 避免后续合并冲突误删

  // ===== 信号 hover 浮窗状态 =====
  const [signalTip, setSignalTip] = useState<{ show: boolean, text: string, bgColor: string, price: number, x: number, y: number }>({
    show: false, text: '', bgColor: '', price: 0, x: 0, y: 0
  })

  // ===== Mini 分时图弹窗状态 =====
  const [miniOpen, setMiniOpen] = useState(false)
  const [miniInfo, setMiniInfo] = useState<{
    stockName: string
    stockCode: string
    dateStr: string
    minuteData: KLineData[]
    axisType: string
    refPrice: number
  } | null>(null)
  const miniRef = useRef<HTMLDivElement>(null)
  const miniChartRef = useRef<Chart | null>(null)
  const lastClickedBarRef = useRef<{ bar: KLineData, axisType: string, refPrice: number, stockName: string, stockCode: string } | null>(null)
  const selectedRef = useRef(selected)
  selectedRef.current = selected

  // ===== K 线周期切换 =====
  const PERIODS = [
    { type: 'day' as const, span: 1, label: '日K' },
    { type: 'week' as const, span: 1, label: '周K' },
    { type: 'month' as const, span: 1, label: '月K' },
  ]
  const [currentPeriod, setCurrentPeriod] = useState(PERIODS[0])

  // ===== 新股无涨跌幅限制下的数据范围（用于 AxisRuler / crosshair） =====
  const noLimitRange = useMemo(() => {
    if (selected.limitRate !== -1) return null
    const data = MINUTE_1M_DATA_MAP[selected.code]
    if (!data?.length) return null
    let min = data[0].low, max = data[0].high
    for (const d of data) {
      if (d.low < min) min = d.low
      if (d.high > max) max = d.high
    }
    return { min, max }
  }, [selected])

  // ===== 集合竞价数据（常驻，切换股票时自动跟随） =====
  const caData = useMemo(() => {
    const stock = STOCK_LIST[selectedIdx]
    const regularData = MINUTE_1M_DATA_MAP[stock.code]
    if (!regularData?.length) return null
    return {
      morning: getCAData(stock.code, stock.refPrice, regularData[0]),
      closing: getCAClosingData(stock.code, regularData[regularData.length - 1]),
      refPrice: stock.refPrice,
      limitRate: stock.limitRate,
      axisType: stock.axisType
    }
  }, [selectedIdx])

  // ===== 分时图买卖点信号 =====
  const minuteSignals = useMemo(() => {
    const data = MINUTE_1M_DATA_MAP[STOCK_LIST[selectedIdx].code]
    if (!data?.length) return []
    return computeSignals(data, true)
  }, [selectedIdx])

  const handleMiniSignalHover = useCallback((data: { text: string; bgColor: string; price: number; x: number; y: number } | null) => {
    if (data) {
      setSignalTip({ show: true, text: data.text, bgColor: data.bgColor, price: data.price, x: data.x, y: data.y })
    } else {
      setSignalTip(prev => ({ ...prev, show: false }))
    }
  }, [])

  /** 关闭 mini 分时图弹窗 */
  const closeMini = useCallback(() => {
    if (miniChartRef.current) {
      dispose(miniChartRef.current)
      miniChartRef.current = null
    }
    setMiniOpen(false)
    setMiniInfo(null)
  }, [])

  /** 对分时图加载全部数据并自动适配间距 */
  const applyBarSpaceFit = useCallback((chart: Chart, data: KLineData[]) => {
    const mainBounding = chart.getSize('candle_pane', 'main')
    if (!mainBounding) return
    const barSpace = mainBounding.width / data.length
    chart.setBarSpace(Math.max(1, barSpace))
    chart.setOffsetRightDistance(0)
    chart.setDataLoader({
      getBars ({ callback }) { callback(data, false) }
    })
  }, [])

  /** 切换K线周期 */
  const switchPeriod = useCallback((p: typeof PERIODS[number]) => {
    setCurrentPeriod(p)
    dailyChartRef.current?.setPeriod({ type: p.type, span: p.span })
  }, [])

  // 切换股票
  const switchStock = useCallback((idx: number) => {
    if (idx === selectedIdx) return
    setSelectedIdx(idx)
    setTooltipInfo(null)
    const stock = STOCK_LIST[idx]
    const minuteChart = minuteChartRef.current
    const dailyChart = dailyChartRef.current

    // 更新参考价和涨跌幅限制（Y 轴回调 + LimitMark 共用）
    currentRefPrice = stock.refPrice
    currentLimitRate = stock.limitRate > 0 ? stock.limitRate : 0

    // 更新分时图
    if (minuteChart) {
      minuteChart.setSymbol({ ticker: stock.code, name: stock.name })
      minuteChart.setStyles({
        candle: { tooltip: { title: { template: `{ticker} · ${stock.name} · {period}` } } }
      })
      minuteChart.setPaneOptions({ id: 'candle_pane', axis: { name: stock.axisType, zeroValue: stock.refPrice } })
      const data = MINUTE_1M_DATA_MAP[stock.code]
      if (data) {
        applyBarSpaceFit(minuteChart, data)
        setTimeout(() => createSignalOverlays(minuteChart, data, true), 200)
      }
    }

    // 更新日K图
    if (dailyChart) {
      dailyChart.setSymbol({ ticker: stock.code, name: stock.name })
      dailyChart.setStyles({
        candle: { tooltip: { title: { template: `{ticker} · ${stock.name} · {period}` } } }
      })
    }
  }, [selectedIdx, applyBarSpaceFit])

  useEffect(() => {
    // 全局跟踪鼠标 viewport 坐标（日K、分时图、mini弹窗通用）
    const onMouseMove = (e: MouseEvent) => {
      gMouseX = e.clientX
      gMouseY = e.clientY
    }
    document.addEventListener('mousemove', onMouseMove)

    // 设置信号 hover 回调（模块级变量 → React 状态）
    onSignalHover = (data) => {
      if (data) {
        setSignalTip({ show: true, text: data.text, bgColor: data.bgColor, price: data.price, x: data.x, y: data.y })
      }
    }
    onSignalLeave = () => {
      setSignalTip(prev => ({ ...prev, show: false }))
    }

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

      // 主图顶部间距（留给MA标签和买卖点标记）
      chart.setPaneOptions({ id: 'candle_pane', axis: { gap: { top: 0.35, bottom: 0.12 } } })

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
          },
          tooltip: {
            title: { template: `{ticker} · ${STOCK_LIST[0].name} · {period}` },
            // 初始应用浮窗状态（浮窗默认开启 → 隐藏数据行）
            legend: { template: floatingDaily ? [] : [
              { title: 'time', value: '{time}' },
              { title: 'open', value: '{open}' },
              { title: 'high', value: '{high}' },
              { title: 'low', value: '{low}' },
              { title: 'close', value: '{close}' },
              { title: 'volume', value: '{volume}' }
            ] }
          }
        },
        indicator: {
          bars: [{
            upColor: '#EF5350',
            downColor: '#26A69A',
            noChangeColor: '#888888'
          }]
        },
        crosshair: {
          show: true,
          horizontal: { show: true, text: { show: true } },
          vertical: { show: true, text: { show: true } }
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

      // 数据加载器根据 symbol + period 返回对应聚合数据
      const dailyChart = chart
      chart.setDataLoader({
        getBars ({ symbol, period, callback }) {
          const rawData = DAILY_MAP[symbol?.ticker ?? ''] ?? []
          const data = aggregateToPeriod(rawData, period.type, period.span)
          callback(data, false)
          // B/S/T 信号覆盖物仅适用于日K
          if (period.type === 'day' && period.span === 1) {
            setTimeout(() => createSignalOverlays(dailyChart, rawData, false), 200)
          }
        }
      })

      // 记录最后一次点击的 K 线数据（供原生 dblclick 使用）
      chart.subscribeAction('onCandleBarClick', (data: unknown) => {
        const payload = data as { dataIndex: number, data: { current: KLineData | null } }
        const bar = payload?.data?.current
        if (!bar) return
        const sel = selectedRef.current
        lastClickedBarRef.current = {
          bar,
          axisType: sel.axisType,
          refPrice: sel.refPrice,
          stockName: sel.name,
          stockCode: sel.code
        }
      })

      // 原生 DOM 双击 → 弹出 mini 分时图
      dailyRef.current!.addEventListener('dblclick', () => {
        const info = lastClickedBarRef.current
        if (!info) return
        const minuteData = generateSimulatedMinuteData(info.bar)
        const d = new Date(info.bar.timestamp)
        setMiniInfo({
          stockName: info.stockName,
          stockCode: info.stockCode,
          dateStr: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
          minuteData,
          axisType: info.axisType,
          refPrice: info.refPrice
        })
        setMiniOpen(true)
      })

      // ===== 主图指标 =====
      chart.createIndicator({ name: 'MA', calcParams: [5, 10, 30, 60] }, false, { id: 'candle_pane' })
      // 涨停/跌停/炸板标记 + 连续涨停计数
      chart.createIndicator({ name: 'LimitMark' }, false, { id: 'candle_pane' })

      // ===== 幅图指标 =====
      chart.createIndicator({ name: 'VOL', calcParams: [5, 10, 20] }, false, { height: 90 })
      chart.createIndicator({ name: 'AMOUNT', calcParams: [5, 10, 20] }, false, { height: 90 })
      chart.createIndicator({ name: 'MACD', calcParams: [12, 26, 9] }, false, { height: 120 })
      chart.createIndicator({ name: 'KDJ', calcParams: [9, 3, 3] }, false, { height: 120 })
      chart.createIndicator({ name: 'RSI', calcParams: [6, 12, 24] }, false, { height: 120 })

      // 日K十字光标 → 浮动浮窗
      chart.subscribeAction('onCrosshairChange', () => {
        try {
          if (!floatingDailyRef.current) { setTooltipInfo(null); return }
          const st = (chart as any).getChartStore()
          const xh = st?.getCrosshair?.()
          const d = xh?.kLineData
          if (!d) { setTooltipInfo(null); return }
          const cap = selectedRef.current.circCap
          const date = new Date(d.timestamp)
          const dailyVol = d.volume ?? 0
          setTooltipInfo({
            time: `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
            timeY: `${date.getFullYear()}`,
            open: d.open, high: d.high, low: d.low, close: d.close,
            volume: dailyVol, turnover: d.turnover ?? dailyVol * d.close * 100,
            changePct: (d.close - currentRefPrice) / currentRefPrice * 100,
            avgPrice: null,
            turnoverRate: cap > 0 ? dailyVol / cap * 100 : undefined,
            mouseX: gMouseX, mouseY: gMouseY,
            stockName: selectedRef.current.name, stockCode: selectedRef.current.code,
            source: 'daily'
          })
        } catch { /* ignore */ }
      })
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
        yAxis: {
          tickText: {
            marginStart: 5,
            marginEnd: 5
          }
        },
        crosshair: {
          show: true,
          horizontal: { show: true, text: { show: true } },
          vertical: { show: true, text: { show: true } }
        },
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

      chart.setSymbol({ ticker: firstCode, name: STOCK_LIST[0].name })
      chart.setStyles({
        candle: { tooltip: {
          title: { template: `{ticker} · ${STOCK_LIST[0].name} · {period}` },
          legend: { template: floatingMinute ? [] : [
            { title: 'time', value: '{time}' },
            { title: 'open', value: '{open}' },
            { title: 'high', value: '{high}' },
            { title: 'low', value: '{low}' },
            { title: 'close', value: '{close}' },
            { title: 'volume', value: '{volume}' }
          ] }
        } }
      })
      chart.setPeriod({ type: 'minute', span: 1 })
      chart.setPaneOptions({ id: 'candle_pane', axis: { name: selected.axisType, zeroValue: selected.refPrice } })

      const initialData = MINUTE_1M_DATA_MAP[firstCode]

      // 在数据加载前估算 barSpace，避免首次渲染使用默认间距导致左侧数据缺失
      const containerWidth = minuteRef.current?.clientWidth ?? 800
      const estBarSpace = (containerWidth - 130) / initialData.length
      chart.setBarSpace(Math.max(1, estBarSpace))
      chart.setOffsetRightDistance(0)

      chart.setDataLoader({
        getBars ({ callback }) {
          callback(initialData, false)
        }
      })

      chart.createIndicator({ name: 'VOL', calcParams: [5, 10, 20] }, false, { height: 80 })
      chart.createIndicator({ name: 'AMOUNT', calcParams: [5, 10, 20] }, false, { height: 80 })
      chart.createIndicator({ name: 'VolumeRatio' }, false, { height: 60 })

      const minuteChart = chart
      // 布局完成后用精确值修正 barSpace + 分时图附加功能
      requestAnimationFrame(() => {
        const mainBounding = minuteChart.getSize('candle_pane', 'main')
        if (mainBounding) {
          const exactBarSpace = mainBounding.width / initialData.length
          minuteChart.setBarSpace(Math.max(1, exactBarSpace))
        }

        // 前收盘价水平线（灰色虚线）
        const prevClose = selectedRef.current.refPrice
        minuteChart.createOverlay({
          name: 'horizontalStraightLine',
          paneId: 'candle_pane',
          points: [{ value: prevClose }],
          styles: { line: { style: 'dashed', dashedValue: [4, 4] as any, color: '#888888', size: 1 } },
          lock: true
        })

        // 上下午分界线（11:30 竖虚线）
        const halfDayTs = initialData[120]?.timestamp
        if (halfDayTs) {
          minuteChart.createOverlay({
            name: 'verticalStraightLine',
            paneId: 'candle_pane',
            points: [{ timestamp: halfDayTs, value: prevClose }],
            styles: { line: { style: 'dashed', dashedValue: [3, 3] as any, color: '#666666', size: 1 } },
            lock: true
          })
        }

        // 均价线 AVP（黄色）
        minuteChart.createIndicator({ name: 'AVP' }, false, { id: 'candle_pane' })
        // 初始根据浮窗状态隐藏 AVP tooltip 数据行（保留黄线）
        if (floatingMinuteRef.current) {
          const avp = minuteChart.getIndicators({ name: 'AVP' })?.[0] as any
          if (avp && !avp._savedAvpTooltip) {
            avp._savedAvpTooltip = avp.createTooltipDataSource
            minuteChart.overrideIndicator({ name: 'AVP', createTooltipDataSource: () => ({ name: '', calcParamsText: '', legends: [], features: [] }) })
          }
        }
        minuteChart.setStyles({
          indicator: { line: { upColor: '#FFD700', downColor: '#FFD700', color: '#FFD700', size: 1 } }
        })

        setTimeout(() => createSignalOverlays(minuteChart, initialData, true), 200)
      })

      // 分时图十字光标 → 浮动浮窗
      minuteChart.subscribeAction('onCrosshairChange', () => {
        try {
          if (!floatingMinuteRef.current) { setTooltipInfo(null); return }
          const st = (minuteChart as any).getChartStore()
          const xh = st?.getCrosshair?.()
          const d = xh?.kLineData
          if (!d) { setTooltipInfo(null); return }
          const date = new Date(d.timestamp)
          const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
          let avgPrice: number | null = null
          const avpList = minuteChart.getIndicators({ name: 'AVP' })
          if (avpList.length > 0) {
            const r = (avpList[0] as any).result?.[xh.dataIndex]
            if (r?.avp != null) avgPrice = r.avp
          }
          const minuteVol = d.volume ?? 0
          setTooltipInfo({
            time,
            open: d.open, high: d.high, low: d.low, close: d.close,
            volume: minuteVol, turnover: d.turnover ?? minuteVol * d.close * 100,
            change: d.close - currentRefPrice,
            changePct: (d.close - currentRefPrice) / currentRefPrice * 100,
            avgPrice, mouseX: gMouseX, mouseY: gMouseY,
            stockName: selectedRef.current.name, stockCode: selectedRef.current.code,
            source: 'minute'
          })
        } catch { /* ignore */ }
      })
    }

    const handleResize = () => {
      dailyChartRef.current?.resize()
      minuteChartRef.current?.resize()
    }
    window.addEventListener('resize', handleResize)

    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('resize', handleResize)
      if (dailyChartRef.current) { dispose(dailyChartRef.current); dailyChartRef.current = null }
      if (minuteChartRef.current) { dispose(minuteChartRef.current); minuteChartRef.current = null }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ===== 调试：轮询显示 crosshair 事件统计 =====
  // ===== Mini 分时图弹窗：初始化/销毁 chart =====
  useEffect(() => {
    if (!miniOpen || !miniInfo || !miniRef.current) return
    const chart = init(miniRef.current, {
      styles: 'dark',
      locale: 'zh-CN',
      timezone: 'Asia/Shanghai'
    })
    if (!chart) return
    miniChartRef.current = chart

    chart.setStyles({
      yAxis: {
        tickText: { marginStart: 5, marginEnd: 5 }
      },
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
        priceMark: { show: false }
      },
      indicator: { lastValueMark: { show: false } }
    })

    chart.setScrollEnabled(false)
    chart.setZoomEnabled(false)
    chart.setSymbol({ ticker: miniInfo.stockCode })
    chart.setPeriod({ type: 'minute', span: 1 })

    // 使用涨停板坐标（与主页分时图一致）
    currentRefPrice = miniInfo.refPrice
    chart.setPaneOptions({
      id: 'candle_pane',
      axis: { name: miniInfo.axisType, zeroValue: miniInfo.refPrice }
    })

    const data = miniInfo.minuteData
    chart.setOffsetRightDistance(0)
    const barSpace = (miniRef.current.clientWidth - 140) / data.length
    chart.setBarSpace(Math.max(1, barSpace))

    chart.setDataLoader({
      getBars ({ callback }) {
        callback(data, false)
        setTimeout(() => createSignalOverlays(chart, data, true), 200)
      }
    })

    return () => {
      // 恢复主页股票参考价
      currentRefPrice = selectedRef.current.refPrice
      dispose(chart)
      miniChartRef.current = null
    }
  }, [miniOpen, miniInfo])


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

      {caData && (<>
        <section style={s.section}>
          <div style={s.sectionHeader}>
            <h2 style={s.sectionTitle}>集合竞价分时图</h2>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                onClick={() => setFloatingCa(v => !v)}
                style={floatingCa ? s.periodBtnActive : s.periodBtn}
              >
                浮窗 <span style={s.btnSub}>{floatingCa ? '开' : '关'}</span>
              </button>
              <button
                onClick={() => setCaVisible(v => !v)}
                style={caVisible ? s.periodBtnActive : s.periodBtn}
              >
                竞价 <span style={s.btnSub}>{caVisible ? '开' : '关'}</span>
              </button>
            </div>
          </div>
          <div ref={gridRef}
            style={{
              display: 'grid',
              gridTemplateColumns: caVisible ? '52px 180px 1fr 180px 52px' : '52px 1fr 52px',
              gridTemplateRows: '298px 120px 28px',
              gap: 0,
              position: 'relative'
            }}
            onMouseMove={(e) => {
              if (!caData) return
              const grid = gridRef.current
              const canvas = overlayRef.current
              if (!grid || !canvas) return
              const rect = grid.getBoundingClientRect()
              // 浮窗防遮挡切换（先于 Y 边界检查，确保任何 Y 位置都能触发）
              if (floatingCaRef.current && caTooltipRef.current) {
                const tipRect = caTooltipRef.current.getBoundingClientRect()
                if (e.clientX >= tipRect.left - 10 && e.clientX <= tipRect.right + 10) {
                  const now = Date.now()
                  if (now - lastFlipTimeRef.current > 500) {
                    lastFlipTimeRef.current = now
                    tooltipSideRef.current = !tooltipSideRef.current
                    setFlipTick(t => t + 1)
                  }
                }
              }
              const my = e.clientY - rect.top
              if (my < 0 || my > 298) return
              let limitDown: number, limitUp: number
              if (caData.limitRate > 0) {
                limitDown = caData.refPrice * (1 - caData.limitRate)
                limitUp = caData.refPrice * (1 + caData.limitRate)
              } else if (noLimitRange) {
                const half = Math.max(noLimitRange.max - caData.refPrice, caData.refPrice - noLimitRange.min, caData.refPrice * 0.02) * 1.10
                limitDown = caData.refPrice - half
                limitUp = caData.refPrice + half
              } else {
                limitDown = caData.refPrice * 0.90
                limitUp = caData.refPrice * 1.10
              }
              const origRange = limitUp - limitDown
              const topGap = caData.axisType === 'noLimit' ? 0.20 : 0.18
              const bottomGap = caData.axisType === 'noLimit' ? 0.10 : 0.01
              const extendedFrom = limitDown - origRange * bottomGap
              const extendedTo = limitUp + origRange * topGap
              const rate = 1 - (my / 298)
              const price = rate * (extendedTo - extendedFrom) + extendedFrom
              const percent = (price - caData.refPrice) / caData.refPrice * 100
              crosshairRef.current = { show: true, y: my, price, percent }
              drawCrosshair(canvas, grid)
            }}
            onMouseLeave={() => {
              const canvas = overlayRef.current
              const grid = gridRef.current
              if (!canvas || !grid) return
              crosshairRef.current = { show: false, y: 0, price: 0, percent: 0 }
              drawCrosshair(canvas, grid)
            }}>
            {/* 左坐标 */}
            <div style={{ gridRow: 1, gridColumn: 1 }}>
              <AxisRuler type="price" refPrice={caData.refPrice} limitRate={caData.limitRate} height={298} axisType={caData.axisType} dataMin={noLimitRange?.min} dataMax={noLimitRange?.max} />
            </div>
            {/* 早盘竞价（跨两行，含量柱副图） */}
            {caVisible && (
              <div style={{ gridRow: '1 / 3', gridColumn: 2, background: '#1a1a2e', borderRadius: 6, overflow: 'hidden' }}>
                <CallAuctionChart
                  key={`${STOCK_LIST[selectedIdx].code}-ca-morning`}
                  morningData={caData.morning}
                  closingData={[]}
                  refPrice={caData.refPrice}
                  limitRate={caData.limitRate}
                  axisType={caData.axisType}
                  height={418}
                  showYAxis={false}
                  showXAxis={false}
                  volumePaneHeight={120}
                />
              </div>
            )}
            {/* 分时图（跨两行，含成交量副图） */}
            <div ref={caChartRef} style={{ gridRow: '1 / 3', gridColumn: caVisible ? 3 : 2, background: '#1a1a2e', borderRadius: 6, overflow: 'hidden' }}>
              <MiniTimeShareChart
                key={`${STOCK_LIST[selectedIdx].code}-${caVisible}`}
                data={MINUTE_1M_DATA_MAP[STOCK_LIST[selectedIdx].code] ?? []}
                refPrice={caData.refPrice}
                axisType={caData.axisType}
                height={418}
                stockCode={STOCK_LIST[selectedIdx].code}
                stockName={STOCK_LIST[selectedIdx].name}
                signals={minuteSignals}
                onSignalHover={handleMiniSignalHover}
                onCrosshairChange={(data) => {
                  if (!data) { setTooltipInfo(null); return }
                  setTooltipInfo({
                    ...data, mouseX: gMouseX, mouseY: gMouseY,
                    change: data.close - caData.refPrice,
                    stockName: STOCK_LIST[selectedIdx].name,
                    stockCode: STOCK_LIST[selectedIdx].code,
                    source: 'ca'
                  })
                }}
                hideTooltip={floatingCa}
              />
            </div>
            {/* 尾盘竞价（跨两行，含量柱副图） */}
            {caVisible && (
              <div style={{ gridRow: '1 / 3', gridColumn: 4, background: '#1a1a2e', borderRadius: 6, overflow: 'hidden' }}>
                <CallAuctionChart
                  key={`${STOCK_LIST[selectedIdx].code}-ca-closing`}
                  morningData={[]}
                  closingData={caData.closing}
                  refPrice={caData.refPrice}
                  limitRate={caData.limitRate}
                  axisType={caData.axisType}
                  height={418}
                  showYAxis={false}
                  showXAxis={false}
                  volumePaneHeight={120}
                />
              </div>
            )}
            {/* 右坐标 */}
            <div style={{ gridRow: 1, gridColumn: caVisible ? 5 : 3 }}>
              <AxisRuler type="percent" refPrice={caData.refPrice} limitRate={caData.limitRate} height={298} axisType={caData.axisType} dataMin={noLimitRange?.min} dataMax={noLimitRange?.max} />
            </div>
            {/* 底部时间刻度 */}
            <div style={{ gridRow: 3, gridColumn: '1 / -1' }}>
              <TimeRuler
                morningData={caData.morning}
                timeShareData={MINUTE_1M_DATA_MAP[STOCK_LIST[selectedIdx].code] ?? []}
                closingData={caData.closing}
                showCA={caVisible}
              />
            </div>
            {/* 跨图十字线覆盖层 */}
            <canvas ref={overlayRef}
              style={{
                position: 'absolute',
                top: 0, left: 0,
                width: '100%', height: '100%',
                pointerEvents: 'none',
                zIndex: 10
              }}
            />
            {/* 集合竞价浮窗 — 始终渲染 div 保持 caTooltipRef 可用，通过 visibility 控制显隐 */}
            {floatingCa && (() => {
              const isCa = tooltipInfo?.source === 'ca'
              const posStyle = tooltipSideRef.current
                ? { left: 52, top: 26 }
                : { right: 52, top: 26 }
              return (
                <div ref={caTooltipRef} style={{
                  position: 'absolute', zIndex: 100, pointerEvents: 'none',
                  visibility: isCa ? 'visible' : 'hidden',
                  background: 'rgba(22, 33, 62, 0.95)', border: '1px solid #444',
                  borderRadius: 8, padding: '4px 6px', fontSize: 10,
                  fontFamily: '"SF Mono", Monaco, monospace', color: '#e0e0e0',
                  lineHeight: 1.9, ...posStyle
                }}>
                  {isCa && tooltipInfo && <>
                    <div style={{ color: '#aaa', fontSize: 10, marginBottom: 2, whiteSpace: 'nowrap' }}>
                      {tooltipInfo.time}
                    </div>
                    {([
                      ['收', tooltipInfo.close.toFixed(2), ''],
                      ['涨跌', `${tooltipInfo.change != null ? `${tooltipInfo.change >= 0 ? '+' : ''}${tooltipInfo.change.toFixed(2)}` : '--'}`, tooltipInfo.change != null && tooltipInfo.change >= 0 ? '#EF5350' : '#4CAF50'],
                      ['涨幅', `${tooltipInfo.changePct >= 0 ? '+' : ''}${tooltipInfo.changePct.toFixed(2)}%`, tooltipInfo.changePct >= 0 ? '#EF5350' : '#4CAF50'],
                      ['均价', tooltipInfo.avgPrice != null ? tooltipInfo.avgPrice.toFixed(2) : '--', ''],
                      ['成交量', tooltipInfo.volume >= 10000 ? `${(tooltipInfo.volume / 10000).toFixed(2)}万` : String(Math.round(tooltipInfo.volume)), ''],
                      ['成交额', tooltipInfo.turnover >= 100000000 ? `${(tooltipInfo.turnover / 100000000).toFixed(2)}亿` : tooltipInfo.turnover >= 10000 ? `${(tooltipInfo.turnover / 10000).toFixed(2)}万` : String(Math.round(tooltipInfo.turnover)), ''],
                    ] as const).map(([label, value, color]) => (
                      <div key={label}>
                        <div style={{ color: '#888', fontSize: 9, lineHeight: 1.2 }}>{label}</div>
                        <div style={{ color: color || '#e0e0e0', fontSize: 10, lineHeight: 1.4, fontWeight: 500 }}>{value}</div>
                      </div>))}
                  </>}
                </div>
              )
            })()}
          </div>
        </section>

        <section style={s.section}>
          <div style={s.sectionHeader}>
            <h2 style={s.sectionTitle}>集合竞价</h2>
          </div>
          <CallAuctionChart
            key={`${STOCK_LIST[selectedIdx].code}-ca-bottom`}
            morningData={caData.morning}
            closingData={caData.closing}
            refPrice={caData.refPrice}
            limitRate={caData.limitRate}
            axisType={caData.axisType}
            height={560}
            showYAxis={false}
          />
        </section>
      </>)}

      <section style={s.section}>
        <div style={s.sectionHeader}>
          <h2 style={s.sectionTitle}>日K线</h2>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={() => setFloatingDaily(v => !v)}
              style={floatingDaily ? s.periodBtnActive : s.periodBtn}
            >
              浮窗 <span style={s.btnSub}>{floatingDaily ? '开' : '关'}</span>
            </button>
            <div style={s.periodBar}>
              {PERIODS.map(p => (
                <button
                  key={p.label}
                  style={p.label === currentPeriod.label ? s.periodBtnActive : s.periodBtn}
                  onClick={() => switchPeriod(p)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div ref={dailyRef} style={s.dailyChart} />
      </section>

      <section style={s.section}>
        <div style={s.sectionHeader}>
          <h2 style={s.sectionTitle}>
            分时图（1分钟）
            <span style={s.axisTag}>
              {isNoLimit ? '无限坐标' : '涨停板坐标'}
            </span>
          </h2>
          <button
            onClick={() => setFloatingMinute(v => !v)}
            style={floatingMinute ? s.periodBtnActive : s.periodBtn}
          >
            浮窗 <span style={s.btnSub}>{floatingMinute ? '开' : '关'}</span>
          </button>
        </div>
        <div style={{ display: 'flex', gap: 0 }}>
          <div ref={minuteRef} style={{ ...s.minuteChart, width: '100%' }} />
        </div>
      </section>

      {/* Mini 分时图弹窗 */}
      {miniOpen && miniInfo && (
        <div style={s.miniOverlay} onClick={closeMini}>
          <div style={s.miniCard} onClick={(e) => e.stopPropagation()}>
            <div style={s.miniHeader}>
              <span style={s.miniTitle}>
                {miniInfo.stockName}（{miniInfo.stockCode}）— {miniInfo.dateStr} 分时图
              </span>
              <button style={s.miniCloseBtn} onClick={closeMini}>✕</button>
            </div>
            <div ref={miniRef} style={s.miniChart} />
          </div>
        </div>
      )}

      {/* 日K浮动浮窗 */}
      {floatingDaily && tooltipInfo?.source === 'daily' && (() => {
        const rect = dailyRef.current?.getBoundingClientRect()
        let posStyle: Record<string, number | string>
        if (rect) {
          const leftAxisRight = rect.left + 52
          const rightAxisLeft = rect.right - 52
          const chartW = rightAxisLeft - leftAxisRight
          const mouseRelToChart = tooltipInfo.mouseX - leftAxisRight
          // 默认在左侧，仅当鼠标在左侧 130px 范围时换到右侧
          const showOnRight = mouseRelToChart < 130
          posStyle = showOnRight
            ? { right: window.innerWidth - rightAxisLeft, top: rect.top + 26 }
            : { left: rect.left, top: rect.top + 26 }
        } else {
          posStyle = { left: 16, top: 80 }
        }
        return (
          <div style={{ position: 'fixed', zIndex: 10000, pointerEvents: 'none', background: 'rgba(22, 33, 62, 0.95)', border: '1px solid #444', borderRadius: 6, padding: '4px 6px', fontSize: 10, fontFamily: '"SF Mono", Monaco, monospace', color: '#e0e0e0', lineHeight: 1.7, ...posStyle }}>
            <div style={{ color: '#888', fontSize: 9, lineHeight: 1.2, whiteSpace: 'nowrap' }}>{tooltipInfo.timeY}</div>
            <div style={{ color: '#aaa', fontSize: 10, marginBottom: 2, whiteSpace: 'nowrap' }}>{tooltipInfo.time}</div>
            {([
              ['开', tooltipInfo.open.toFixed(2), ''],
              ['高', tooltipInfo.high.toFixed(2), '#EF5350'],
              ['低', tooltipInfo.low.toFixed(2), '#26A69A'],
              ['收', tooltipInfo.close.toFixed(2), ''],
              ['涨幅', `${tooltipInfo.changePct >= 0 ? '+' : ''}${tooltipInfo.changePct.toFixed(2)}%`, tooltipInfo.changePct >= 0 ? '#EF5350' : '#4CAF50'],
              ['成交量', tooltipInfo.volume >= 10000 ? `${(tooltipInfo.volume / 10000).toFixed(2)}万` : String(Math.round(tooltipInfo.volume)), ''],
              ['成交额', tooltipInfo.turnover >= 100000000 ? `${(tooltipInfo.turnover / 100000000).toFixed(2)}亿` : tooltipInfo.turnover >= 10000 ? `${(tooltipInfo.turnover / 10000).toFixed(2)}万` : String(Math.round(tooltipInfo.turnover)), ''],
              ['换手率', tooltipInfo.turnoverRate != null ? `${tooltipInfo.turnoverRate.toFixed(2)}%` : '--', ''],
            ] as const).map(([label, value, color]) => (
              <div key={label}>
                <div style={{ color: '#888', fontSize: 9, lineHeight: 1.2 }}>{label}</div>
                <div style={{ color: color || '#e0e0e0', fontSize: 10, lineHeight: 1.4, fontWeight: 500 }}>{value}</div>
              </div>
            ))}
          </div>
        )
      })()}

      {/* 分时图浮动浮窗 */}
      {floatingMinute && tooltipInfo?.source === 'minute' && (() => {
        const rect = minuteRef.current?.getBoundingClientRect()
        let posStyle: Record<string, number | string>
        if (rect) {
          // 通过 chart 获取真实 Y 轴宽度（避免硬编码 52px 与高价股轴宽不一致）
          const mainArea = minuteChartRef.current?.getSize('candle_pane', 'main')
          const axisW = mainArea ? mainArea.left : 52
          const leftDataEdge = rect.left + axisW
          const rightAxisLeft = rect.right - axisW
          const chartW = rightAxisLeft - leftDataEdge
          const mouseRelToChart = tooltipInfo.mouseX - leftDataEdge
          // 默认在左侧，仅当鼠标在左侧 130px 范围时换到右侧
          const showOnRight = mouseRelToChart < 130
          posStyle = showOnRight
            ? { right: window.innerWidth - rightAxisLeft, top: rect.top + 26 }
            // 分时图靠左时对齐到价格轴右侧，避免重叠
            : { left: leftDataEdge, top: rect.top + 26 }
        } else {
          posStyle = { left: 16, top: 80 }
        }
        return (
          <div style={{ position: 'fixed', zIndex: 10000, pointerEvents: 'none', background: 'rgba(22, 33, 62, 0.95)', border: '1px solid #444', borderRadius: 6, padding: '4px 6px', fontSize: 10, fontFamily: '"SF Mono", Monaco, monospace', color: '#e0e0e0', lineHeight: 1.7, ...posStyle }}>
            <div style={{ color: '#aaa', fontSize: 10, marginBottom: 2, whiteSpace: 'nowrap' }}>{tooltipInfo.time}</div>
            {([
              ['收', tooltipInfo.close.toFixed(2), ''],
              ['涨跌', `${tooltipInfo.change != null ? `${tooltipInfo.change >= 0 ? '+' : ''}${tooltipInfo.change.toFixed(2)}` : '--'}`, tooltipInfo.change != null && tooltipInfo.change >= 0 ? '#EF5350' : '#4CAF50'],
              ['涨幅', `${tooltipInfo.changePct >= 0 ? '+' : ''}${tooltipInfo.changePct.toFixed(2)}%`, tooltipInfo.changePct >= 0 ? '#EF5350' : '#4CAF50'],
              ['均价', tooltipInfo.avgPrice != null ? tooltipInfo.avgPrice.toFixed(2) : '--', ''],
              ['成交量', tooltipInfo.volume >= 10000 ? `${(tooltipInfo.volume / 10000).toFixed(2)}万` : String(Math.round(tooltipInfo.volume)), ''],
              ['成交额', tooltipInfo.turnover >= 100000000 ? `${(tooltipInfo.turnover / 100000000).toFixed(2)}亿` : tooltipInfo.turnover >= 10000 ? `${(tooltipInfo.turnover / 10000).toFixed(2)}万` : String(Math.round(tooltipInfo.turnover)), ''],
            ] as const).map(([label, value, color]) => (
              <div key={label}>
                <div style={{ color: '#888', fontSize: 9, lineHeight: 1.2 }}>{label}</div>
                <div style={{ color: color || '#e0e0e0', fontSize: 10, lineHeight: 1.4, fontWeight: 500 }}>{value}</div>
              </div>
            ))}
          </div>
        )
      })()}

      {/* 信号 hover 浮窗 */}
      {signalTip.show && (
        <div style={{
          ...s.signalTooltip,
          left: signalTip.x + 12,
          top: signalTip.y - 10,
          borderColor: signalTip.bgColor
        }}>
          <div style={{ ...s.signalTooltipLabel, background: signalTip.bgColor }}>
            {signalTip.text === 'B' ? '买入' : signalTip.text === 'S' ? '卖出' : 'T点'}
          </div>
          <div style={s.signalTooltipPrice}>价格: {signalTip.price.toFixed(2)}</div>
        </div>
      )}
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
  sectionHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 20px 8px' } as React.CSSProperties,
  sectionTitle: { fontSize: 14, fontWeight: 600, color: '#aaa', padding: '0 0 8px 0', margin: 0, display: 'flex', alignItems: 'center', gap: 10 } as React.CSSProperties,
  periodBar: { display: 'flex', gap: 4 },
  periodBtn: { padding: '4px 12px', borderRadius: 4, border: '1px solid #334', background: 'transparent', color: '#888', fontSize: 12, cursor: 'pointer', fontWeight: 500 },
  periodBtnActive: { padding: '4px 12px', borderRadius: 4, border: '1px solid #4A90D9', background: 'rgba(74,144,217,0.2)', color: '#4A90D9', fontSize: 12, cursor: 'pointer', fontWeight: 600 },
  axisTag: { fontSize: 10, color: '#4A90D9', padding: '2px 6px', borderRadius: 4, background: 'rgba(74,144,217,0.15)', fontWeight: 500 },
  dailyChart: { width: '100%', height: 900 },
  minuteChart: { width: '100%', height: 560 },
  // Mini 分时图弹窗
  miniOverlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 } as React.CSSProperties,
  miniCard: { background: '#1a1a2e', borderRadius: 10, padding: 16, width: 720, maxWidth: '95vw', boxShadow: '0 8px 40px rgba(0,0,0,0.5)' } as React.CSSProperties,
  miniHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 } as React.CSSProperties,
  miniTitle: { fontSize: 15, fontWeight: 600, color: '#e0e0e0' } as React.CSSProperties,
  miniCloseBtn: { background: 'none', border: 'none', color: '#aaa', fontSize: 18, cursor: 'pointer', padding: '4px 8px', borderRadius: 4 } as React.CSSProperties,
  miniChart: { width: '100%', height: 350 },
  // 信号 hover 浮窗
  signalTooltip: { position: 'fixed', zIndex: 10000, background: '#1a1a2e', border: '1px solid', borderRadius: 6, padding: '6px 10px', fontSize: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.4)', pointerEvents: 'none', whiteSpace: 'nowrap' } as React.CSSProperties,
  signalTooltipLabel: { color: '#fff', fontWeight: 700, fontSize: 12, padding: '2px 6px', borderRadius: 3, display: 'inline-block', marginBottom: 4 } as React.CSSProperties,
  signalTooltipPrice: { color: '#ccc', fontSize: 11 }
}
