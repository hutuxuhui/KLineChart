'use client'

import { useEffect, useRef } from 'react'

interface TimeRulerProps {
  morningData: Array<{ timestamp: number }>
  timeShareData: Array<{ timestamp: number }>
  closingData: Array<{ timestamp: number }>
  showCA?: boolean
}

const LEFT_W = 52
const RIGHT_W = 52

/** 提取时间戳中的时分秒（忽略日期），返回该日的总秒数 */
function toDaySeconds (ts: number): number {
  const d = new Date(ts)
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()
}

/**
 * 在数据中查找最接近指定时分秒的索引
 * 使用 time-of-day 比较而非完整时间戳，避免跨日期不匹配
 */
function findClosestIndex (
  data: Array<{ timestamp: number }>,
  h: number, m: number, s = 0
): number {
  const target = h * 3600 + m * 60 + s
  let best = 0
  let bestDiff = Infinity
  for (let i = 0; i < data.length; i++) {
    const diff = Math.abs(toDaySeconds(data[i].timestamp) - target)
    if (diff < bestDiff) { bestDiff = diff; best = i }
  }
  return best
}

export default function TimeRuler ({ morningData, timeShareData, closingData, showCA = true }: TimeRulerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const parent = canvas.parentElement
    if (!parent) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const rect = parent.getBoundingClientRect()
    const W = rect.width
    const H = 28
    const dpr = window.devicePixelRatio || 1
    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.scale(dpr, dpr)

    const CA_W = showCA ? 180 : 0
    const contentLeft = LEFT_W
    const contentRight = W - RIGHT_W
    const morningRight = contentLeft + CA_W
    const closingLeft = contentRight - CA_W

    // 背景
    ctx.fillStyle = '#0d0d1a'
    ctx.fillRect(0, 0, W, H)

    // 顶部分隔线
    ctx.strokeStyle = '#333'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(contentLeft, 0)
    ctx.lineTo(contentRight, 0)
    ctx.stroke()

    // 三段之间的分区竖线
    for (const x of [morningRight, closingLeft]) {
      ctx.strokeStyle = '#2a2a3a'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(Math.round(x) + 0.5, 2)
      ctx.lineTo(Math.round(x) + 0.5, H)
      ctx.stroke()
    }

    /** 计算某个时间在数据段中的像素 X（基于数据索引位置） */
    function getTickX (
      data: Array<{ timestamp: number }>,
      sectionLeft: number,
      sectionWidth: number,
      h: number, m: number, s = 0
    ): number | null {
      if (data.length < 2) return null
      const idx = findClosestIndex(data, h, m, s)
      const barW = sectionWidth / data.length
      return sectionLeft + (idx + 0.5) * barW
    }

    const ticks: Array<{ x: number; label: string }> = []

    // 早盘竞价段（9:15-9:25）
    if (showCA && morningData.length >= 2) {
      for (const [h, m, s, lbl] of [[9, 15, 0, '9:15'], [9, 20, 0, '9:20'], [9, 25, 0, '9:25']] as const) {
        const x = getTickX(morningData, contentLeft, CA_W, h, m, s)
        if (x !== null) ticks.push({ x, label: lbl })
      }
    }

    // 分时图段（9:30-15:00，午休压缩）
    if (timeShareData.length >= 2) {
      const midW = closingLeft - morningRight
      for (const [h, m, lbl] of [[9, 30, '9:30'], [10, 30, '10:30'], [11, 30, '11:30'], [13, 0, '13:00'], [14, 0, '14:00'], [14, 30, '14:30']] as const) {
        const x = getTickX(timeShareData, morningRight, midW, h, m)
        if (x !== null) ticks.push({ x, label: lbl })
      }
    }

    // 尾盘竞价段（14:57-15:00）
    if (showCA && closingData.length >= 2) {
      for (const [h, m, lbl] of [[14, 57, '14:57'], [15, 0, '15:00']] as const) {
        const x = getTickX(closingData, closingLeft, CA_W, h, m)
        if (x !== null) ticks.push({ x, label: lbl })
      }
    }

    // 相邻刻度间距小于 35px 的合并
    const filtered: typeof ticks = []
    for (const tick of ticks) {
      if (filtered.length === 0 || tick.x - filtered[filtered.length - 1].x >= 35) {
        filtered.push(tick)
      }
    }

    // 绘制
    ctx.font = '10px "SF Mono", Monaco, monospace'
    ctx.textAlign = 'center'

    for (const tick of filtered) {
      const px = Math.round(tick.x) + 0.5
      // 刻度短线
      ctx.strokeStyle = '#555'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(px, 0)
      ctx.lineTo(px, 4)
      ctx.stroke()
      // 标签
      ctx.fillStyle = '#999'
      ctx.fillText(tick.label, tick.x, H - 5)
    }
  }, [morningData, timeShareData, closingData, showCA])

  return (
    <canvas
      ref={canvasRef}
      style={{ width: '100%', height: 28, display: 'block' }}
    />
  )
}
