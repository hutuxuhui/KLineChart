/**
 * 库开发监听构建脚本
 * 使用 rollup.watch 监听 src/ 变化，自动重编译 ESM 输出
 */
import { styleText } from 'node:util'
import { watch } from 'rollup'

import { createInputConfig, createOutputConfig, version } from './build/config.js'
import { resolvePath } from './utils.js'

const input = resolvePath('index.ts', resolvePath('src'))
const fileName = 'index.esm.js'

console.log(styleText('cyan', `🔧 KLineChart v${version} — 开发监听模式已启动`))
console.log(styleText('dim', `   监听目录: src/`))
console.log(styleText('dim', `   输出文件: dist/${fileName}\n`))

const watcher = watch({
  ...createInputConfig({ input }),
  output: createOutputConfig({
    fileName,
    format: 'esm'
  }),
  watch: {
    include: 'src/**'
  }
})

watcher.on('event', (event) => {
  const now = new Date().toLocaleTimeString()
  if (event.code === 'START') {
    console.log(styleText('dim', `[${now}] 构建中...`))
  } else if (event.code === 'BUNDLE_END') {
    console.log(styleText('green', `[${now}] ✔ 构建完成 (${(event.duration / 1000).toFixed(2)}s)`))
  } else if (event.code === 'ERROR') {
    console.log(styleText('red', `[${now}] ✖ ${event.error.message}`))
  }
})

process.on('SIGINT', () => {
  watcher.close()
  process.exit(0)
})
