/**
 * Y轴左侧刻度标签视图 — 在图表左侧外部显示价格等辅助刻度
 */

import type { Styles } from '../common/Styles'

import type { YAxis } from '../component/YAxis'

import type { TextAttrs } from '../extension/figure/text'

import View from './View'

export default class YAxisLeftTickView extends View<YAxis> {
  override drawImp (ctx: CanvasRenderingContext2D): void {
    const widget = this.getWidget()
    const pane = widget.getPane()
    const yAxis = pane.getAxisComponent()
    if (!yAxis.hasLeftDisplay()) return

    const styles: Styles = pane.getChart().getChartStore().getStyles()
    const yAxisStyles = styles.yAxis
    if (!yAxisStyles.show) return

    const ticks = yAxis.getTicks()
    const tickTextStyles = yAxisStyles.tickText
    const bounding = widget.getBounding()

    // 右对齐，紧靠图表左侧边缘
    const x = bounding.width - tickTextStyles.marginEnd

    const textAttrsList: TextAttrs[] = []
    for (const tick of ticks) {
      if (tick.leftText !== undefined && tick.leftText.length > 0) {
        textAttrsList.push({
          x,
          y: tick.coord,
          text: tick.leftText,
          align: 'right',
          baseline: 'middle'
        })
      }
    }

    for (const attrs of textAttrsList) {
      this.createFigure({
        name: 'text',
        attrs,
        styles: tickTextStyles
      })?.draw(ctx)
    }
  }
}
