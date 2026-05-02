'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { init, dispose, registerYAxis } from 'klinecharts'
import type { KLineData, Chart, YAxisTemplate } from 'klinecharts'
import { io, Socket } from 'socket.io-client'

// ===== 测试股票列表 =====
const TEST_STOCKS = [
  { name: '博迁新材', code: '605376', market: '主板',  axisType: 'limitUp10', refPrice: 119.62 },
  { name: '寒武纪',   code: '688256', market: '科创板', axisType: 'limitUp20', refPrice: 1416.63 },
  { name: '海昌新材', code: '300885', market: '创业板', axisType: 'limitUp20', refPrice: 23.87 },
]

const WS_URL = 'http://localhost:3001'
const API_BASE = 'http://localhost:3001/api/data'

// ===== 涨停板 Y 轴（与首页完全一致） =====
let currentRefPrice = TEST_STOCKS[0].refPrice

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

registerYAxis(createLimitUpTemplate(0.10, 'limitUp10', 0.02))
registerYAxis(createLimitUpTemplate(0.20, 'limitUp20', 0.04))

// ===== 订阅回调 Map（模块级，跨渲染保持） =====
const subscribeCallbacks = new Map<string, (data: KLineData) => void>()
function makeKey (symbol: string, periodType: string, span: number) {
  return `${symbol}_${periodType}_${span}`
}

