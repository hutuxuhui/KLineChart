import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'KLineChart 调试示例',
  description: 'KLineChart Next.js 本地调试项目'
}

export default function RootLayout ({
  children
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang='zh-CN'>
      <body>{children}</body>
    </html>
  )
}
