import { Injectable } from '@nestjs/common'

import { ILoggerAdapter } from '@/infra/logger'
import { ISecretsAdapter } from '@/infra/secrets'
import { IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'

import { IWebhookDispatcherAdapter, IWebhookHandler } from './adapter'
import { WebhookDispatchResult, WebhookReceivedInput, WebhookRegisterOptions } from './types'

@Injectable()
export class WebhookService implements IWebhookDispatcherAdapter {
  private readonly handlers = new Map<string, IWebhookHandler>()
  private readonly handlerAllowedIps = new Map<string, string[]>()

  constructor(
    private readonly secrets: ISecretsAdapter,
    private readonly event: IEventAdapter,
    private readonly logger: ILoggerAdapter
  ) {}

  registerHandler(source: string, handler: IWebhookHandler, options?: WebhookRegisterOptions): void {
    const normalizedSource = this.normalizeSource(source)
    if (!normalizedSource) {
      throw new ApiBadRequestException('Webhook source cannot be empty')
    }

    this.handlers.set(normalizedSource, handler)
    if (options?.allowedIps && options.allowedIps.length > 0) {
      this.handlerAllowedIps.set(normalizedSource, options.allowedIps)
    }

    this.logger.info({
      message: `Registered webhook handler for source "${normalizedSource}"`,
      obj: { source: normalizedSource, handler: handler.constructor.name }
    })
  }

  hasHandler(source: string): boolean {
    return this.handlers.has(this.normalizeSource(source))
  }

  getAllowedIps(source: string): string[] {
    const normalizedSource = this.normalizeSource(source)
    const sourceEnvMap = new Map<string, string[]>(Object.entries(this.secrets.WEBHOOK.SOURCE_ALLOWED_IPS))
    const envSourceIps = sourceEnvMap.get(normalizedSource) ?? []
    const handlerIps = this.handlerAllowedIps.get(normalizedSource) ?? []
    const globalIps = this.secrets.WEBHOOK.ALLOWED_IPS ?? []

    return Array.from(new Set([...globalIps, ...envSourceIps, ...handlerIps]))
  }

  async dispatch(input: WebhookReceivedInput): Promise<WebhookDispatchResult> {
    const normalizedSource = this.normalizeSource(input.source)
    const handler = this.handlers.get(normalizedSource)

    if (!handler) {
      throw new ApiNotFoundException(`No webhook handler registered for source: ${normalizedSource}`)
    }

    const normalizedInput: WebhookReceivedInput = {
      ...input,
      source: normalizedSource
    }

    const data = await handler.handle(normalizedInput)

    this.event.emit<WebhookReceivedInput>(EventNameEnum.WEBHOOK_RECEIVED, normalizedInput)

    return {
      received: true,
      source: normalizedSource,
      handledBy: handler.constructor.name,
      data
    }
  }

  private normalizeSource(source: string): string {
    return source.trim().toLowerCase()
  }
}
