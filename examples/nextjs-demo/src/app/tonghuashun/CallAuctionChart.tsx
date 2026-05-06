'use client'

import { useEffect, useRef } from 'react'
import { init, dispose, registerOverlay, registerIndicator } from 'klinecharts'
import type { KLineData, Chart } from 'klinecharts'

// ===== 集合竞价量柱指标 =====
function ensureCAVolumeRegistered (): void {
  registerIndicator({
    name: 'CAVolume',
    shortName: '',
    series: 'normal',
    precision: 0,
    figures: [
      { key: 'vol', title: '', type: 'bar', baseValue: 0 }
    ],
    calc: (dataList) => {
      if (!dataList.length) return []
      let maxTotal = 0
      for (const d of dataList) {
        const total = ((d as any)._matchedVol ?? 0) + ((d as any)._unmatchedVol ?? 0)
        if (total > maxTotal) maxTotal = total
      }
      maxTotal = Math.max(maxTotal, 1)
      return dataList.map(d => {
        const total = ((d as any)._matchedVol ?? 0) + ((d as any)._unmatchedVol ?? 0)
        return { vol: Math.round(total / maxTotal * 100) }
      })
    },
    draw: ({ ctx, chart, xAxis, yAxis }) => {
      const dataList = chart.getDataList()
      if (!dataList || !dataList.length) return true

      const topPx = yAxis.convertToPixel(100)
      const bottomPx = yAxis.convertToPixel(0)
      if (topPx == null || bottomPx == null || !isFinite(topPx) || !isFinite(bottomPx)) return true

      const CONTENT_H = Math.max(bottomPx - topPx, 10)
      const MIDLINE_Y = topPx + Math.round(CONTENT_H * 0.5)

      // 背景
      ctx.fillStyle = '#1a1a2e'
      ctx.fillRect(0, 0, 5000, bottomPx + 10)

      // 中轴线（分隔已匹配/未匹配）
      ctx.strokeStyle = '#333333'
      ctx.lineWidth = 0.5
      ctx.beginPath()
      ctx.moveTo(0, MIDLINE_Y)
      ctx.lineTo(5000, MIDLINE_Y)
      ctx.stroke()

      let maxMatched = 0; let maxUnmatched = 0
      for (const d of dataList) {
        const m = (d as any)._matchedVol ?? 0
        const u = (d as any)._unmatchedVol ?? 0
        if (m > maxMatched) maxMatched = m
        if (u > maxUnmatched) maxUnmatched = u
      }
      maxMatched = Math.max(maxMatched, 1)
      maxUnmatched = Math.max(maxUnmatched, 1)

      const barSpace = chart.getBarSpace()
      const barW = Math.max(1, barSpace.bar * 0.4)
      const halfW = barW / 2

      // 上半部分留给未匹配量柱，下半部分留给已匹配量柱，各用 85%
      const halfPx = MIDLINE_Y - topPx // == bottomPx - MIDLINE_Y (上下等分)
      const uMaxPx = halfPx * 0.85
      const mMaxPx = halfPx * 0.85

      let prevMatchedClose = dataList[0].close
      for (const d of dataList) {
        const x = xAxis.convertTimestampToPixel(d.timestamp)
        if (x == null) continue

        const matchedVol = (d as any)._matchedVol ?? 0
        const unmatchedVol = (d as any)._unmatchedVol ?? 0
        const direction = (d as any)._direction ?? 1

        // 已匹配量：下半部分从底向上
        // 红 = 主动买入（当前价 ≥ 前一个匹配价），绿 = 主动卖出
        const mH = Math.max(1, (matchedVol / maxMatched) * mMaxPx)
        ctx.fillStyle = d.close >= prevMatchedClose ? '#EF5350' : '#26A69A'
        ctx.fillRect(x - halfW, bottomPx - mH, barW, mH)

        // 未匹配量：上半部分从顶向下，红=买方剩余、绿=卖方剩余
        const uH = Math.max(1, (unmatchedVol / maxUnmatched) * uMaxPx)
        ctx.fillStyle = direction >= 0 ? '#EF5350' : '#26A69A'
        ctx.fillRect(x - halfW, topPx, barW, uH)

        prevMatchedClose = d.close
      }

      return true
    }
  })
}

