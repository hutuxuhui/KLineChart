# KLineChart 架构文档

## 1. 项目概述

KLineChart 是一个完全基于 HTML5 Canvas 的轻量级金融 K 线图表库。**零运行时依赖**，gzip 压缩后约 40KB。

**技术栈：** TypeScript 5.x、Rollup 打包、pnpm 包管理。

**核心能力：**
- 蜡烛图、OHLC 和面积图渲染
- 26 种内置技术指标（MA、EMA、MACD、RSI、BOLL、KDJ 等）
- 15 种绘图工具/覆盖层（线段、直线、斐波那契、标注等）
- 深色/浅色主题支持
- 触摸手势（双指缩放、惯性滑动、长按、双击）
- 可扩展的插件系统（指标、覆盖层、图形、样式、国际化、坐标轴类型）
- 完整的 TypeScript 类型定义

## 2. 顶层目录结构

```
KLineChart/
├── src/                  # 源代码
│   ├── index.ts          # 公共 API 入口
│   ├── Chart.ts          # 核心 Chart 实现
│   ├── Store.ts          # 中心状态管理
│   ├── Event.ts          # 鼠标/触摸/键盘事件
│   ├── Options.ts        # 配置类型定义
│   ├── common/           # 共享类型、工具函数、核心抽象
│   │   └── utils/        # 底层工具函数
│   ├── component/        # 基础组件类
│   │   ├── Axis.ts       # 抽象坐标轴
│   │   ├── XAxis.ts      # X 轴（时间）组件
│   │   ├── YAxis.ts      # Y 轴（数值）组件
│   │   ├── Indicator.ts  # 指标基类 + 扩展系统
│   │   ├── Overlay.ts    # 覆盖层基类 + 状态机
│   │   └── Figure.ts     # 图形基类（渲染原语）
│   ├── pane/             # 窗格层（垂直图表分区）
│   ├── widget/           # 控件层（Canvas 元素）
│   ├── view/             # 视图层（Canvas 2D 绘制例程）
│   └── extension/        # 内置扩展（指标、覆盖层等）
│       ├── indicator/    # 26 种内置技术指标
│       ├── overlay/      # 15 种内置绘图工具
│       ├── figure/       # 7 种基础图形类型
│       ├── styles/       # 深色/浅色主题预设
│       ├── x-axis/       # X 轴实现
│       ├── y-axis/       # Y 轴实现（普通、对数、百分比）
│       └── i18n/         # 国际化字符串（en-US、zh-CN）
├── docs/                 # VitePress 文档站点
├── scripts/build/        # Rollup 构建脚本
├── tests/                # 手动测试页面
└── dist/                 # 构建产物（CJS、ESM、UMD、.d.ts）
```

## 3. 架构层次

该库有五个清晰的分层：

```
┌─────────────────────────────────────────┐
│  入口点 (src/index.ts)                  │  ← 公共 API
├─────────────────────────────────────────┤
│  Chart 核心 (src/Chart.ts)              │  ← 编排器
├─────────────────────────────────────────┤
│  状态仓库 (src/Store.ts)                │  ← 唯一数据源
├─────────────────────────────────────────┤
│  事件系统 (src/Event.ts)                │  ← 输入处理
├─────────────────────────────────────────┤
│  扩展系统 (src/extension/)              │  ← 可插拔模块
└─────────────────────────────────────────┘
```

### 3.1 入口点（`src/index.ts`）

暴露公共 API：
- **生命周期：** `init()` — 在 DOM 元素上创建图表。`dispose()` — 销毁图表。
- **注册：** `registerIndicator()`、`registerOverlay()`、`registerFigure()`、`registerStyles()`、`registerXAxis()`、`registerYAxis()`、`registerLocale()`。
- **查询：** `getSupportedIndicators()`、`getSupportedOverlays()`、`getFigureClass()`、`getOverlayClass()`、`getSupportedLocales()`。
- **工具函数：** `utils.{clone, merge, formatValue, formatDate, calcTextWidth, ...}` 以及几何计算辅助函数。

维护一个全局 `Map<string, Chart>`，确保同一个 DOM 元素上不会存在两个图表实例。

