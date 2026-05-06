<div align="center">
  <a href="https://github.com/hutuxuhui/KLineChart">
    <img src="https://klinecharts.com/images/logo.svg?hash=89987fs7789" height="100"/>
  </a>
</div>
<h1 align="center">klinecharts-ext</h1>

<br/>

<p align="center">基于 <a href="https://github.com/liihuu/KLineChart">KLineChart</a> 的扩展版本，新增双 Y 轴、成交额指标、集合竞价可视化等功能。</p>
<div align="center">

[![GitHub Workflow Status (with branch)](https://img.shields.io/github/actions/workflow/status/hutuxuhui/KLineChart/build.yml?logo=github)](https://github.com/hutuxuhui/KLineChart/actions/workflows/build.yml)
[![Version](https://badgen.net/npm/v/klinecharts-ext)](https://www.npmjs.com/package/klinecharts-ext)
[![Typescript](https://badgen.net/npm/types/klinecharts)](types/index.d.ts)
[![LICENSE](https://badgen.net/github/license/hutuxuhui/KLineChart)](LICENSE)
</div>

## ✨ Features
- 📦 **Out of the box:** Simple and fast integration, basically zero cost to get started.
- 🚀 **Lightweight and smooth:** Zero dependencies, only 40k under gzip compression.
- 💪 **Powerful functions:** Built-in multiple indicators and line drawing models.
- 🎨 **Highly scalable:** With rich style configuration and API, the function can be extended as you like.
- 📱 **Mobile:** Support mobile, one chart, handle multiple terminals.
- 🛡 **Typescript development:** Provide complete type definition files.
- 📊 **Dual Y-axis:** Support left price + right percentage display.
- 💰 **AMOUNT indicator:** Built-in turnover indicator.
- 📈 **Call Auction:** Support pre-market and after-market auction visualization.

## 📦 Install
### Using npm
```bash
npm install klinecharts-ext --save
```

### Using yarn
```bash
yarn add klinecharts-ext
```

### CDNs
#### [unpkg](https://unpkg.com)
```html
<script type="text/javascript" src="https://unpkg.com/klinecharts-ext/dist/umd/klinecharts-ext.min.js"></script>
```

#### [jsDelivr](https://cdn.jsdelivr.net)
```html
<script type="text/javascript" src="https://cdn.jsdelivr.net/npm/klinecharts-ext/dist/umd/klinecharts-ext.min.js"></script>
```

## 🛠️ Build
Execute command in root directory. [Node.js](https://nodejs.org) is required.
```bash
# Install the dependencies
npm install

# Build files
npm run build
```
The generated files are in the dist folder.

## ©️ License
klinecharts-ext is available under the Apache License V2.
