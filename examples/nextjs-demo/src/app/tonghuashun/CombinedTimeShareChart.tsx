'use client'

import { useEffect, useRef } from 'react'
import { init, dispose, registerIndicator } from 'klinecharts'
import type { KLineData } from 'klinecharts'

/** 集合竞价 3 秒 tick → 分钟 K 线聚合 */
function aggregateCAToMinute (caData: KLineData[]): KLineData[] {
  if (!caData.length) return []

  const minuteMap = new Map<number, KLineData[]>()
  for (const d of caData) {
    const minuteTs = Math.floor(d.timestamp / 60000) * 60000
    if (!minuteMap.has(minuteTs)) minuteMap.set(minuteTs, [])
    minuteMap.get(minuteTs)!.push(d)
  }

  const result: KLineData[] = []
  for (const minuteTs of [...minuteMap.keys()].sort()) {
    const group = minuteMap.get(minuteTs)!
    const first = group[0]; const last = group[group.length - 1]
    let high = -Infinity; let low = Infinity
    let matchedVol = 0; let unmatchedVol = 0
    for (const d of group) {
      if (d.close > high) high = d.close
      if (d.close < low) low = d.close
      matchedVol += (d as any)._matchedVol ?? 0
      unmatchedVol += (d as any)._unmatchedVol ?? 0
    }
    result.push({
      timestamp: minuteTs,
      open: first.close,
      high, low,
      close: last.close,
      volume: 0, turnover: 0,
      _matchedVol: matchedVol,
      _unmatchedVol: unmatchedVol,
      _direction: (group[group.length - 1] as any)._direction ?? 1,
    } as any)
  }
  return result
}

export interface CombinedTimeShareChartProps {
  minuteData: KLineData[]
  caMorning: KLineData[]
  caClosing: KLineData[]
  refPrice: number
  axisType: string
  height: number
}