### 3.2 Chart 核心（`src/Chart.ts`）

`ChartImp` 是中心编排器。它实现了 `Chart` 接口并：

- 拥有 `ChartStore`（所有状态）、`Event` 实例（输入）以及所有 `DrawPane` 实例。
- 提供 `layout()` 方法——核心协调循环，负责对所有窗格进行排序、测量、定位和渲染。
- 大多数公共 API 方法（`setDataLoader`、`createIndicator`、`createOverlay`、`scrollByDistance`、`zoomAtCoordinate`、`convertToPixel`/`convertFromPixel`、`subscribeAction` 等）委托给 Store，然后使用相应标志调用 `layout()`。

### 3.3 状态仓库（`src/Store.ts`）

所有可变状态的唯一数据源。关键状态：

| 类别 | 字段 |
|------|------|
| **数据** | `_dataList`（完整 OHLCV 数组）、`_visibleRange`、`_visibleRangeDataList`（含预计算坐标） |
| **几何** | `_barSpace`、`_gapBarSpace`、`_totalBarSpace`、`_offsetRightDistance` |
| **样式** | `_styles`（合并默认值 + 用户覆盖） |
| **格式化** | `_formatter`、`_locale`、`_timezone`、`_thousandsSeparator`、`_decimalFold` |
| **交互** | `_crosshair`、`_zoomEnabled`、`_scrollEnabled`、`_zoomAnchor` |
| **扩展** | `_indicators`（Map<paneId, Indicator[]>）、`_overlays`（Map<paneId, Overlay[]>） |
| **数据加载** | `_dataLoader`、`_symbol`、`_period` |
| **动作** | `_actions`（Map<ActionType, Action> — 外部消费者的发布/订阅） |

核心职责：
- **坐标计算：** `dataIndexToCoordinate()`、`coordinateToDataIndex()`、`dataIndexToTimestamp()`、`timestampToDataIndex()`。
- **可见范围计算：** `_adjustVisibleRange()` — 确定哪些 K 线可见，触发边界数据加载，计算所有可见 K 线的 x 坐标。
- **滚动/缩放：** `scroll(distance)` 调整 `_offsetRightDistance`，`zoom(scale, coordinate, position)` 在保持锚点的同时改变 `_barSpace`。
- **指标/覆盖层管理：** 创建、移除、生命周期跟踪。

### 3.4 事件系统（`src/Event.ts`）

封装 DOM 指针/鼠标事件标准化器，将原始事件转换为图表操作：

| 手势 | 方法 | 效果 |
|------|------|------|
| 鼠标滚轮 / 双指滑动 | `Store.scroll()` | 水平滚动 |
| 双指缩放 / Ctrl+滚轮 | `Store.zoom()` | 缩放 |
| 主区域拖拽 | `Store.scroll()` | 水平平移 |
| X 轴拖拽 | `Store.zoom()` | 水平缩放 |
| Y 轴拖拽 | `YAxis.setRange()` | 缩放 Y 轴范围 |
| 主区域悬停 | `Store.setCrosshair()` | 显示十字光标 |
| 点击 | Widget 分发 | 选中覆盖层等 |
| 长按/双击 | Widget 分发 | 上下文操作 |
| 惯性滑动（Fling） | `requestAnimationFrame` 衰减 | 惯性滚动 |
| 键盘 +/- | `Store.zoom()` | 缩放 |

命中测试流程：`_findWidgetByEvent()` 先检查分隔窗格，再遍历绘制窗格，检查它们的主控件和 Y 轴控件的边界框。

### 3.5 扩展系统（`src/extension/`）

基于注册表模式，使用静态 `extend()` 工厂方法：

```
registerIndicator(template) → IndicatorImp.extend(template) → indicators[name] = Constructor
registerOverlay(template)   → OverlayImp.extend(template)   → overlays[name] = Constructor
registerFigure(template)    → FigureImp.extend(template)    → figures[name] = Constructor
registerStyles(name, style) → extensionStyles[name] = style
registerXAxis(name, xAxis)  → xAxes[name] = Constructor
registerYAxis(name, yAxis)  → yAxes[name] = Constructor
registerLocale(name, locale) → locales[name] = locale
```