// ===== 白点标记 overlay =====
function ensureCADotsRegistered (): void {
  registerOverlay({
    name: 'caDots',
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, xAxis, yAxis }) => {
      const dataList = chart.getDataList()
      if (!dataList || !dataList.length || !xAxis || !yAxis) return []

      const figures: Array<Record<string, unknown>> = []

      // 白色圆点（匹配价折线）
      for (const d of dataList) {
        const x = xAxis.convertTimestampToPixel(d.timestamp)
        const y = yAxis.convertToPixel(d.close)
        if (x == null || y == null) continue
        figures.push({
          type: 'circle',
          attrs: { x, y, r: 2 },
          styles: { color: '#FFFFFF', style: 'fill' },
          ignoreEvent: true
        })
      }

      return figures as any
    }
  })
}

// ===== 组件 Props =====
export interface CallAuctionChartProps {
  morningData: KLineData[]
  closingData: KLineData[]
  refPrice: number
  limitRate: number
  axisType: string
  height: number
  volumePaneHeight?: number
  showYAxis?: boolean
  showXAxis?: boolean
}

// ===== 独立集合竞价图表 =====
export default function CallAuctionChart ({
  morningData,
  closingData,
  refPrice,
  axisType,
  height,
  volumePaneHeight,
  showYAxis = true,
  showXAxis = true
}: CallAuctionChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<Chart | null>(null)

  const data = [...morningData, ...closingData]

  useEffect(() => {
    if (!containerRef.current || !data.length) return

    ensureCAVolumeRegistered()
    ensureCADotsRegistered()

    const currentRef = containerRef.current
    const chart = init(currentRef, {
      styles: 'dark',
      locale: 'zh-CN',
      timezone: 'Asia/Shanghai'
    })
    if (!chart) return
    chartRef.current = chart

    chart.setStyles({
      yAxis: {
        show: showYAxis,
        size: showYAxis ? 'auto' : 0,
        tickText: showYAxis ? { marginStart: 5, marginEnd: 5 } : { marginStart: 0, marginEnd: 0, size: 1 }
      },
      candle: {
        type: 'area',
        area: {
          lineSize: 1.5,
          lineColor: '#FFFFFF',
          value: 'close',
          smooth: false,
          backgroundColor: [
            { offset: 0, color: 'rgba(255,255,255,0.04)' },
            { offset: 1, color: 'rgba(255,255,255,0.0)' }
          ],
          point: { show: false }
        },
        priceMark: { show: false },
        tooltip: {
          showRule: 'none'
        }
      },
      xAxis: {
        show: showXAxis,
        tickText: showXAxis ? { color: '#666666', size: 9 } : { size: 1 }
      },
      indicator: {
        lastValueMark: { show: false },
        tooltip: { showRule: 'none' },
        bars: [{ upColor: '#EF5350', downColor: '#26A69A', noChangeColor: '#888888' }]
      },
      crosshair: {
        show: false
      }
    })

    chart.setScrollEnabled(false)
    chart.setZoomEnabled(false)
    chart.setOffsetRightDistance(0)
    chart.setSymbol({ ticker: 'CA', name: '集合竞价' })
    chart.setPeriod({ type: 'second', span: 3 })
    chart.setPaneOptions({ id: 'candle_pane', axis: { name: axisType, zeroValue: refPrice } })

    // 预计算 barSpace 让数据撑满宽度
    const containerWidth = currentRef.clientWidth ?? 420
    chart.setBarSpace(containerWidth / data.length)

    // 加载数据
    chart.setDataLoader({
      getBars ({ callback }) { callback(data, false) }
    })

    // 量柱副图（volumePaneHeight=0 时不创建）
    const volH = volumePaneHeight ?? Math.min(150, Math.round(height * 0.45))
    if (volH > 0) chart.createIndicator({ name: 'CAVolume' }, false, { height: volH, axis: { gap: { top: 0, bottom: 0 } } })

    // 白点 + 分隔线
    setTimeout(() => {
      chart!.createOverlay({
        name: 'caDots',
        paneId: 'candle_pane',
        points: [{ timestamp: data[0].timestamp, value: data[0].close }],
        lock: true
      })
    }, 100)

    // ===== 自定义 tooltip（用 mousemove 计算最近数据点） =====
    const tooltipEl = document.createElement('div')
    tooltipEl.style.cssText = [
      'position: fixed',
      'visibility: hidden',
      'pointer-events: none',
      'z-index: 10000',
      'background: rgba(0,0,0,0.7)',
      'border: 1px solid #444',
      'border-radius: 6px',
      'padding: 8px 12px',
      'font-size: 11px',
      'line-height: 1.7',
      'color: #e0e0e0',
      'white-space: nowrap',
      'font-family: "SF Mono", Monaco, "Cascadia Code", monospace'
    ].join(';')
    document.body.appendChild(tooltipEl)

    const onMouseMove = (e: MouseEvent) => {
      const rect = currentRef.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top

      const dataList = chart.getDataList()
      if (!dataList.length) return

      // 通过 chart 布局信息精确计算数据区域内的索引
      const mainBounding = chart.getSize('candle_pane', 'main')
      let dataIdx = -1
      if (mainBounding && mainBounding.width > 0) {
        const relX = mx - mainBounding.left
        dataIdx = Math.floor(relX / (mainBounding.width / dataList.length))
      }
      if (dataIdx < 0 || dataIdx >= dataList.length) {
        // fallback：比例计算
        dataIdx = Math.floor(mx / (rect.width / dataList.length))
      }
      const clamped = Math.max(0, Math.min(dataList.length - 1, dataIdx))
      const d = dataList[clamped] as any

      const date = new Date(d.timestamp)
      const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`
      const matchPrice = d.close
      const changePct = (matchPrice - refPrice) / refPrice * 100
      const changeSign = changePct >= 0 ? '+' : ''
      const matchedVol = d._matchedVol ?? 0
      const unmatchedVol = d._unmatchedVol ?? 0
      const direction = d._direction ?? 1
      const totalVol = matchedVol + unmatchedVol
      const amount = matchPrice * matchedVol

      tooltipEl.innerHTML = [
        `<span style="color:#aaa">时间</span> <span style="color:#fff">${time}</span>`,
        `<span style="color:#aaa">匹配价</span> <span style="color:#fff">${matchPrice.toFixed(2)}</span>`,
        `<span style="color:#aaa">竞价涨幅</span> <span style="color:${changePct >= 0 ? '#EF5350' : '#26A69A'}">${changeSign}${changePct.toFixed(2)}%</span>`,
        `<span style="color:#aaa">竞价量</span> <span style="color:#fff">${totalVol.toLocaleString()}</span>`,
        `<span style="color:#aaa">竞价金额</span> <span style="color:#fff">${(amount / 10000).toFixed(2)}万</span>`,
        `<span style="color:#aaa">未匹配量</span> <span style="color:${direction >= 0 ? '#EF5350' : '#26A69A'}">${unmatchedVol.toLocaleString()}</span>`
      ].join('<br>')

      // 显示并测量尺寸
      tooltipEl.style.visibility = 'visible'
      const tipW = tooltipEl.offsetWidth
      const tipH = tooltipEl.offsetHeight
      const containerW = window.innerWidth

      let left = e.clientX + 14
      let top = e.clientY - tipH - 12
      if (left + tipW > containerW - 8) left = e.clientX - tipW - 8
      if (top < 4) top = e.clientY + 14
      tooltipEl.style.left = `${left}px`
      tooltipEl.style.top = `${top}px`
    }

    const onMouseLeave = () => {
      tooltipEl.style.visibility = 'hidden'
    }

    currentRef.addEventListener('mousemove', onMouseMove)
    currentRef.addEventListener('mouseleave', onMouseLeave)

    return () => {
      currentRef.removeEventListener('mousemove', onMouseMove)
      currentRef.removeEventListener('mouseleave', onMouseLeave)
      if (tooltipEl.parentNode) tooltipEl.parentNode.removeChild(tooltipEl)
      dispose(chart)
      chartRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.length])

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative', width: '100%', height }}
    />
  )
}
