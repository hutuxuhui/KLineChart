/**
 * 十字光标左侧水平标签 — 鼠标悬停时在图表左侧显示价格
 */

import { isString } from '../common/utils/typeChecks'
import { createFont } from '../common/utils/canvas'
import { SymbolDefaultPrecisionConstants } from '../common/SymbolInfo'

import type { YAxis } from '../component/YAxis'

import View from './View'

export default class CrosshairHorizontalLeftLabelView extends View<YAxis> {
  override drawImp (ctx: CanvasRenderingContext2D): void {
    const widget = this.getWidget()
    const pane = widget.getPane()
    const chartStore = pane.getChart().getChartStore()
    const crosshair = chartStore.getCrosshair()
    if (isString(crosshair.paneId) && crosshair.paneId === pane.getId()) {
      const styles = chartStore.getStyles().crosshair
      if (styles.show) {
        const directionStyles = styles.horizontal
        const textStyles = directionStyles.text
        if (directionStyles.show && textStyles.show) {
          const yAxis = pane.getAxisComponent()
          if (!yAxis.hasLeftDisplay()) return

          const value = yAxis.convertFromPixel(crosshair.y!)
          const precision = chartStore.getSymbol()?.pricePrecision ?? SymbolDefaultPrecisionConstants.PRICE
          const text = yAxis.getDisplayTextForLeft(
            yAxis.valueToRealValue(value, { range: yAxis.getRange() }),
            precision
          )

          ctx.font = createFont(textStyles.size, textStyles.weight, textStyles.family)
          this.createFigure({
            name: 'text',
            attrs: {
              x: 0,
              y: crosshair.y!,
              text,
              align: 'left',
              baseline: 'middle'
            },
            styles: textStyles
          })?.draw(ctx)
        }
      }
    }
  }
}