内置扩展在库加载时通过各子目录的 `index.ts` 自动注册。

## 4. 渲染管线：Pane → Widget → Canvas → View

视觉层次有四层：

```
Chart
  └── DrawPane（垂直分区，如蜡烛图窗格、指标窗格、X 轴窗格）
        ├── mainWidget（DrawWidget）
        │     ├── _mainCanvas    ← "主"内容（蜡烛图、指标、网格）
        │     └── _overlayCanvas ← "覆盖层"内容（十字光标、覆盖层、提示框）
        └── yAxisWidget（YAxisWidget） ← Y 轴标签
```

### 4.1 窗格（`src/pane/`）

图表的垂直分区，从上到下堆叠。由 `layout` 选项控制。

| 窗格类型 | 类 | 控件 | 用途 |
|----------|-----|------|------|
| 蜡烛图 | `CandlePane` | `CandleWidget` | 主价格图表（蜡烛图 + 指标） |
| 指标 | `IndicatorPane` | `IndicatorWidget` | 独立的指标窗格 |
| X 轴 | `XAxisPane` | `XAxisWidget` | 底部的时间轴 |
| 分隔条 | `SeparatorPane` | `SeparatorWidget` | 窗格之间的可拖拽分隔线 |

继承关系：`CandlePane → IndicatorPane → DrawPane → Pane`

### 4.2 控件（`src/widget/`）

每个控件拥有一个或两个 Canvas 元素和一组视图。

| 控件 | Canvas | 拥有的视图 |
|------|--------|-----------|
| `CandleWidget` | main + overlay | CandleBarView、CandleAreaView、CandleHighLowPriceView、CandleLastPriceLineView、GridView、IndicatorView、CrosshairLineView、CrosshairFeatureView、OverlayView、CandleTooltipView |
| `IndicatorWidget` | main + overlay | GridView、IndicatorView、CrosshairLineView、OverlayView、IndicatorTooltipView |
| `YAxisWidget` | 单个 | YAxisView、OverlayYAxisView、CrosshairHorizontalLabelView、IndicatorLastValueView |
| `XAxisWidget` | main + overlay | XAxisView、OverlayXAxisView、CrosshairVerticalLabelView |

继承关系：`CandleWidget → IndicatorWidget → DrawWidget → Widget`

### 4.3 视图（`src/view/`）

Canvas 2D 绘制例程。每个视图通过扩展系统创建 `Figure` 对象（矩形、线、圆、文本等）并在 Canvas 上绘制。

| 视图 | 用途 |
|------|------|
| `CandleBarView` | 渲染蜡烛图柱体（实心/空心/OHLC） |
| `CandleAreaView` | 渲染面积/折线图 |
| `CandleHighLowPriceView` | 蜡烛图上的最高/最低价标记 |
| `CandleLastPriceLineView` | 最新价水平线 + 标签 |
| `IndicatorView` | 指标线、柱、圆点 |
| `GridView` | 水平/垂直网格线 |
| `CrosshairLineView` | 十字光标垂直/水平线 |
| `CrosshairFeatureView` | 坐标轴上的十字光标数据标签 |
| `OverlayView` | 所有覆盖层/绘图工具图形 + 交互 |
| `YAxisView` | Y 轴刻度标签 |
| `XAxisView` | X 轴时间标签 |
| `CandleTooltipView` | 十字光标处的 OHLCV 提示 |
| `IndicatorTooltipView` | 十字光标处的指标数值提示 |

### 4.4 双缓冲设计

图表使用**每个控件两个 Canvas 层**来优化渲染：

- **主 Canvas（z-index 2）：** 仅在数据或可见范围变化时重绘。包含网格、蜡烛图、指标、最新价线。
- **覆盖层 Canvas（z-index 2）：** 鼠标移动时频繁重绘。包含十字光标、提示框和用户绘制的覆盖层。

