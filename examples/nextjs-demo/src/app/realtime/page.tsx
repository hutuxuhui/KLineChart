'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { init, dispose, registerYAxis, registerOverlay } from 'klinecharts'
import type { KLineData, Chart, YAxisTemplate, OverlayTemplate } from 'klinecharts'
import { io, Socket } from 'socket.io-client'
import { decodeBarMessage, decodeTradeSignal } from './bar-decoder'
import type { DecodedTradeSignal } from './bar-decoder'
import { decodeSummaryList } from './summary-decoder'
import type { StockSummaryItem } from './summary-decoder'
import { StockTable } from './stock-table'
import { TimeDisplay } from './time-display'

const WS_URL = 'http://localhost:3001'
const API_BASE = 'http://localhost:3001/api/data'

// ===== 涨停板 Y 轴 =====
let currentRefPrice = 15.25

function createLimitUpTemplate (limitRate: number, axisName: string, tickPct: number): YAxisTemplate {
  return {
    name: axisName,
    gap: { top: 0.18, bottom: 0.01 },
    createRange: () => {
      const ref = currentRefPrice
      const limitUp = +(ref * (1 + limitRate)).toFixed(2)
      const limitDown = +(ref * (1 - limitRate)).toFixed(2)
      const range = limitUp - limitDown
      return { from: limitDown, to: limitUp, range, realFrom: limitDown, realTo: limitUp, realRange: range, displayFrom: limitDown, displayTo: limitUp, displayRange: range }
    },
    displayValueToText: (value: number) => {
      const pct = ((value - currentRefPrice) / currentRefPrice * 100)
      const sign = pct >= 0 ? '+' : ''
      return `${sign}${pct.toFixed(2)}%`
    },
    leftDisplayValueToText: (value: number) => value.toFixed(2),
    createTicks: ({ range, bounding }) => {
      const ref = currentRefPrice
      const { realFrom, realRange } = range
      const height = bounding.height
      const labelMargin = Math.round(height * 0.02)
      const ticks: { coord: number, value: number, text: string, leftText?: string }[] = []
      let pct = -limitRate
      while (pct <= limitRate + 0.0001) {
        const price = +(ref * (1 + pct)).toFixed(2)
        const rate = (price - realFrom) / realRange
        const rawCoord = Math.round((1 - rate) * height)
        const coord = Math.max(labelMargin, Math.min(height - labelMargin, rawCoord))
        const sign = pct >= 0 ? '+' : ''
        ticks.push({ coord, value: price, text: `${sign}${(pct * 100).toFixed(2)}%`, leftText: price.toFixed(2) })
        pct = +(pct + tickPct).toFixed(10)
      }
      return ticks
    }
  }
}

registerYAxis(createLimitUpTemplate(0.05, 'limitUp05', 0.01))
registerYAxis(createLimitUpTemplate(0.10, 'limitUp10', 0.02))
registerYAxis(createLimitUpTemplate(0.20, 'limitUp20', 0.04))

// ===== B/S/T 买卖点标记（与首页保持一致的样式） =====
const SIGNAL_COLORS: Record<string, string> = { 'B': '#FF6D00', 'S': '#2979FF' }
const FIGURE_ALLOW_HOVER_ONLY = ['onClick', 'onDoubleClick', 'onRightClick', 'onPressedMoveStart', 'onPressedMoving', 'onPressedMoveEnd', 'onSelected', 'onDeselected']

interface SignalExtend { text: string; bgColor: string; chartType: string }

