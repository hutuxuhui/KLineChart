import * as protobuf from 'protobufjs'
import * as path from 'path'

interface BarData {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

interface BarMessage {
  symbol: string
  periodType: string
  periodSpan: number
  data: BarData
}

export interface StockSummaryItem {
  symbol: string
  name: string
  price: number
  changePct: number
  speed: number
  volume: number
  amount: number
  turnoverRate: number
  circulationCap: number
  high: number
  low: number
  open: number
  limitRate: number
  prevClose: number
}

export interface StockSummaryListMessage {
  currentMinute: number
  items: StockSummaryItem[]
}

export interface TradeSignalMessage {
  symbol: string
  periodType: string
  periodSpan: number
  timestamp: number
  price: number
  type: 'buy' | 'sell' | 'B' | 'S' | 'T'
}

const root = protobuf.loadSync(path.join(__dirname, 'bar.proto'))
const BarMessageProto = root.lookupType('BarMessage')
const StockSummaryListProto = root.lookupType('StockSummaryList')
const TradeSignalProto = root.lookupType('TradeSignal')

/** 将 bar 消息编码为 Protobuf 二进制 Buffer */
export function encodeBarMessage (msg: BarMessage): Buffer {
  const payload = {
    symbol: msg.symbol,
    periodType: msg.periodType,
    periodSpan: msg.periodSpan,
    data: {
      timestamp: msg.data.timestamp,
      open: msg.data.open,
      high: msg.data.high,
      low: msg.data.low,
      close: msg.data.close,
      volume: msg.data.volume
    }
  }
  const err = BarMessageProto.verify(payload)
  if (err) throw new Error(`Protobuf 校验失败: ${err}`)
  return Buffer.from(BarMessageProto.encode(BarMessageProto.create(payload)).finish())
}

/** 将全量股票摘要列表编码为 Protobuf 二进制 Buffer */
export function encodeStockSummaryList (msg: StockSummaryListMessage): Buffer {
  const payload = {
    currentMinute: msg.currentMinute,
    items: msg.items.map(item => ({
      symbol: item.symbol,
      name: item.name,
      price: item.price,
      changePct: item.changePct,
      speed: item.speed,
      volume: Math.round(item.volume),
      amount: item.amount,
      turnoverRate: item.turnoverRate,
      circulationCap: item.circulationCap,
      high: item.high,
      low: item.low,
      open: item.open,
      limitRate: item.limitRate,
      prevClose: item.prevClose
    }))
  }
  const err = StockSummaryListProto.verify(payload)
  if (err) throw new Error(`StockSummaryList Protobuf 校验失败: ${err}`)
  return Buffer.from(StockSummaryListProto.encode(StockSummaryListProto.create(payload)).finish())
}

/** 将交易信号编码为 Protobuf 二进制 Buffer */
export function encodeTradeSignal (msg: TradeSignalMessage): Buffer {
  const payload = {
    symbol: msg.symbol,
    periodType: msg.periodType,
    periodSpan: msg.periodSpan,
    timestamp: msg.timestamp,
    price: msg.price,
    type: msg.type
  }
  const err = TradeSignalProto.verify(payload)
  if (err) throw new Error(`TradeSignal Protobuf 校验失败: ${err}`)
  return Buffer.from(TradeSignalProto.encode(TradeSignalProto.create(payload)).finish())
}
