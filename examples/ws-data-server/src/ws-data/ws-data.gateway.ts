import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayInit,
  OnGatewayDisconnect
} from '@nestjs/websockets'
import type { OnModuleDestroy } from '@nestjs/common'
import { Server, Socket } from 'socket.io'
import { StockSimulatorService } from './stock-simulator.service'

export interface SubscribePayload {
  symbol: string
  periodType: string
  periodSpan: number
  /** 盘中开始分钟数（从 9:30 起算），仅 periodType='minute' 时生效 */
  startMinute?: number
}

@WebSocketGateway({ cors: { origin: '*' } })
export class WsDataGateway implements OnGatewayInit, OnGatewayDisconnect, OnModuleDestroy {
  @WebSocketServer()
  server!: Server

  constructor (private readonly simulator: StockSimulatorService) {}

  afterInit (): void {
    this.simulator.start(this.server)
  }

  onModuleDestroy (): void {
    this.simulator.stop()
  }

  handleDisconnect (): void {
    // client disconnect
  }

  @SubscribeMessage('subscribe_symbol')
  handleSubscribe (client: Socket, payload: SubscribePayload): void {
    // 仅分时订阅触发服务端状态重置（日K订阅只加入房间接收增量）
    if (payload.periodType === 'minute') {
      const startMinute = payload.startMinute ?? 0
      if (startMinute > 0) {
        this.simulator.resetStockFrom(payload.symbol, startMinute)
      } else {
        this.simulator.resetStock(payload.symbol)
      }
    }
    const room = `${payload.symbol}_${payload.periodType}_${payload.periodSpan}`
    void client.join(room)
  }

  @SubscribeMessage('unsubscribe_symbol')
  handleUnsubscribe (client: Socket, payload: SubscribePayload): void {
    const room = `${payload.symbol}_${payload.periodType}_${payload.periodSpan}`
    void client.leave(room)
  }
}