const buySellMarker: OverlayTemplate<SignalExtend> = {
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
    const chartType = overlay.extendData?.chartType ?? 'minute'
    // 方向：S在上方，B/T在下方
    const dir = text === 'S' ? -1 : 1
    const isMinute = chartType === 'minute'
    const figures: Array<Record<string, unknown>> = []

    if (isMinute) {
      // 分时图：圆点圆心在分时线上，图标距圆点5px
      // 价格高于0轴→图标在下方，低于0轴→图标在上方
      const dotR = 3
      const dotY = cy
      const iconHalfH = 9
      const aboveZero = yAxis ? (cy < yAxis.convertToPixel(yAxis.getZeroValue() ?? 0)) : true
      const minuteDir = aboveZero ? 1 : -1
      const iconY = dotY + minuteDir * (dotR + iconHalfH + 5)
      figures.push({ type: 'circle', attrs: { x: cx, y: dotY, r: dotR, isStroke: false }, styles: { color: bgColor }, ignoreEvent: true })
      figures.push({
        type: 'text', attrs: { x: cx, y: iconY, text, align: 'center', baseline: 'middle' },
        styles: { color: '#FFFFFF', backgroundColor: bgColor, size: 11, weight: 'bold', paddingLeft: 5, paddingRight: 5, paddingTop: 3, paddingBottom: 3 },
        ignoreEvent: FIGURE_ALLOW_HOVER_ONLY
      })
    } else {
      // 日K：圆点距K线极端2px，图标边缘距圆点中心5px
      const dotR = 3
      const dotY = py + dir * 2
      const iconHalfH = 9
      const iconY = dotY + dir * (iconHalfH + 10)
      // 小圆点在 K 线影线位置
      figures.push({ type: 'circle', attrs: { x: px, y: dotY, r: dotR, isStroke: false }, styles: { color: bgColor }, ignoreEvent: true })
      // 图标
      figures.push({
        type: 'text', attrs: { x: cx, y: iconY, text, align: 'center', baseline: 'middle' },
        styles: { color: '#FFFFFF', backgroundColor: bgColor, size: 11, weight: 'bold', paddingLeft: 5, paddingRight: 5, paddingTop: 3, paddingBottom: 3 },
        ignoreEvent: FIGURE_ALLOW_HOVER_ONLY
      })
    }
    return figures as any
  }
}
registerOverlay(buySellMarker)

// ===== 模块级状态 =====
const subscribeCallbacks = new Map<string, (data: KLineData) => void>()

interface StockMeta {
  symbol: string
  name: string
  prevClose: number
  limitRate: number
  axisType: string
  circulationCap: number
}

function makeKey (symbol: string, periodType: string, span: number) {
  return `${symbol}_${periodType}_${span}`
}

// 交易信号 hover 浮窗跟踪
let gMouseX = 0
let gMouseY = 0

function axisTypeFromLimitRate (rate: number): string {
  if (rate >= 0.20) return 'limitUp20'
  if (rate >= 0.10) return 'limitUp10'
  return 'limitUp05'
}

