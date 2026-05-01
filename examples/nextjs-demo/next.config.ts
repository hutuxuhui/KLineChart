import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // 让 Next.js 转译 workspace 链接的 klinecharts 库
  transpilePackages: ['klinecharts']
}

export default nextConfig
