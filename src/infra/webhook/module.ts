import { Module } from '@nestjs/common'

import { EventLibModule, IEventAdapter } from '@/libs/event'

import { ILoggerAdapter, LoggerModule } from '../logger'
import { ISecretsAdapter, SecretsModule } from '../secrets'
import { IWebhookDispatcherAdapter } from './adapter'
import { WebhookController } from './controller'
import { WebhookIpWhitelistGuard } from './ip-whitelist'
import { WebhookService } from './service'

@Module({
  imports: [SecretsModule, LoggerModule, EventLibModule],
  controllers: [WebhookController],
  providers: [
    {
      provide: IWebhookDispatcherAdapter,
      useFactory: (secrets: ISecretsAdapter, event: IEventAdapter, logger: ILoggerAdapter) =>
        new WebhookService(secrets, event, logger),
      inject: [ISecretsAdapter, IEventAdapter, ILoggerAdapter]
    },
    WebhookIpWhitelistGuard
  ],
  exports: [IWebhookDispatcherAdapter, WebhookIpWhitelistGuard]
})
export class WebhookModule {}