export default function RealtimePage () {
  const dailyRef = useRef<HTMLDivElement>(null)
  const minuteRef = useRef<HTMLDivElement>(null)
  const dailyChartRef = useRef<Chart | null>(null)
  const minuteChartRef = useRef<Chart | null>(null)
  const socketRef = useRef<Socket | null>(null)
  const currentMinuteRef = useRef<number>(0)
  const isRunningRef = useRef<boolean>(false)
  const selectedSymbolRef = useRef<string>('600379')
  /** 当前选中股票的 overlay ID 列表（分时图），切换时清除 */
  const signalOverlayIdsRef = useRef<string[]>([])
  /** 当前日K overlay ID（每次更新时替换） */
  const dailyOverlayIdRef = useRef<string | null>(null)
  /** 已处理信号时间戳集合（避免重复，仅用于分时图） */
  const signalProcessedRef = useRef<Set<number>>(new Set())
  const stockMetaMapRef = useRef<Map<string, StockMeta>>(new Map())

  const [isRunning, setIsRunning] = useState(false)
  const [statusText, setStatusText] = useState('未连接')
  const [currentMinute, setCurrentMinute] = useState(0)
  const [summaryItems, setSummaryItems] = useState<StockSummaryItem[]>([])
  const [selectedSymbol, setSelectedSymbol] = useState('')
  const [selectedName, setSelectedName] = useState('')
  // 交易信号 hover 浮窗
  const [signalTip, setSignalTip] = useState<{ show: boolean; text: string; bgColor: string; price: number; x: number; y: number }>({
    show: false, text: '', bgColor: '', price: 0, x: 0, y: 0
  })
  const [sortDescriptor, setSortDescriptor] = useState<{ column: string, direction: 'ascending' | 'descending' }>({
    column: 'changePct',
    direction: 'descending'
  })

  /** 将 summary 中的股票元数据存入 ref map */
  const ingestMetaMap = useCallback((items: StockSummaryItem[]) => {
    const metaMap = stockMetaMapRef.current
    for (const item of items) {
      if (!metaMap.has(item.symbol)) {
        metaMap.set(item.symbol, {
          symbol: item.symbol,
          name: item.name,
          prevClose: item.prevClose,
          limitRate: item.limitRate,
          axisType: axisTypeFromLimitRate(item.limitRate),
          circulationCap: item.circulationCap
        })
      }
    }
  }, [])

  // ===== 切换股票 =====
  const switchToStock = useCallback((symbol: string) => {
    const meta = stockMetaMapRef.current.get(symbol)
    if (!meta) return

    currentRefPrice = meta.prevClose
    selectedSymbolRef.current = symbol
    setSelectedSymbol(symbol)
    setSelectedName(meta.name)

    // 清除旧股票的买卖信号 overlay
    const oldIds = signalOverlayIdsRef.current
    if (minuteChartRef.current) {
      for (const id of oldIds) {
        minuteChartRef.current.removeOverlay({ id })
      }
    }
    if (dailyChartRef.current) {
      const prevDailyId = dailyOverlayIdRef.current
      if (prevDailyId) {
        dailyChartRef.current.removeOverlay({ id: prevDailyId })
      }
    }
    signalOverlayIdsRef.current = []
    dailyOverlayIdRef.current = null
    signalProcessedRef.current = new Set()

    // 分钟图
    if (minuteChartRef.current) {
      const mc = minuteChartRef.current
      mc.setSymbol({ ticker: symbol, name: meta.name })
      mc.setPaneOptions({ id: 'candle_pane', axis: { name: meta.axisType, zeroValue: meta.prevClose } })
      // 更新 tooltip 标题显示股票名称
      mc.setStyles({
        candle: { tooltip: { title: { template: `{ticker} · ${meta.name} · {period}` } } }
      })
      const cw = minuteRef.current?.clientWidth ?? 800
      mc.setBarSpace(Math.max(1, (cw - 130) / 241))
      mc.resetData()
    }

    // 日K图
    if (dailyChartRef.current) {
      dailyChartRef.current.setSymbol({ ticker: symbol, name: meta.name })
      dailyChartRef.current.setStyles({
        candle: { tooltip: { title: { template: `{ticker} · ${meta.name} · {period}` } } }
      })
      dailyChartRef.current.resetData()
    }

    // 订阅 WS 房间（不重置服务端状态）
    const socket = socketRef.current
    if (socket?.connected) {
      socket.emit('subscribe_symbol', { symbol, periodType: 'minute', periodSpan: 1, reset: false })
      socket.emit('subscribe_symbol', { symbol, periodType: 'day', periodSpan: 1, reset: false })
    }
  }, [])

  // ===== 停止 =====
  const stopSocket = useCallback(() => {
    socketRef.current?.disconnect()
    socketRef.current = null
    isRunningRef.current = false
    setIsRunning(false)
    setStatusText('已停止')
    setCurrentMinute(0)
    currentMinuteRef.current = 0

    // 清除买卖信号 overlay
    const minuteIds = signalOverlayIdsRef.current
    if (minuteChartRef.current) {
      for (const id of minuteIds) {
        minuteChartRef.current.removeOverlay({ id })
      }
    }
    const dailyId = dailyOverlayIdRef.current
    if (dailyChartRef.current && dailyId) {
      dailyChartRef.current.removeOverlay({ id: dailyId })
    }
    signalOverlayIdsRef.current = []
    dailyOverlayIdRef.current = null
    signalProcessedRef.current = new Set()

    // 清空分时图
    minuteChartRef.current?.resetData()

    // 日K图：重新加载纯历史数据（不含测试日）
    if (dailyChartRef.current) {
      dailyChartRef.current.resetData()
    }
  }, [])

  // ===== 启动 WS =====
  const startSocket = useCallback(() => {
    if (socketRef.current) return
    setStatusText('连接中...')

    const socket = io(WS_URL, { transports: ['websocket', 'polling'] })
    socketRef.current = socket

    socket.on('connect', () => {
      setStatusText('已连接 — 接收实时数据中')
      isRunningRef.current = true
      setIsRunning(true)

      // 订阅当前选中股票
      const sym = selectedSymbolRef.current
      if (sym) {
        socket.emit('subscribe_symbol', { symbol: sym, periodType: 'minute', periodSpan: 1, startMinute: 0, reset: true })
        socket.emit('subscribe_symbol', { symbol: sym, periodType: 'day', periodSpan: 1, reset: false })
      }

      // 关键修复: 触发图表重新加载数据（停止→重启场景）
      if (minuteChartRef.current) {
        minuteChartRef.current.resetData()
      }
      if (dailyChartRef.current) {
        dailyChartRef.current.resetData()
      }
    })

    socket.on('bar_data', (buffer: ArrayBuffer) => {
      const msg = decodeBarMessage(buffer)
      const key = makeKey(msg.symbol, msg.periodType, msg.periodSpan)
      const cb = subscribeCallbacks.get(key)
      if (cb) cb(msg.data)

      // 分时图动态偏移
      if (msg.periodType === 'minute' && msg.symbol === selectedSymbolRef.current && minuteChartRef.current) {
        const chart = minuteChartRef.current
        const currentCount = chart.getDataList().length
        const expectedTotal = 241
        const containerWidth = minuteRef.current?.clientWidth ?? 800
        const barSpace = Math.max(1, (containerWidth - 130) / expectedTotal)
        chart.setOffsetRightDistance((expectedTotal - currentCount) * barSpace)
      }
    })

    socket.on('trade_signal', (buffer: ArrayBuffer) => {
      const signal = decodeTradeSignal(buffer)
      console.log('[trade_signal] 收到信号:', signal.symbol, signal.periodType, signal.type, 'ts:', signal.timestamp, '选中:', selectedSymbolRef.current)
      if (signal.symbol !== selectedSymbolRef.current) return

      const isDaily = signal.periodType === 'day'

      if (isDaily) {
        // 日K信号：替换旧 overlay（B/S/T 会随实时数据变化）
        const chart = dailyChartRef.current
        if (!chart) return
        const prevId = dailyOverlayIdRef.current
        if (prevId) {
          chart.removeOverlay({ id: prevId })
        }
        const overlayId = `sig_daily_${selectedSymbolRef.current}`
        dailyOverlayIdRef.current = overlayId
        const chartType = 'daily'

        let text: string; let bgColor: string
        if (signal.type === 'B') { text = 'B'; bgColor = '#FF6D00' }
        else if (signal.type === 'S') { text = 'S'; bgColor = '#2979FF' }
        else { text = 'T'; bgColor = '#AA00FF' }

        chart.createOverlay({
          id: overlayId,
          name: 'buySellMarker',
          paneId: 'candle_pane',
          points: [
            { timestamp: signal.timestamp, value: signal.price },
            { timestamp: signal.timestamp, value: signal.price }
          ],
          extendData: { text, bgColor, chartType },
          lock: true,
          onMouseEnter: () => {
            setSignalTip({ show: true, text, bgColor, price: signal.price, x: gMouseX, y: gMouseY })
          },
          onMouseLeave: () => {
            setSignalTip(prev => ({ ...prev, show: false }))
          }
        })
      } else {
        // 分时信号：去重后创建 overlay
        if (signalProcessedRef.current.has(signal.timestamp)) return
        signalProcessedRef.current.add(signal.timestamp)

        const chart = minuteChartRef.current
        if (!chart) return

        const rawType = signal.type
        let text: string; let bgColor: string
        if (rawType === 'buy' || rawType === 'B') {
          text = 'B'; bgColor = '#FF6D00'
        } else if (rawType === 'sell' || rawType === 'S') {
          text = 'S'; bgColor = '#2979FF'
        } else {
          text = 'T'; bgColor = '#AA00FF'
        }

        const chartType = 'minute'
        const overlayId = `sig_${signal.timestamp}_${signal.periodType}`

        chart.createOverlay({
          id: overlayId,
          name: 'buySellMarker',
          paneId: 'candle_pane',
          points: [
            { timestamp: signal.timestamp, value: signal.price },
            { timestamp: signal.timestamp, value: signal.price }
          ],
          extendData: { text, bgColor, chartType },
          lock: true,
          onMouseEnter: () => {
            setSignalTip({ show: true, text, bgColor, price: signal.price, x: gMouseX, y: gMouseY })
          },
          onMouseLeave: () => {
            setSignalTip(prev => ({ ...prev, show: false }))
          }
        })
        signalOverlayIdsRef.current.push(overlayId)
      }
    })

    socket.on('stock_summary', (buffer: ArrayBuffer) => {
      const summary = decodeSummaryList(buffer)
      currentMinuteRef.current = summary.currentMinute
      setCurrentMinute(summary.currentMinute)
      ingestMetaMap(summary.items)
      setSummaryItems(summary.items)

      // 股票元数据加载后，更新当前选中股票的图表标题（显示名称）
      const sym = selectedSymbolRef.current
      const meta = stockMetaMapRef.current.get(sym)
      if (meta) {
        if (minuteChartRef.current) {
          minuteChartRef.current.setSymbol({ ticker: sym, name: meta.name })
          minuteChartRef.current.setStyles({
            candle: { tooltip: { title: { template: `{ticker} · ${meta.name} · {period}` } } }
          })
        }
        if (dailyChartRef.current) {
          dailyChartRef.current.setSymbol({ ticker: sym, name: meta.name })
          dailyChartRef.current.setStyles({
            candle: { tooltip: { title: { template: `{ticker} · ${meta.name} · {period}` } } }
          })
        }
      }
    })

    socket.on('disconnect', () => {
      setStatusText('已断开')
      isRunningRef.current = false
      setIsRunning(false)
    })

    socket.on('connect_error', () => {
      setStatusText('连接失败 — 请确认 WS 服务已启动')
      isRunningRef.current = false
      setIsRunning(false)
    })
  }, [ingestMetaMap])

  // ===== 初始化日K图 =====
  useEffect(() => {
    if (!dailyRef.current || dailyChartRef.current) return
    const chart = init(dailyRef.current, { styles: 'dark', locale: 'zh-CN', timezone: 'Asia/Shanghai' })
    if (!chart) return
    dailyChartRef.current = chart

    chart.setPaneOptions({ id: 'candle_pane', axis: { gap: { top: 0.35, bottom: 0.12 } } })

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

    chart.setFormatter({
      formatBigNumber: (value: string | number) => {
        const v = typeof value === 'string' ? parseFloat(value) : value
        if (isNaN(v)) return `${value}`
        if (v >= 100000000) return `${(v / 100000000).toFixed(2)}亿`
        if (v >= 10000) return `${(v / 10000).toFixed(2)}万`
        return `${Math.round(v)}`
      }
    })

    chart.setSymbol({ ticker: '600379' })
    chart.setPeriod({ type: 'day', span: 1 })
    chart.setOffsetRightDistance(0)

    chart.setDataLoader({
      getBars ({ symbol, callback }) {
        const sym = symbol.ticker
        // 始终加载日K历史（不含 4.30 测试日）
        fetch(`${API_BASE}/${sym}/daily`)
          .then(res => res.json())
          .then(data => {
            const bars = data as KLineData[]
            // 如果正在运行，追加当日初始 bar
            if (isRunningRef.current) {
              return fetch(`${API_BASE}/${sym}/init?startMinute=${currentMinuteRef.current}`)
                .then(r => r.json())
                .then(init => {
                  if ((init as any)?.dailyBar) {
                    bars.push((init as any).dailyBar as KLineData)
                  }
                  callback(bars, false)
                })
                .catch(() => callback(bars, false))
            }
            callback(bars, false)
          })
          .catch(() => callback([], false))
      },
      subscribeBar ({ symbol, period, callback }) {
        const key = makeKey(symbol.ticker, period.type, period.span)
        subscribeCallbacks.set(key, callback)
      },
      unsubscribeBar ({ symbol, period }) {
        const key = makeKey(symbol.ticker, period.type, period.span)
        subscribeCallbacks.delete(key)
      }
    })

    chart.createIndicator({ name: 'MA', calcParams: [5, 10, 30, 60] }, false, { id: 'candle_pane' })
    chart.createIndicator({ name: 'VOL', calcParams: [5, 10, 20] }, false, { height: 90 })
    chart.createIndicator({ name: 'AMOUNT', calcParams: [5, 10, 20] }, false, { height: 90 })

    const onMouseMove = (e: MouseEvent) => { gMouseX = e.clientX; gMouseY = e.clientY }
    document.addEventListener('mousemove', onMouseMove)

    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      if (dailyChartRef.current) { dispose(dailyChartRef.current); dailyChartRef.current = null }
    }
  }, [])

  // ===== 初始化分时图 =====
  useEffect(() => {
    if (!minuteRef.current || minuteChartRef.current) return
    const chart = init(minuteRef.current, { styles: 'dark', locale: 'zh-CN', timezone: 'Asia/Shanghai' })
    if (!chart) return
    minuteChartRef.current = chart

    chart.setStyles({
      yAxis: { tickText: { marginStart: 5, marginEnd: 5 } },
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
      indicator: {
        lastValueMark: { show: false },
        bars: [{
          upColor: '#EF5350',
          downColor: '#26A69A',
          noChangeColor: '#888888'
        }]
      }
    })

    chart.setScrollEnabled(false)
    chart.setZoomEnabled(false)
    chart.setOffsetRightDistance(0)

    chart.setDataLoader({
      getBars ({ symbol, callback }) {
        const sym = symbol.ticker
        if (!isRunningRef.current) {
          // 未启动：空数据
          callback([], false)
          return
        }
        // 已启动：从 HTTP 加载历史分钟线
        const startMin = currentMinuteRef.current
        fetch(`${API_BASE}/${sym}/init?startMinute=${startMin}`)
          .then(res => res.json())
          .then(data => {
            const bars = (data as any)?.minuteBars ?? []
            callback(bars as KLineData[], false)
          })
          .catch(() => callback([], false))
      },
      subscribeBar ({ symbol, period, callback }) {
        const key = makeKey(symbol.ticker, period.type, period.span)
        subscribeCallbacks.set(key, callback)
      },
      unsubscribeBar ({ symbol, period }) {
        const key = makeKey(symbol.ticker, period.type, period.span)
        subscribeCallbacks.delete(key)
      }
    })

    chart.setFormatter({
      formatBigNumber: (value: string | number) => {
        const v = typeof value === 'string' ? parseFloat(value) : value
        if (isNaN(v)) return `${value}`
        if (v >= 100000000) return `${(v / 100000000).toFixed(2)}亿`
        if (v >= 10000) return `${(v / 10000).toFixed(2)}万`
        return `${Math.round(v)}`
      }
    })

    currentRefPrice = 15.25
    chart.setSymbol({ ticker: '600379' })
    chart.setPeriod({ type: 'minute', span: 1 })
    chart.setPaneOptions({ id: 'candle_pane', axis: { name: 'limitUp10', zeroValue: 15.25 } })

    const containerWidth = minuteRef.current?.clientWidth ?? 800
    chart.setBarSpace(Math.max(1, (containerWidth - 130) / 241))

    chart.createIndicator({ name: 'VOL', calcParams: [5, 10, 20] }, false, { height: 80 })
    chart.createIndicator({ name: 'AMOUNT', calcParams: [5, 10, 20] }, false, { height: 80 })

    return () => {
      if (minuteChartRef.current) { dispose(minuteChartRef.current); minuteChartRef.current = null }
    }
  }, [])

  // 页面卸载清理
  useEffect(() => {
    return () => {
      socketRef.current?.disconnect()
      subscribeCallbacks.clear()
    }
  }, [])

  // ===== 渲染 =====
  return (
    <div style={s.page}>
      {/* 顶部信息栏 */}
      <div style={s.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <h1 style={s.title}>实时数据测试</h1>
          <TimeDisplay currentMinute={currentMinute} isRunning={isRunning} />
          {selectedSymbol && (
            <span style={s.subtitle}>
              {selectedName}（{selectedSymbol}）
            </span>
          )}
        </div>
        <div style={s.controls}>
          <span style={{
            ...s.statusBadge,
            background: isRunning ? 'rgba(38,166,154,0.2)' : 'rgba(136,136,136,0.2)',
            color: isRunning ? '#26A69A' : '#888'
          }}>
            {statusText}
          </span>
          {isRunning ? (
            <button style={s.stopBtn} onClick={stopSocket}>
              停止
            </button>
          ) : (
            <button style={s.startBtn} onClick={() => {
              selectedSymbolRef.current = '600379'
              setSelectedSymbol('600379')
              setSelectedName('宝光股份')
              currentRefPrice = 15.25
              if (minuteChartRef.current) {
                minuteChartRef.current.setPaneOptions({ id: 'candle_pane', axis: { name: 'limitUp10', zeroValue: 15.25 } })
              }
              startSocket()
            }}>
              开盘
            </button>
          )}
        </div>
      </div>

      {!isRunning && (
        <div style={s.tip}>
          盘前状态 — 股票列表已就绪。点击"开盘"按钮开始 4.30 实时数据推送。
        </div>
      )}

      {/* 股票列表 — 始终显示（盘前或盘中） */}
      <section style={s.tableSection}>
        <h2 style={s.chartTitle}>
          股票实时列表（{summaryItems.length || '—'} 只）
        </h2>
        <StockTable
          items={summaryItems}
          sortDescriptor={sortDescriptor}
          onSortChange={(sd) => setSortDescriptor(sd)}
          onSelectStock={switchToStock}
          selectedSymbol={selectedSymbol}
        />
      </section>

      {/* 分时图 */}
      <section style={s.chartSection}>
        <h2 style={s.chartTitle}>分时图</h2>
        <div ref={minuteRef} style={s.chartBoxMinute} />
      </section>

      {/* 日K线图 */}
      <section style={s.chartSection}>
        <h2 style={s.chartTitle}>日K线（实时更新最后一根 bar）</h2>
        <div ref={dailyRef} style={s.chartBox} />
      </section>

      {/* 信号 hover 浮窗 */}
      {signalTip.show && (
        <div style={{
          position: 'fixed', zIndex: 10000, background: '#1a1a2e',
          border: `1px solid ${signalTip.bgColor}`, borderRadius: 6,
          padding: '6px 10px', fontSize: 12,
          boxShadow: '0 2px 12px rgba(0,0,0,0.4)',
          pointerEvents: 'none', whiteSpace: 'nowrap',
          left: signalTip.x + 12, top: signalTip.y - 10
        }}>
          <div style={{
            color: '#fff', fontWeight: 700, fontSize: 12,
            padding: '2px 6px', borderRadius: 3,
            display: 'inline-block', marginBottom: 4,
            background: signalTip.bgColor
          }}>
            {signalTip.text === 'B' ? '买入' : signalTip.text === 'S' ? '卖出' : 'T点'}
          </div>
          <div style={{ color: '#ccc', fontSize: 11 }}>价格: {signalTip.price.toFixed(2)}</div>
        </div>
      )}
    </div>
  )
}

