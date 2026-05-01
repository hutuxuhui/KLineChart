/**
 * Y轴左侧刻度标签组件 — 在图表左侧外部显示辅助刻度（如实际价格）
 */

import type DrawPane from '../pane/DrawPane'

import { WidgetNameConstants } from './types'
import DrawWidget from './DrawWidget'

import type { YAxis } from '../component/YAxis'

import YAxisLeftTickView from '../view/YAxisLeftTickView'
import CrosshairHorizontalLeftLabelView from '../view/CrosshairHorizontalLeftLabelView'

export default class YAxisLeftWidget extends DrawWidget<DrawPane<YAxis>> {
  private readonly _yAxisLeftTickView = new YAxisLeftTickView(this)
  private readonly _crosshairHorizontalLeftLabelView = new CrosshairHorizontalLeftLabelView(this)

  override getName (): string {
    return WidgetNameConstants.Y_AXIS_LEFT
  }

  override updateMain (ctx: CanvasRenderingContext2D): void {
    if (this.getPane().getOptions().state !== 'minimize') {
      this._yAxisLeftTickView.draw(ctx)
    }
  }

  override updateOverlay (ctx: CanvasRenderingContext2D): void {
    if (this.getPane().getOptions().state !== 'minimize') {
      this._crosshairHorizontalLeftLabelView.draw(ctx)
    }
  }
}