/** 从 NestJS HTTP 接口获取初始数据 */
async function fetchInitialData (symbol: string, startMinute: number) {
  const res = await fetch(`${API_BASE}/${symbol}/init?startMinute=${startMinute}`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json() as Promise<{ minuteBars: KLineData[], dailyBar: KLineData }>
}

export default function RealtimePage () {
  const dailyRef = useRef<HTMLDivElement>(null)
  const minuteRef = useRef<HTMLDivElement>(null)
  const dailyChartRef = useRef<Chart | null>(null)
  const minuteChartRef = useRef<Chart | null>(null)
  const socketRef = useRef<Socket | null>(null)
  /** 待生效的盘中起始分钟数（connect 回调中消费） */
  const pendingStartMinuteRef = useRef<number>(0)

  const [isRunning, setIsRunning] = useState(false)
  const [statusText, setStatusText] = useState('未连接')
  const [currentStock] = useState(TEST_STOCKS[0])

  // ===== 停止：断开 WS + 图表恢复初始状态 =====
  const stopSocket = useCallback(() => {
    socketRef.current?.disconnect()
    socketRef.current = null
    setIsRunning(false)
    setStatusText('已停止')

    // 分时图：清空回到空状态
    minuteChartRef.current?.resetData()

    // 日K图：resetData 触发 getBars 重新加载历史数据（不含 4.30 测试日）
    dailyChartRef.current?.resetData()
  }, [])

  // ===== 连接 WS（仅负责建连和增量订阅，初始数据由 handleStart 预先加载） =====
  const startSocket = useCallback(() => {
    if (socketRef.current) return
    setStatusText('连接中...')

    const socket = io(WS_URL, { transports: ['websocket', 'polling'] })
    socketRef.current = socket

    socket.on('connect', () => {
      setStatusText('已连接 — 接收实时数据中')
      setIsRunning(true)

      const startMinute = pendingStartMinuteRef.current
      // 订阅所有已注册回调，分时订阅携带 startMinute 让服务端跳到正确位置
      for (const key of subscribeCallbacks.keys()) {
        const [symbol, periodType, spanStr] = key.split('_')
        socket.emit('subscribe_symbol', {
          symbol,
          periodType,
          periodSpan: parseInt(spanStr, 10),
          startMinute: periodType === 'minute' ? startMinute : undefined
        })
      }
    })

    socket.on('bar_data', (msg: { symbol: string, periodType: string, periodSpan: number, data: KLineData }) => {
      const key = makeKey(msg.symbol, msg.periodType, msg.periodSpan)
      const cb = subscribeCallbacks.get(key)
      if (cb) cb(msg.data)

      // 分时图：动态调整右侧偏移，确保数据从左开始填充
      if (msg.periodType === 'minute' && minuteChartRef.current) {
        const chart = minuteChartRef.current
        const currentCount = chart.getDataList().length
        const expectedTotal = 241
        const containerWidth = minuteRef.current?.clientWidth ?? 800
        const barSpace = Math.max(1, (containerWidth - 130) / expectedTotal)
        chart.setOffsetRightDistance((expectedTotal - currentCount) * barSpace)
      }
    })

    socket.on('disconnect', () => {
      setStatusText('已断开')
      setIsRunning(false)
    })

    socket.on('connect_error', () => {
      setStatusText('连接失败 — 请确认 WS 服务已启动')
      setIsRunning(false)
    })
  }, [])

  // ===== 开始按钮：HTTP 加载初始数据 → WS 增量 =====
  const handleStart = useCallback(async (startMinute: number) => {
    if (isRunning) return
    setStatusText('加载初始数据...')

    try {
      const initData = await fetchInitialData(currentStock.code, startMinute)

      // 加载分时历史数据（盘中模式有数据，9:30 模式为空数组）
      const minuteCb = subscribeCallbacks.get(makeKey(currentStock.code, 'minute', 1))
      if (minuteCb && initData.minuteBars.length > 0) {
        for (const bar of initData.minuteBars) {
          minuteCb(bar)
        }
        // 一次性调整偏移
        if (minuteChartRef.current) {
          const count = minuteChartRef.current.getDataList().length
          const cw = minuteRef.current?.clientWidth ?? 800
          const bs = Math.max(1, (cw - 130) / 241)
          minuteChartRef.current.setOffsetRightDistance((241 - count) * bs)
        }
      }

      // 加载日K当天初始状态（4.30 测试日 bar，从开盘或盘中状态开始）
      const dayCb = subscribeCallbacks.get(makeKey(currentStock.code, 'day', 1))
      if (dayCb && initData.dailyBar) {
        dayCb(initData.dailyBar)
      }

      // 建连并开始增量推送
      pendingStartMinuteRef.current = startMinute
      startSocket()
    } catch {
      setStatusText('初始数据加载失败 — 请确认 WS 服务已启动')
    }
  }, [isRunning, currentStock.code, startSocket])

  // ===== 初始化日K图（与首页配置一致） =====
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

    chart.setSymbol({ ticker: currentStock.code })
    chart.setPeriod({ type: 'day', span: 1 })
    chart.setOffsetRightDistance(0)

    chart.setDataLoader({
      getBars ({ symbol, callback }) {
        fetch(`${API_BASE}/${symbol.ticker}/daily`)
          .then(res => res.json())
          .then(data => callback(data as KLineData[], false))
          .catch(() => callback([], false))
      },
      subscribeBar ({ symbol, period, callback }) {
        const key = makeKey(symbol.ticker, period.type, period.span)
        subscribeCallbacks.set(key, callback)
        // 订阅动作统一由 connect 回调处理
      },
      unsubscribeBar ({ symbol, period }) {
        const key = makeKey(symbol.ticker, period.type, period.span)
        subscribeCallbacks.delete(key)
      }
    })

    chart.createIndicator({ name: 'MA', calcParams: [5, 10, 30, 60] }, false, { id: 'candle_pane' })
    chart.createIndicator({ name: 'VOL', calcParams: [5, 10, 20] }, false, { height: 90 })
    chart.createIndicator({ name: 'AMOUNT', calcParams: [5, 10, 20] }, false, { height: 90 })

    return () => {
      if (dailyChartRef.current) { dispose(dailyChartRef.current); dailyChartRef.current = null }
    }
  }, [currentStock])

  // ===== 初始化分时图（与首页配置一致） =====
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
      getBars ({ callback }) {
        // 初始为空，点击开始后逐步填充
        callback([], false)
      },
      subscribeBar ({ symbol, period, callback }) {
        const key = makeKey(symbol.ticker, period.type, period.span)
        subscribeCallbacks.set(key, callback)
        // 订阅动作统一由 connect 回调处理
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

    currentRefPrice = currentStock.refPrice
    chart.setSymbol({ ticker: currentStock.code })
    chart.setPeriod({ type: 'minute', span: 1 })
    chart.setPaneOptions({ id: 'candle_pane', axis: { name: currentStock.axisType, zeroValue: currentStock.refPrice } })

    // 预设 barSpace（全天 241 根分钟线），确保数据从左侧开始
    const containerWidth = minuteRef.current?.clientWidth ?? 800
    chart.setBarSpace(Math.max(1, (containerWidth - 130) / 241))

    chart.createIndicator({ name: 'VOL', calcParams: [5, 10, 20] }, false, { height: 80 })
    chart.createIndicator({ name: 'AMOUNT', calcParams: [5, 10, 20] }, false, { height: 80 })

    return () => {
      if (minuteChartRef.current) { dispose(minuteChartRef.current); minuteChartRef.current = null }
    }
  }, [currentStock])

  // 页面卸载清理
  useEffect(() => {
    return () => {
      socketRef.current?.disconnect()
      subscribeCallbacks.clear()
    }
  }, [])

  return (
    <div style={s.page}>
      {/* 顶部信息栏 */}
      <div style={s.header}>
        <div>
          <h1 style={s.title}>实时数据测试</h1>
          <span style={s.subtitle}>
            {currentStock.name}（{currentStock.code}）
          </span>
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
            <>
              <button style={s.startBtn} onClick={() => { void handleStart(0) }}>
                从 9:30 开始
              </button>
              <button style={s.midDayBtn} onClick={() => { void handleStart(85) }}>
                从 10:55 开始
              </button>
            </>
          )}
        </div>
      </div>

      {!isRunning && (
        <div style={s.tip}>
          页面初始只加载日K历史数据（不含 4.30 测试日），分时图为空。点击按钮后通过 HTTP 加载初始数据，再由 WebSocket 每 3 秒增量推送。
        </div>
      )}

      {/* 分时图 */}
      <section style={s.chartSection}>
        <h2 style={s.chartTitle}>分时图（实时新增分钟 bar，从左侧开始填充）</h2>
        <div ref={minuteRef} style={s.chartBoxMinute} />
      </section>

      {/* 日K线图 */}
      <section style={s.chartSection}>
        <h2 style={s.chartTitle}>日K线（实时更新最后一根 bar）</h2>
        <div ref={dailyRef} style={s.chartBox} />
      </section>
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
    marginBottom: 16
  },
  title: { fontSize: 20, fontWeight: 700, color: '#fff', margin: 0 },
  subtitle: { fontSize: 13, color: '#888', marginLeft: 8 },
  controls: { display: 'flex', alignItems: 'center', gap: 12 },
  statusBadge: {
    fontSize: 12, padding: '4px 10px', borderRadius: 12, fontWeight: 600
  },
  startBtn: {
    padding: '8px 20px', borderRadius: 6, border: 'none', cursor: 'pointer',
    fontSize: 14, fontWeight: 600, background: '#26A69A', color: '#fff', transition: 'all 0.15s'
  },
  stopBtn: {
    padding: '8px 20px', borderRadius: 6, border: 'none', cursor: 'pointer',
    fontSize: 14, fontWeight: 600, background: '#EF5350', color: '#fff', transition: 'all 0.15s'
  },
  midDayBtn: {
    padding: '8px 16px', borderRadius: 6, border: '1px solid rgba(255,152,0,0.4)', cursor: 'pointer',
    fontSize: 13, fontWeight: 600, background: 'rgba(255,152,0,0.15)', color: '#FF9800', transition: 'all 0.15s'
  },
  tip: {
    padding: '10px 16px', background: 'rgba(74,144,217,0.1)',
    border: '1px solid rgba(74,144,217,0.3)', borderRadius: 6,
    fontSize: 13, color: '#4A90D9', marginBottom: 16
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
