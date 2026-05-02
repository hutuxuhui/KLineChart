import { Module } from '@nestjs/common'
import { StockSimulatorService } from './stock-simulator.service'
import { WsDataGateway } from './ws-data.gateway'
import { DataController } from './data.controller'

@Module({
  controllers: [DataController],
  providers: [StockSimulatorService, WsDataGateway]
})
export class WsDataModule {}
