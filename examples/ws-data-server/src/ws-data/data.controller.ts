import { Controller, Get, Param, Query } from '@nestjs/common'
import { StockSimulatorService } from './stock-simulator.service'

@Controller('api/data')
export class DataController {
  constructor (private readonly simulator: StockSimulatorService) {}

  /**
   * 获取分时初始数据
   * @param symbol 股票代码
   * @param startMinute 从开盘起算的分钟数（0=9:30开盘，85=10:55）
   * @returns 截止到 startMinute 的分时历史数据 + 当前日K聚合状态
   */
  @Get(':symbol/init')
  getInitialData (
    @Param('symbol') symbol: string,
    @Query('startMinute') startMinute?: string
  ) {
    const minute = parseInt(startMinute ?? '0', 10) || 0
    return this.simulator.getInitialData(symbol, minute)
  }

  /** 获取日K历史数据（不含 4.30 测试日） */
  @Get(':symbol/daily')
  getDailyData (@Param('symbol') symbol: string) {
    return this.simulator.getDailyData(symbol)
  }
}
