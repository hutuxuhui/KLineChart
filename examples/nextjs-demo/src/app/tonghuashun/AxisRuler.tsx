'use client'

import { useMemo } from 'react'

export interface AxisRulerProps {
  type: 'price' | 'percent'
  refPrice: number
  limitRate: number
  height: number
  axisType?: string
  dataMin?: number
  dataMax?: number
}

/** 模拟 chart Y 轴值→像素的转换 */
function valueToPixel (value: number, refPrice: number, limitRate: number, height: number, topGap: number, bottomGap: number, dataMin?: number, dataMax?: number): number {
  let limitUp: number, limitDown: number
  if (limitRate > 0) {
    limitUp = refPrice * (1 + limitRate)
    limitDown = refPrice * (1 - limitRate)
  } else if (dataMin != null && dataMax != null && dataMax >= dataMin) {
    // 与 noLimit 模板一致：对称范围，取最大偏离再乘 1.10
    const half = Math.max(dataMax - refPrice, refPrice - dataMin, refPrice * 0.02) * 1.10
    limitDown = refPrice - half
    limitUp = refPrice + half
  } else {
    limitUp = refPrice * 1.10
    limitDown = refPrice * 0.90
  }
  const origRange = limitUp - limitDown
  if (origRange <= 0) return Math.round(height / 2)
  const extendedFrom = limitDown - origRange * bottomGap
  const extendedTo = limitUp + origRange * topGap
  const extendedRange = extendedTo - extendedFrom
  const rate = (value - extendedFrom) / extendedRange
  return Math.round((1 - rate) * height)
}

/** 计算价格轴上的刻度 */
function calcTicks (refPrice: number, limitRate: number, type: 'price' | 'percent', dataMin?: number, dataMax?: number) {
  // 确定百分比 range
  let range: number
  if (limitRate > 0) {
    range = limitRate
  } else if (dataMin != null && dataMax != null && dataMax > dataMin) {
    const half = Math.max(dataMax - refPrice, refPrice - dataMin, refPrice * 0.02) * 1.10
    range = half / refPrice
  } else {
    range = 0.10
  }

  // 根据 range 选择步长
  const pctRange = range * 100
  let step: number
  if (pctRange <= 5) step = 0.01
  else if (pctRange <= 10) step = 0.02
  else if (pctRange <= 30) step = 0.05
  else if (pctRange <= 60) step = 0.10
  else if (pctRange <= 150) step = 0.25
  else if (pctRange <= 300) step = 0.50
  else step = 1.00

  // 对称刻度：以0轴为中心，两侧相同刻度数
  const ticks: { label: string; pct: number }[] = []
  const maxSteps = Math.ceil(range / step)
  for (let i = -maxSteps; i <= maxSteps; i++) {
    const pct = i * step
    if (type === 'price') {
      ticks.push({ label: (refPrice * (1 + pct)).toFixed(2), pct })
    } else {
      const val = pct * 100
      const sign = pct > 0 ? '+' : ''
      ticks.push({ label: `${sign}${val.toFixed(Math.abs(val) >= 10 ? 0 : 1)}%`, pct })
    }
  }
  return ticks
}

export default function AxisRuler ({ type, refPrice, limitRate, height, axisType, dataMin, dataMax }: AxisRulerProps) {
  const ticks = useMemo(() => calcTicks(refPrice, limitRate, type, dataMin, dataMax), [refPrice, limitRate, type, dataMin, dataMax])

  // gap 值与 Y 轴模板一致
  // limitUp5/10/20/30 使用 0.18/0.01，noLimit 使用 0.20/0.10
  const TOP_GAP = axisType === 'noLimit' ? 0.20 : 0.18
  const BOTTOM_GAP = axisType === 'noLimit' ? 0.10 : 0.01

  return (
    <div style={{
      width: 52,
      height,
      position: 'relative',
      background: '#111827',
      borderRadius: 4,
      overflow: 'hidden',
      flex: 'none'
    }}>
      {ticks.map((tick, i) => {
        const price = refPrice * (1 + tick.pct)
        const y = valueToPixel(price, refPrice, limitRate, height, TOP_GAP, BOTTOM_GAP, dataMin, dataMax)

        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: y - 5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 10,
              color: '#888',
              fontFamily: '"SF Mono", Monaco, monospace',
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
              lineHeight: 1,
              height: 10
            }}
          >
            {tick.label}
          </div>
        )
      })}
    </div>
  )
}
