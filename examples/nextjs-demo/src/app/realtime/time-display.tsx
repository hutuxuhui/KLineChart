import type { FC } from 'react'

interface Props {
  /** 从 9:30 起算的分钟数（0=9:30, 240=13:30 等） */
  currentMinute: number
  isRunning: boolean
}

/** 将分钟数转为 HH:MM 北京时间字符串 */
function minuteToTime (m: number): string {
  const totalMinutes = 9 * 60 + 30 + m
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`
}

export const TimeDisplay: FC<Props> = ({ currentMinute, isRunning }) => {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      padding: '4px 12px',
      background: 'rgba(74,144,217,0.12)',
      border: '1px solid rgba(74,144,217,0.25)',
      borderRadius: 6,
      fontSize: 13,
      color: '#A0C4FF'
    }}>
      <span style={{ opacity: 0.7 }}>模拟时间</span>
      <span style={{
        fontFamily: '"JetBrains Mono", "Fira Code", monospace',
        fontWeight: 700,
        fontSize: 15,
        color: isRunning ? '#4FC3F7' : '#888'
      }}>
        {minuteToTime(currentMinute)}
      </span>
      {isRunning && (
        <span style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: '#4FC3F7',
          animation: 'pulse 1.5s infinite'
        }} />
      )}
      <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.3} }`}</style>
    </div>
  )
}
