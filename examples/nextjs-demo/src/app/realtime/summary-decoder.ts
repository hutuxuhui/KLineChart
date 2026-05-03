import * as protobuf from 'protobufjs'

const PROTO_SCHEMA = `
syntax = "proto3";
message StockSummary {
  string symbol = 1;
  string name = 2;
  double price = 3;
  double changePct = 4;
  double speed = 5;
  int64 volume = 6;
  double amount = 7;
  double turnoverRate = 8;
  double circulationCap = 9;
  double high = 10;
  double low = 11;
  double open = 12;
  double limitRate = 13;
  double prevClose = 14;
}
message StockSummaryList {
  int32 currentMinute = 1;
  repeated StockSummary items = 2;
}
`

const root = protobuf.parse(PROTO_SCHEMA).root
const StockSummaryListProto = root.lookupType('StockSummaryList')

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

export interface DecodedSummaryList {
  currentMinute: number
  items: StockSummaryItem[]
}

/** 将 Protobuf 二进制 ArrayBuffer 解码为股票摘要列表 */
export function decodeSummaryList (buffer: ArrayBuffer): DecodedSummaryList {
  const msg = StockSummaryListProto.decode(new Uint8Array(buffer))
  const obj = StockSummaryListProto.toObject(msg, {
    longs: Number,
    defaults: false
  }) as any

  return {
    currentMinute: obj.currentMinute ?? 0,
    items: (obj.items ?? []).map((item: any) => ({
      symbol: item.symbol ?? '',
      name: item.name ?? '',
      price: item.price ?? 0,
      changePct: item.changePct ?? 0,
      speed: item.speed ?? 0,
      volume: item.volume ?? 0,
      amount: item.amount ?? 0,
      turnoverRate: item.turnoverRate ?? 0,
      circulationCap: item.circulationCap ?? 0,
      high: item.high ?? 0,
      low: item.low ?? 0,
      open: item.open ?? 0,
      limitRate: item.limitRate ?? 0,
      prevClose: item.prevClose ?? 0
    }))
  }
}