export default function CombinedTimeShareChart ({
  minuteData,
  caMorning,
  caClosing,
  refPrice,
  axisType,
  height
}: CombinedTimeShareChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!containerRef.current) return

    const morningAgg = aggregateCAToMinute(caMorning)
    const closingAgg = aggregateCAToMinute(caClosing)
    // 截断分时数据：若有关闭竞价，去掉 14:57 之后的分时数据避免时间戳冲突
    const cutoff = closingAgg.length > 0 ? closingAgg[0].timestamp : Infinity
    const filteredMinute = minuteData.filter(d => d.timestamp < cutoff)
    const allData: KLineData[] = [...morningAgg, ...filteredMinute, ...closingAgg]
    if (!allData.length) return

    // 注册统一量柱指标（竞价量 + 常规成交量）
    registerIndicator({
      name: 'CAVolume',
      shortName: '量',
      series: 'normal',
      precision: 0,
      figures: [
        { key: 'vol', title: '量: ', type: 'bar', baseValue: 0 }
      ],
      calc: (dataList) => {
        if (!dataList.length) return []
        let maxVol = 0
        for (const d of dataList) {
          const ca = ((d as any)._matchedVol ?? 0) + ((d as any)._unmatchedVol ?? 0)
          const reg = d.volume ?? 0
          if (ca + reg > maxVol) maxVol = ca + reg
        }
        maxVol = Math.max(maxVol, 1)
        return dataList.map(d => {
          const ca = ((d as any)._matchedVol ?? 0) + ((d as any)._unmatchedVol ?? 0)
          const reg = d.volume ?? 0
          return { vol: Math.round((ca + reg) / maxVol * 100) }
        })
      },
      draw: ({ ctx, chart, xAxis, yAxis }) => {
        const dataList = chart.getDataList()
        if (!dataList || !dataList.length) return true

        const topPx = yAxis.convertToPixel(100)
        const bottomPx = yAxis.convertToPixel(0)
        if (topPx == null || bottomPx == null || !isFinite(topPx) || !isFinite(bottomPx)) return true

        const contentH = Math.max(bottomPx - topPx, 10)
        const halfPx = contentH * 0.5
        const MIDDLE = topPx + Math.round(halfPx)

        // 背景
        ctx.fillStyle = '#111827'
        ctx.fillRect(0, 0, 5000, bottomPx + 10)

        // 中轴分隔线
        ctx.strokeStyle = '#2a2a3e'
        ctx.lineWidth = 0.5
        ctx.beginPath()
        ctx.moveTo(0, MIDDLE)
        ctx.lineTo(5000, MIDDLE)
        ctx.stroke()

        // 计算各类最大值
        let maxMatched = 0; let maxUnmatched = 0; let maxRegular = 0
        for (const d of dataList) {
          const m = (d as any)._matchedVol ?? 0
          const u = (d as any)._unmatchedVol ?? 0
          const r = d.volume ?? 0
          if (m > maxMatched) maxMatched = m
          if (u > maxUnmatched) maxUnmatched = u
          if (r > maxRegular) maxRegular = r
        }
        maxMatched = Math.max(maxMatched, 1)
        maxUnmatched = Math.max(maxUnmatched, 1)
        maxRegular = Math.max(maxRegular, 1)

        const barSpace = chart.getBarSpace()
        const barW = Math.max(1, barSpace.bar * 0.5)
        const halfW = barW / 2

        // 上半部分：未匹配量 / 下半部分：已匹配量 + 常规成交量
        const uMaxPx = halfPx * 0.85
        const mMaxPx = halfPx * 0.85

        let prevClose = dataList[0].close
        for (const d of dataList) {
          const x = xAxis.convertTimestampToPixel(d.timestamp)
          if (x == null) continue

          const matchedVol = (d as any)._matchedVol ?? 0
          const unmatchedVol = (d as any)._unmatchedVol ?? 0
          const regularVol = d.volume ?? 0
          const direction = (d as any)._direction ?? 1

          if (matchedVol > 0 || unmatchedVol > 0) {
            // === CA 量柱 ===
            // 已匹配（下半部向上）
            const mH = Math.max(1, (matchedVol / maxMatched) * mMaxPx)
            ctx.fillStyle = d.close >= prevClose ? '#EF5350' : '#26A69A'
            ctx.fillRect(x - halfW, MIDDLE + halfPx - mH, barW, mH)

            // 未匹配（上半部向下）
            const uH = Math.max(1, (unmatchedVol / maxUnmatched) * uMaxPx)
            ctx.fillStyle = direction >= 0 ? '#EF5350' : '#26A69A'
            ctx.fillRect(x - halfW, topPx, barW, uH)
          } else if (regularVol > 0) {
            // === 常规成交量柱（上半部向下，从 MIDDLE 开始） ===
            const rH = Math.max(1, (regularVol / maxRegular) * halfPx * 0.85)
            ctx.fillStyle = d.close >= d.open ? '#EF5350' : '#26A69A'
            ctx.fillRect(x - halfW, MIDDLE, barW, rH)
          }

          prevClose = d.close
        }
        return true
      }
    })

    const currentRef = containerRef.current
    const chart = init(currentRef, {
      styles: 'dark',
      locale: 'zh-CN',
      timezone: 'Asia/Shanghai'
    })
    if (!chart) return

    chart.setStyles({
      yAxis: {
        tickText: { color: 'transparent', marginStart: 0, marginEnd: 0 },
        axisLine: { show: false }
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
        tooltip: { showRule: 'none' }
      },
      xAxis: {
        tickText: { color: '#666666', size: 9 },
        tickLine: { show: false },
        axisLine: { show: false }
      },
      crosshair: { show: false },
      indicator: {
        lastValueMark: { show: false },
        bars: [{ upColor: '#EF5350', downColor: '#26A69A', noChangeColor: '#888888' }]
      }
    })

    chart.setScrollEnabled(false)
    chart.setZoomEnabled(false)
    chart.setOffsetRightDistance(0)
    chart.setSymbol({ ticker: '分时', name: '集合竞价分时图' })
    chart.setPeriod({ type: 'minute', span: 1 })
    chart.setPaneOptions({ id: 'candle_pane', axis: { name: axisType, zeroValue: refPrice } })

    const containerWidth = currentRef.clientWidth ?? 300
    const estBarW = Math.max(1, (containerWidth - 30) / allData.length)
    chart.setBarSpace(estBarW)

    chart.setDataLoader({
      getBars ({ callback }) { callback(allData, false) }
    })

    // 统一量柱副图（同时显示竞价量和常规成交量）
    chart.createIndicator({ name: 'CAVolume' }, false, { height: 100 })

    return () => { dispose(chart) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minuteData.length, caMorning.length, caClosing.length])

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height }}
    />
  )
}
