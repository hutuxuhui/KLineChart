'use client'

import { useMemo } from 'react'
import type { StockSummaryItem } from './summary-decoder'

interface SortDescriptor {
  column: string
  direction: 'ascending' | 'descending'
}

interface Props {
  items: StockSummaryItem[]
  sortDescriptor: SortDescriptor
  onSortChange: (sd: SortDescriptor) => void
  onSelectStock: (symbol: string) => void
  selectedSymbol: string
}

/** 金额格式化 */
function formatCap (value: number): string {
  if (value >= 10000) return `${(value / 10000).toFixed(1)}万亿`
  if (value >= 1) return `${Math.round(value)}亿`
  return `${(value * 10000).toFixed(0)}万`
}

function formatAmount (value: number): string {
  if (value >= 1e8) return `${(value / 1e8).toFixed(2)}亿`
  if (value >= 1e4) return `${(value / 1e4).toFixed(0)}万`
  return `${Math.round(value)}`
}

const COLUMNS: { key: string, label: string, align?: 'right' }[] = [
  { key: 'symbol', label: '代码' },
  { key: 'name', label: '名称' },
  { key: 'changePct', label: '涨跌幅' },
  { key: 'speed', label: '涨速' },
  { key: 'amount', label: '成交额' },
  { key: 'turnoverRate', label: '换手率' },
  { key: 'circulationCap', label: '流通市值' }
]

export function StockTable ({ items, sortDescriptor, onSortChange, onSelectStock, selectedSymbol }: Props) {
  const sortedItems = useMemo(() => {
    const sorted = [...items]
    const { column, direction } = sortDescriptor
    sorted.sort((a, b) => {
      const aVal = (a as any)[column] ?? 0
      const bVal = (b as any)[column] ?? 0
      const cmp = typeof aVal === 'string'
        ? (aVal as string).localeCompare(bVal as string, 'zh-CN')
        : (aVal as number) - (bVal as number)
      return direction === 'descending' ? -cmp : cmp
    })
    return sorted
  }, [items, sortDescriptor])

  const handleSort = (column: string) => {
    onSortChange({
      column,
      direction: sortDescriptor.column === column && sortDescriptor.direction === 'ascending' ? 'descending' : 'ascending'
    })
  }

  const sortIndicator = (column: string) => {
    if (sortDescriptor.column !== column) return ''
    return sortDescriptor.direction === 'ascending' ? ' ▲' : ' ▼'
  }

  return (
    <div style={{ overflowX: 'auto', maxHeight: 360, overflowY: 'auto' }}>
      <table className='stock-table' style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ background: 'rgba(22,33,62,0.95)', position: 'sticky', top: 0, zIndex: 1 }}>
            {COLUMNS.map(col => (
              <th
                key={col.key}
                onClick={() => handleSort(col.key)}
                style={{
                  padding: '10px 12px',
                  textAlign: col.align ?? 'left',
                  color: '#A0C4FF',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  userSelect: 'none',
                  whiteSpace: 'nowrap',
                  borderBottom: '1px solid rgba(255,255,255,0.08)'
                }}
              >
                {col.label}{sortIndicator(col.key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortedItems.map(item => {
            const isSelected = item.symbol === selectedSymbol
            return (
              <tr
                key={item.symbol}
                onClick={() => onSelectStock(item.symbol)}
                style={{
                  cursor: 'pointer',
                  background: isSelected ? 'rgba(74,144,217,0.12)' : 'transparent',
                  borderBottom: '1px solid rgba(255,255,255,0.04)',
                  transition: 'background 0.1s'
                }}
                onMouseEnter={e => { if (!isSelected) (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.03)' }}
                onMouseLeave={e => { if (!isSelected) (e.currentTarget as HTMLElement).style.background = 'transparent' }}
              >
                <td style={{ padding: '8px 12px', fontFamily: 'monospace', fontWeight: 600, color: '#A0C4FF' }}>
                  {item.symbol}
                </td>
                <td style={{ padding: '8px 12px', color: '#e0e0e0' }}>{item.name}</td>
                <td style={{
                  padding: '8px 12px',
                  color: item.changePct > 0 ? '#EF5350' : item.changePct < 0 ? '#26A69A' : '#888',
                  fontWeight: 600,
                  fontFamily: 'monospace'
                }}>
                  {item.changePct > 0 ? '+' : ''}{item.changePct.toFixed(2)}%
                </td>
                <td style={{
                  padding: '8px 12px',
                  color: item.speed > 0 ? '#EF5350' : item.speed < 0 ? '#26A69A' : '#888',
                  fontFamily: 'monospace'
                }}>
                  {item.speed > 0 ? '+' : ''}{item.speed.toFixed(2)}%
                </td>
                <td style={{ padding: '8px 12px', color: '#e0e0e0' }}>{formatAmount(item.amount)}</td>
                <td style={{ padding: '8px 12px', color: '#e0e0e0' }}>{item.turnoverRate.toFixed(2)}%</td>
                <td style={{ padding: '8px 12px', color: '#e0e0e0' }}>{formatCap(item.circulationCap)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
