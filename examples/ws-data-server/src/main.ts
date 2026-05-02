import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'

async function bootstrap () {
  const app = await NestFactory.create(AppModule)
  app.enableCors({ origin: ['http://localhost:3000'] })
  await app.listen(3001)
  console.log('WS Data Server running on ws://localhost:3001')
}
void bootstrap()
