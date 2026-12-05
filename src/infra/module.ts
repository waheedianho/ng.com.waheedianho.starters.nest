import { Module } from '@nestjs/common'

import { MemoryCacheModule } from './cache/memory'
import { RedisCacheModule } from './cache/redis'
import { MongoDatabaseModule } from './database/mongo'
import { PostgresDatabaseModule } from './database/postgres/module'
import { EmailModule } from './email'
import { HttpModule } from './http'
import { LoggerModule } from './logger'
import { PaymentInfraModule } from './payment'
import { SecretsModule } from './secrets'
import { WebhookModule } from './webhook'

@Module({
  imports: [
    SecretsModule,
    MongoDatabaseModule,
    PostgresDatabaseModule,
    LoggerModule,
    HttpModule,
    RedisCacheModule,
    MemoryCacheModule,
    EmailModule,
    PaymentInfraModule,
    WebhookModule
  ],
  exports: [
    SecretsModule,
    PostgresDatabaseModule,
    LoggerModule,
    HttpModule,
    RedisCacheModule,
    MemoryCacheModule,
    EmailModule,
    PaymentInfraModule,
    WebhookModule
  ]
})
export class InfraModule {}
