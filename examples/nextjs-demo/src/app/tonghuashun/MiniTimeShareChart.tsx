'use client'

import { useEffect, useRef } from 'react'
import { init, dispose } from 'klinecharts'
import type { KLineData, Chart } from 'klinecharts'

interface SignalPoint {
  dataIndex: number
  timestamp: number
  value: number
  pointerValue: number
  text: string
  bgColor: string
}

export interface ChartTooltipData {
  time: string
  open: number
  high: number
  low: number
  close: number
  volume: number
  turnover: number
  changePct: number
  avgPrice: number | null
  mouseX: number
}

export interface MiniTimeShareChartProps {
  data: KLineData[]
  refPrice: number
  axisType: string
  height: number
  stockCode: string
  stockName: string
  signals?: SignalPoint[]
  onSignalHover?: (data: { text: string; bgColor: string; price: number; x: number; y: number } | null) => void
  onCrosshairChange?: (data: ChartTooltipData | null) => void
  hideTooltip?: boolean
}

/** 根据分钟信号点创建覆盖物 */
function createSignalOverlays (
  chart: Chart,
  signals: SignalPoint[],
  onSignalHover?: MiniTimeShareChartProps['onSignalHover'],
  getMousePos?: () => { x: number; y: number }
): void {
  chart.removeOverlay({ name: 'buySellMarker' })
  signals.forEach((signal, idx) => {
    chart.createOverlay({
      name: 'buySellMarker',
      paneId: 'candle_pane',
      id: `mini_signal_${idx}`,
      points: [
        { dataIndex: signal.dataIndex, timestamp: signal.timestamp, value: signal.value },
        { dataIndex: signal.dataIndex, timestamp: signal.timestamp, value: signal.pointerValue }
      ],
      extendData: { text: signal.text, bgColor: signal.bgColor, chartType: 'minute' },
      lock: true,
      onMouseEnter: () => {
        const pos = getMousePos?.()
        onSignalHover?.({ text: signal.text, bgColor: signal.bgColor, price: signal.value, x: pos?.x ?? 0, y: pos?.y ?? 0 })
      },
      onMouseLeave: () => {
        onSignalHover?.(null)
      }
    })
  })
}