// ===== 样式 =====
const s: Record<string, React.CSSProperties> = {
  page: {
    maxWidth: 1200,
    margin: '0 auto',
    padding: 20,
    background: '#1a1a2e',
    minHeight: '100vh',
    color: '#e0e0e0',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '16px 20px',
    background: '#16213e',
    borderRadius: 8,
    marginBottom: 16,
    flexWrap: 'wrap',
    gap: 12
  },
  title: { fontSize: 20, fontWeight: 700, color: '#fff', margin: 0 },
  subtitle: { fontSize: 13, color: '#888' },
  controls: { display: 'flex', alignItems: 'center', gap: 12 },
  statusBadge: {
    fontSize: 12, padding: '4px 10px', borderRadius: 12, fontWeight: 600
  },
  startBtn: {
    padding: '8px 20px', borderRadius: 6, border: 'none', cursor: 'pointer',
    fontSize: 14, fontWeight: 600, background: '#26A69A', color: '#fff'
  },
  stopBtn: {
    padding: '8px 20px', borderRadius: 6, border: 'none', cursor: 'pointer',
    fontSize: 14, fontWeight: 600, background: '#EF5350', color: '#fff'
  },
  tip: {
    padding: '10px 16px', background: 'rgba(74,144,217,0.1)',
    border: '1px solid rgba(74,144,217,0.3)', borderRadius: 6,
    fontSize: 13, color: '#4A90D9', marginBottom: 16
  },
  tableSection: {
    marginBottom: 20, background: '#16213e', borderRadius: 8, overflow: 'hidden'
  },
  chartSection: {
    marginBottom: 20, background: '#16213e', borderRadius: 8, overflow: 'hidden'
  },
  chartTitle: {
    fontSize: 14, fontWeight: 600, color: '#aaa', padding: '10px 20px 8px', margin: 0
  },
  chartBox: { width: '100%', height: 700 },
  chartBoxMinute: { width: '100%', height: 480 }
}