由 `UpdateLevel` 枚举控制：
```
UpdateLevel.Main       → 仅重绘主 Canvas
UpdateLevel.Overlay    → 仅重绘覆盖层 Canvas
UpdateLevel.Drawer     → 重绘两个 Canvas
UpdateLevel.All        → 重绘两个 Canvas
```

### 4.5 渲染触发流程

```
状态变化（滚动/缩放/数据/样式）
  → Store 修改状态
  → Store 调用 chart.layout(options) 或 chart.updatePane(level)
  → chart.layout() 通过 Promise.resolve().then() 防抖
  → _layout()：窗格排序、测量高度、构建坐标轴刻度、测量宽度
  → 对每个 DrawPane：pane.update(UpdateLevel)
    → DrawPane.updateImp()：mainWidget.update(level)
      → DrawWidget.updateImp()：canvas.update(width, height)
        → requestAnimationFrame → clearRect → draw 监听器
          → updateMain(ctx)：GridView → IndicatorView → CandleBar/AreaView
          → updateOverlay(ctx)：OverlayView → CrosshairLineView → TooltipView
```

## 5. 图表创建流程

调用 `init(domElement, options)` 经历四个步骤：

### 步骤 1：容器初始化
```
init(dom, options)
  → 解析 DOM 元素
  → 检查该元素上没有已存在的图表
  → new ChartImp(container, options)
    → _initContainer(container)
      → 创建内部包装 div，设置 CSS（relative、overflow hidden、crosshair 光标）
      → 设置 tabIndex=1 以支持键盘事件
      → 缓存 clientWidth/clientHeight
```

### 步骤 2：Store 构建
```
new ChartStore(chart, options)
  → 计算默认 K 线间距（默认 10px，间距比例 0.2）
  → 设置 offsetRightDistance（默认距右边缘 80px）
  → 应用用户选项：样式、国际化、时区、格式化器、千位分隔符、小数位数
  → 创建 TaskScheduler（批量处理指标计算 → 触发布局）
```

### 步骤 3：窗格创建
```
_initPanes(options.layout)
  → 默认布局：[{ type: 'candle' }]
  → 对每个布局项：
      'candle'     → new CandlePane，将内容添加为指标
      'indicator'  → new IndicatorPane，将内容添加为指标
      'xAxis'      → new XAxisPane
  → 确保蜡烛图窗格和 X 轴窗格始终存在
  → 每个窗格创建其主控件和 Y 轴控件
```

### 步骤 4：初始布局
```
_layout()
  → 按 order 排序窗格
  → 在绘制窗格之间插入分隔窗格
  → 测量高度：分配垂直空间
  → 构建 Y 轴刻度，测量 Y 轴宽度（自动宽度或缓存值）
  → 计算主内容区域宽度 → setTotalBarSpace()
  → 分配边界矩形给所有控件
  → 构建 X 轴刻度
  → updatePane(UpdateLevel.All) → 完整渲染
```

## 6. 图表更新流程

### 6.1 数据加载

```
chart.setDataLoader(dataLoader)
  → Store.setDataLoader()
    → 调用 dataLoader.getBars({ period, symbol, from, count, callback })
    → 回调接收数据，调用 Store._addData(data, type)
      → 'init'：替换全部数据，设置可见范围
      → 'backward'：前置更早的数据（向历史方向滚动）
      → 'forward'：追加更新的数据
      → 'update'：更新/新增单根 K 线
      → _adjustVisibleRange()：计算可见索引，构建坐标映射
      → _calcIndicator()：重新计算所有指标
      → TaskScheduler 收集结果 → 触发 chart.layout()
```

### 6.2 滚动 / 缩放

```
用户滚动/缩放手势
  → Event → Store.scroll(distance) 或 Store.zoom(scale, coordinate, position)
    → 调整 _offsetRightDistance 或 _barSpace
    → _adjustVisibleRange()（可能在边界触发数据加载）
    → _calcIndicator()
    → chart.layout({ measureWidth, update, buildYAxisTick })
      → _layout() → updatePane(UpdateLevel.All)
```

### 6.3 样式变更

```
chart.setStyles(styles)
  → Store.setStyles() —— 深度合并到现有样式
  → chart.layout() → 完整重新测量和重新渲染
```

### 6.4 十字光标