export default function MiniTimeShareChart ({
  data,
  refPrice,
  axisType,
  height,
  stockCode,
  stockName,
  signals,
  onSignalHover,
  onCrosshairChange,
  hideTooltip
}: MiniTimeShareChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mousePosRef = useRef({ x: 0, y: 0 })
  const chartRef = useRef<Chart | null>(null)
  const onCrosshairRef = useRef(onCrosshairChange)
  onCrosshairRef.current = onCrosshairChange

  useEffect(() => {
    if (!containerRef.current || !data.length) return

    const currentRef = containerRef.current
    const chart = init(currentRef, {
      styles: 'dark',
      locale: 'zh-CN',
      timezone: 'Asia/Shanghai'
    })
    if (!chart) return

    chart.setStyles({
      yAxis: {
        show: false,
        tickText: { marginStart: 0, marginEnd: 0, size: 1 }
      },
      candle: {
        type: 'area',
        area: {
          lineSize: 1.5,
          lineColor: '#4A90D9',
          value: 'close',
          smooth: true,
          backgroundColor: [
            { offset: 0, color: 'rgba(74,144,217,0.12)' },
            { offset: 1, color: 'rgba(74,144,217,0.0)' }
          ],
          point: { show: false }
        },
        priceMark: { show: false },
        tooltip: { showRule: 'always', title: { template: `{ticker} ${stockName} · {period}` } }
      },
      xAxis: {
        show: false,
        size: 0
      },
      crosshair: {
        show: true,
        horizontal: { show: true, text: { show: true } },
        vertical: { show: true, text: { show: true } }
      },
      indicator: { lastValueMark: { show: false }, tooltip: { showRule: 'always' } }
    })

    chart.setScrollEnabled(false)
    chart.setZoomEnabled(false)
    chart.setOffsetRightDistance(0)
    chart.setSymbol({ ticker: stockCode, name: stockName })
    chart.setPeriod({ type: 'minute', span: 1 })
    chart.setPaneOptions({ id: 'candle_pane', axis: { name: axisType, zeroValue: refPrice } })

    const containerWidth = currentRef.clientWidth ?? 300
    const estBarW = Math.max(1, containerWidth / data.length)
    chart.setBarSpace(estBarW)

    chart.setDataLoader({
      getBars ({ callback }) { callback(data, false) }
    })

    chart.createIndicator({ name: 'VOL', calcParams: [5] }, false, { height: 120, axis: { gap: { top: 0, bottom: 0 } } })

    // 均价线 AVP（黄色）
    chart.createIndicator({ name: 'AVP' }, false, { id: 'candle_pane' })
    chart.setStyles({
      indicator: { line: { upColor: '#FFD700', downColor: '#FFD700', color: '#FFD700', size: 1 } }
    })

    // 前收盘价水平线（灰色虚线）
    chart.createOverlay({
      name: 'horizontalStraightLine',
      paneId: 'candle_pane',
      points: [{ value: refPrice }],
      styles: { line: { style: 'dashed', dashedValue: [4, 4] as any, color: '#888888', size: 1 } },
      lock: true
    })

    // 上下午分界线（11:30 竖虚线）
    const halfDayTs = data[120]?.timestamp
    if (halfDayTs) {
      chart.createOverlay({
        name: 'verticalStraightLine',
        paneId: 'candle_pane',
        points: [{ timestamp: halfDayTs, value: refPrice }],
        styles: { line: { style: 'dashed', dashedValue: [3, 3] as any, color: '#666666', size: 1 } },
        lock: true
      })
    }

    // 买卖点标识
    if (signals && signals.length) {
      setTimeout(() => createSignalOverlays(chart, signals, onSignalHover, () => ({ x: mousePosRef.current.x, y: mousePosRef.current.y })), 200)
    }

    // 十字光标事件 → 浮动浮窗
    chart.subscribeAction('onCrosshairChange', () => {
      const cb = onCrosshairRef.current
      if (!cb) return
      const st = (chart as any).getChartStore()
      const xh = st?.getCrosshair?.()
      const d = xh?.kLineData
      if (!d) { cb?.(null); return }
      const date = new Date(d.timestamp)
      const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
      let avgPrice: number | null = null
      try {
        const avpList = chart.getIndicators({ name: 'AVP' })
        if (avpList.length > 0) {
          const r = (avpList[0] as any).result?.[xh.dataIndex]
          if (r?.avp != null) avgPrice = r.avp
        }
      } catch { /* ignore */ }
      const miniVol = d.volume ?? 0
      cb({
        time, open: d.open, high: d.high, low: d.low, close: d.close,
        volume: miniVol, turnover: d.turnover ?? miniVol * d.close * 100,
        changePct: ((d.close - refPrice) / refPrice * 100),
        avgPrice, mouseX: xh.realX ?? 0
      })
    })

    chartRef.current = chart

    return () => { dispose(chart) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.length, refPrice])

  // 控制内置 tooltip：浮窗开启时仅保留标题行（股票名称/代码），隐藏数据行
  // 必须显式设置 legend.template，利用 Store.ts 的 isArray 判断覆盖先前值
  useEffect(() => {
    const chart = chartRef.current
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
      candle: {
        tooltip: {
          showRule: 'always',
          legend: { template: hideTooltip ? [] : defaultLegends }
        }
      }
    })
    // 浮窗开启时隐藏 AVP tooltip 数据行（保留黄线）
    const avpList = chart.getIndicators({ name: 'AVP' })
    if (avpList.length > 0) {
      const avp = avpList[0] as any
      if (hideTooltip) {
        if (!avp._savedAvpTooltip) avp._savedAvpTooltip = avp.createTooltipDataSource
        chart.overrideIndicator({ name: 'AVP', createTooltipDataSource: () => ({ name: '', calcParamsText: '', legends: [], features: [] }) })
      } else {
        const saved = avp._savedAvpTooltip
        if (saved) chart.overrideIndicator({ name: 'AVP', createTooltipDataSource: saved })
      }
    }
  }, [hideTooltip])

  // 全局追踪鼠标位置（供信号 hover 浮窗定位用）
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      mousePosRef.current = { x: e.clientX, y: e.clientY }
    }
    document.addEventListener('mousemove', onMouseMove)
    return () => document.removeEventListener('mousemove', onMouseMove)
  }, [])

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height }}
    />
  )
}
