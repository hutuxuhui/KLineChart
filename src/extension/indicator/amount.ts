/**
 * 成交额指标
 */

import { isValid } from '../../common/utils/typeChecks'

import type { IndicatorTemplate, IndicatorFigure } from '../../component/Indicator'

interface Amt {
  open: number
  high: number
  low: number
  close: number
  amount?: number
  ma1?: number
  ma2?: number
  ma3?: number
}

function getAmountFigure (): IndicatorFigure<Amt> {
  return {
    key: 'amount',
    title: '成交额: ',
    type: 'bar',
    baseValue: 0,
    styles: ({ data, defaultStyles }) => {
      const current = data.current
      let color = defaultStyles!.bars[0].noChangeColor
      if (isValid(current)) {
        if (current.close > current.open) {
          color = defaultStyles!.bars[0].upColor
        } else if (current.close < current.open) {
          color = defaultStyles!.bars[0].downColor
        }
      }
      return { color }
    }
  }
}

const amount: IndicatorTemplate<Amt, number> = {
  name: 'AMOUNT',
  shortName: '成交额',
  series: 'volume',
  calcParams: [5, 10, 20],
  shouldFormatBigNumber: true,
  precision: 2,
  minValue: 0,
  figures: [
    { key: 'ma1', title: 'MA5: ', type: 'line' },
    { key: 'ma2', title: 'MA10: ', type: 'line' },
    { key: 'ma3', title: 'MA20: ', type: 'line' },
    getAmountFigure()
  ],
  regenerateFigures: (params) => {
    const figures: Array<IndicatorFigure<Amt>> = params.map((p, i) => ({ key: `ma${i + 1}`, title: `MA${p}: `, type: 'line' }))
    figures.push(getAmountFigure())
    return figures
  },
  calc: (dataList, indicator) => {
    const { calcParams: params, figures } = indicator
    const amtSums: number[] = []
    return dataList.map((kLineData, i) => {
      const typicalPrice = (kLineData.high + kLineData.low + kLineData.close) / 3
      const amount = (kLineData.volume ?? 0) * typicalPrice * 100
      const amt: Amt = { amount, open: kLineData.open, high: kLineData.high, low: kLineData.low, close: kLineData.close }
      params.forEach((p, index) => {
        amtSums[index] = (amtSums[index] ?? 0) + amount
        if (i >= p - 1) {
          amt[figures[index].key] = amtSums[index] / p
          const prevData = dataList[i - (p - 1)]
          const prevTypical = (prevData.high + prevData.low + prevData.close) / 3
          amtSums[index] -= (prevData.volume ?? 0) * prevTypical * 100
        }
      })
      return amt
    })
  }
}

export default amount
