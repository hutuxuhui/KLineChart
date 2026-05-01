/**
 * 0轴水平线视图 — 在参考价位置绘制灰色横线
 */

import { isValid } from '../common/utils/typeChecks'

import type { YAxis } from '../component/YAxis'
import View from './View'

export default class ZeroLineView extends View<YAxis> {
  override drawImp (ctx: CanvasRenderingContext2D): void {
    const widget = this.getWidget()
    const pane = widget.getPane()
    const yAxis = pane.getAxisComponent()
    const zeroValue = yAxis.getZeroValue()
    if (!isValid(zeroValue)) return

    const bounding = widget.getBounding()
    const y = yAxis.convertToPixel(zeroValue)
    if (y < 0 || y > bounding.height) return

    this.createFigure({
      name: 'line',
      attrs: {
        coordinates: [
          { x: 0, y },
          { x: bounding.width, y }
        ]
      },
      styles: {
        style: 'solid',
        color: '#4A4A4A',
        size: 1
      }
    })?.draw(ctx)
  }
}