```
鼠标移动
  → Event → Store.setCrosshair(coordinate)
    → 将像素坐标转换为数据索引
    → 查找索引处的 kLineData
    → executeAction('onCrosshairChange')
    → chart.updatePane(UpdateLevel.Overlay) —— 仅重绘覆盖层 Canvas
```

## 7. 坐标系统

数据索引、时间戳和像素坐标通过 Store 进行转换：

```
时间戳 → Store.timestampToDataIndex(ts, period) → 数据索引
数据索引 → Store.dataIndexToCoordinate(index, barSpace, offset?) → 像素 X
像素 X → Store.coordinateToDataIndex(x, barSpace, offset?) → 浮点索引
像素 Y → YAxis.convertFromPixel(y, bounding) → 数据值
数据值 → YAxis.convertToPixel(value, bounding) → 像素 Y
```

Y 轴支持三种刻度类型：
- **normal：** 从数值范围到像素范围的线性映射
- **logarithm：** 对数刻度映射
- **percentage：** 相对于第一个可见 K 线的百分比变化映射

## 8. 指标系统

### 8.1 指标定义

每个指标通过 `IndicatorTemplate` 定义：
```typescript
{
  name: 'MA',
  calcParams: [5, 10, 30, 60],     // 计算参数
  figures: [                        // 可视化输出配置
    { key: 'ma1', title: 'MA5: ', type: 'line' },
    { key: 'ma2', title: 'MA10: ', type: 'line' },
  ],
  calc: (dataList, indicator) => {  // 计算函数
    // 返回与 dataList 等长的 { ma1, ma2, ma3, ma4 } 数组
  },
  regenerateFigures(params) {       // 动态图形配置
    return params.map((p, i) => ({ key: `ma${i+1}`, title: `MA${p}: `, type: 'line' }))
  }
}
```

### 8.2 指标生命周期

```
chart.createIndicator({ name: 'MA', calcParams: [5, 10] }, false, paneId)
  → Store.addIndicator()
    → 从注册的模板实例化 IndicatorImp
    → 通过 TaskScheduler 运行 calc(dataList, indicator)
    → TaskScheduler 完成 → chart.layout()
      → pane.update() → indicatorWidget.updateMain()
        → IndicatorView.draw(ctx)
          → 遍历可见范围，将值转换为像素坐标
          → 对每个图形：创建 Figure 对象（线/矩形/圆）
          → 在 Canvas 上绘制
```

### 8.3 指标显示位置

指标可以放置在三个位置：
- **蜡烛图窗格（叠加模式）：** 在主蜡烛图窗格内渲染，共享其 Y 轴。
- **蜡烛图窗格（堆叠模式）：** 在同一窗格内渲染在蜡烛图下方。
- **独立指标窗格：** 在自己的窗格中，拥有独立的 Y 轴。

## 9. 覆盖层系统（绘图工具）

覆盖层是用户在图表上绘制的标注（线、形状、文本）。

### 9.1 覆盖层状态机

每个覆盖层有一个绘制状态机：
```
onDrawStart → onDrawing → onDrawEnd（已完成）
                     ↘ onDrawEnd（已取消，如果未完成）
```

- `totalStep`：完成覆盖层所需的点击/拖拽操作次数。
- `currentStep`：跟踪进度步骤。
- `mode`：`normal` | `weak_magnet` | `strong_magnet`（吸附到 OHLC 数值）。

### 9.2 覆盖层图形

每个覆盖层定义三种图形：
- `createPointFigures`：主图表图形（实际绘制的图形）。
- `createXAxisFigures`：在 X 轴上的投影。
- `createYAxisFigures`：在 Y 轴上的投影。

图形基于坐标（时间戳 + 数值，而非像素），因此在缩放/滚动时可以保持不变。

### 9.3 内置覆盖层

