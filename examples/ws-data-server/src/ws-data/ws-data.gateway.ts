import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect
} from '@nestjs/websockets'
import type { OnModuleDestroy } from '@nestjs/common'
import { Server, Socket } from 'socket.io'
import { StockSimulatorService } from './stock-simulator.service'
import { encodeTradeSignal } from './bar-encoder'

export interface SubscribePayload {
  symbol: string
  periodType: string
  periodSpan: number
  /** 盘中开始分钟数（从 9:30 起算），仅 periodType='minute' 时生效 */
  startMinute?: number
  /** 是否重置服务端状态，默认 true。切换股票时应传 false 避免干扰其他客户端 */
  reset?: boolean
}

@WebSocketGateway({ cors: { origin: '*' } })
export class WsDataGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
  @WebSocketServer()
  server!: Server

  constructor (private readonly simulator: StockSimulatorService) {}

  afterInit (): void {
    this.simulator.start(this.server)
  }

  onModuleDestroy (): void {
    this.simulator.stop()
  }

  handleConnection (client: Socket): void {
    this.simulator.onClientConnected()
    void client.join('stock_summary')
    // 立即发送盘前初始状态，让前端在"开盘前"就显示股票列表
    this.simulator.broadcastInitialSummary(client.id)
  }

  handleDisconnect (): void {
    this.simulator.onClientDisconnected()
  }

  @SubscribeMessage('subscribe_symbol')
  handleSubscribe (client: Socket, payload: SubscribePayload): void {
    const shouldReset = payload.reset !== false
    if (payload.periodType === 'minute' && shouldReset) {
      const startMinute = payload.startMinute ?? 0
      if (startMinute > 0) {
        this.simulator.resetStockFrom(payload.symbol, startMinute)
      } else {
        this.simulator.resetStock(payload.symbol)
      }
    }
    const room = `${payload.symbol}_${payload.periodType}_${payload.periodSpan}`
    void client.join(room)

    const stock = this.simulator.getStock(payload.symbol)
    if (!stock) return

    // 切换股票时补发已过的分时买卖信号
    if (payload.periodType === 'minute' && stock.currentIndex > 0) {
      for (const [index, type] of stock.signalMap) {
        if (index < stock.currentIndex) {
          const bar = stock.minuteBars[index]
          if (bar) {
            client.emit('trade_signal',
              encodeTradeSignal({
                symbol: stock.symbol,
                periodType: 'minute',
                periodSpan: 1,
                timestamp: bar.timestamp,
                price: bar.close,
                type
              })
            )
          }
        }
      }
    }

    // 切换股票时补发当前日K信号
    if (payload.periodType === 'day' && stock.dailyType) {
      const dBar = stock.dailyBar
      const signalPrice = stock.dailyType === 'S' ? dBar.high : dBar.low
      client.emit('trade_signal',
        encodeTradeSignal({
          symbol: stock.symbol,
          periodType: 'day',
          periodSpan: 1,
          timestamp: dBar.timestamp,
          price: signalPrice,
          type: stock.dailyType
        })
      )
    }
  }

  @SubscribeMessage('unsubscribe_symbol')
  handleUnsubscribe (client: Socket, payload: SubscribePayload): void {
    const room = `${payload.symbol}_${payload.periodType}_${payload.periodSpan}`
    void client.leave(room)
  }
}
