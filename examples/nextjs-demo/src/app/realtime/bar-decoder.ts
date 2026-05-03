import * as protobuf from 'protobufjs'
import type { KLineData } from 'klinecharts'

// .proto 定义内联，避免浏览器端加载文件
const PROTO_SCHEMA = `
syntax = "proto3";
message BarData {
  int64 timestamp = 1;
  double open = 2;
  double high = 3;
  double low = 4;
  double close = 5;
  int64 volume = 6;
}
message BarMessage {
  string symbol = 1;
  string periodType = 2;
  int32 periodSpan = 3;
  BarData data = 4;
}
message TradeSignal {
  string symbol = 1;
  string periodType = 2;
  int32 periodSpan = 3;
  int64 timestamp = 4;
  double price = 5;
  string type = 6;
}
`

const root = protobuf.parse(PROTO_SCHEMA).root
const BarMessageProto = root.lookupType('BarMessage')
const TradeSignalProto = root.lookupType('TradeSignal')

export interface DecodedBarMessage {
  symbol: string
  periodType: string
  periodSpan: number
  data: KLineData
}

export interface DecodedTradeSignal {
  symbol: string
  periodType: string
  periodSpan: number
  timestamp: number
  price: number
  type: 'buy' | 'sell' | 'B' | 'S' | 'T'
}

/** 将 Protobuf 二进制 ArrayBuffer 解码为 bar 消息对象 */
export function decodeBarMessage (buffer: ArrayBuffer): DecodedBarMessage {
  const msg = BarMessageProto.decode(new Uint8Array(buffer))
  const obj = BarMessageProto.toObject(msg, {
    longs: Number,
    defaults: false
  }) as any
  return {
    symbol: obj.symbol,
    periodType: obj.periodType,
    periodSpan: obj.periodSpan,
    data: {
      timestamp: obj.data?.timestamp ?? 0,
      open: obj.data?.open ?? 0,
      high: obj.data?.high ?? 0,
      low: obj.data?.low ?? 0,
      close: obj.data?.close ?? 0,
      volume: obj.data?.volume ?? 0
    }
  }
}

/** 将 Protobuf 二进制 ArrayBuffer 解码为交易信号对象 */
export function decodeTradeSignal (buffer: ArrayBuffer): DecodedTradeSignal {
  const msg = TradeSignalProto.decode(new Uint8Array(buffer))
  const obj = TradeSignalProto.toObject(msg, {
    longs: Number,
    defaults: false
  }) as any
  return {
    symbol: obj.symbol,
    periodType: obj.periodType,
    periodSpan: obj.periodSpan,
    timestamp: obj.timestamp,
    price: obj.price,
    type: obj.type as 'buy' | 'sell' | 'B' | 'S' | 'T'
  }
}