| 覆盖层 | 步骤数 | 描述 |
|--------|--------|------|
| `segment` | 2 | 两点之间的线段 |
| `straightLine` | 2 | 通过两点的无限直线 |
| `rayLine` | 2 | 从第一点经过第二点的射线 |
| `horizontalSegment` | 2 | 水平线段 |
| `horizontalStraightLine` | 1 | 某个价格的水平直线 |
| `horizontalRayLine` | 1 | 水平射线 |
| `verticalSegment/StraightLine/RayLine` | 1-2 | 垂直对应版本 |
| `fibonacciLine` | 2 | 斐波那契回撤位 |
| `priceChannelLine` | 2-3 | 平行价格通道 |
| `parallelStraightLine` | 3 | 平行于已有直线的平行线 |
| `priceLine` | 1 | 价格标签线 |
| `simpleAnnotation` | 1 | 文本标注 |
| `simpleTag` | 1 | 标签标记 |

## 10. 蜡烛图类型

由 `styles.candle.type` 控制：

| 类型 | 描述 |
|------|------|
| `candle_solid` | 实心柱体，细影线 |
| `candle_stroke` | 空心柱体（仅描边） |
| `candle_up_stroke` | 上涨空心，下跌实心 |
| `candle_down_stroke` | 上涨实心，下跌空心 |
| `ohlc` | 开/高/低/收 刻度标记 |
| `area` | 面积/折线图 |

颜色逻辑比较收盘价与开盘价（同一根 K 线）或前一收盘价，然后选择上涨/下跌/平盘颜色。

## 11. 事件通信模式

有两种独立的通知机制：

### A. DOM 事件链（Eventful — 内部使用）
- `Eventful` 基类支持 `registerEvent()`、`addChild()`、`dispatchEvent()`。
- 使用责任链模式：先分发给子节点（最新的优先），再分发给自己。如果有任何处理器返回 `true`，事件即被消费。
- 层次结构：`Widget → Views → Figures`。事件从图形冒泡到视图再到控件。

### B. Action 系统（发布/订阅 — 外部使用）
- `Action` 是一个简单的回调列表：`subscribe(cb)`、`unsubscribe(cb)`、`execute(data)`。
- Store 拥有 `Map<ActionType, Action>`，Chart 暴露 `subscribeAction`/`unsubscribeAction`。
- Action 类型：`onZoom`、`onScroll`、`onVisibleRangeChange`、`onCrosshairChange`、`onCandleBarClick`、`onPaneDrag` 等。

### C. Store → Chart（直接调用）
- Store 持有对 `Chart` 的引用，直接调用 `this._chart.layout(...)` 或 `this._chart.updatePane(...)`。内部更新不使用事件总线。

## 12. 数据流总览图

```
                    ┌──────────────┐
                    │  DataLoader  │ (外部)
                    └──────┬───────┘
                           │ getBars()
                           ▼
┌──────────┐     ┌─────────────────┐     ┌──────────────┐
│  Event   │────▶│     Store       │────▶│   Actions    │ (外部回调)
│ (输入)   │     │ (状态、数据)    │     │ (发布/订阅)  │
└──────────┘     └────────┬────────┘     └──────────────┘
                          │ layout() / updatePane()
                          ▼
                   ┌──────────────┐
                   │    Chart     │
                   │  (编排器)    │
                   └──────┬───────┘
                          │
            ┌─────────────┼─────────────┐
            ▼             ▼             ▼
      ┌──────────┐ ┌──────────┐ ┌──────────┐
      │CandlePane│ │Indicator │ │ XAxisPane│
      │          │ │  Pane    │ │          │
      └────┬─────┘ └────┬─────┘ └────┬─────┘
           │             │            │
           ▼             ▼            ▼
      ┌──────────┐ ┌──────────┐ ┌──────────┐
      │ Candle   │ │Indicator │ │ XAxis    │
      │ Widget   │ │ Widget   │ │ Widget   │
      └────┬─────┘ └────┬─────┘ └────┬─────┘
           │             │            │
           ▼             ▼            ▼
      ┌──────────────────────────────────┐
      │           Views（视图）          │
      │  (CandleBar、Indicator、Grid、   │
      │   Crosshair、Overlay、Axis 等)   │
      └──────────────┬───────────────────┘
                     │
                     ▼
              ┌──────────────┐
              │    Canvas    │
              │  (2D 上下文) │
              └──────────────┘
```
