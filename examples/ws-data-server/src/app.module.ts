import { Module } from '@nestjs/common'
import { WsDataModule } from './ws-data/ws-data.module'

@Module({
  imports: [WsDataModule]
})
export class AppModule {}
