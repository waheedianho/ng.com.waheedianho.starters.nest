import { WebhookDispatchResult, WebhookReceivedInput, WebhookRegisterOptions } from './types'

export abstract class IWebhookHandler {
  abstract readonly source: string
  abstract handle(input: WebhookReceivedInput): Promise<unknown>
}

export abstract class IWebhookDispatcherAdapter {
  abstract registerHandler(source: string, handler: IWebhookHandler, options?: WebhookRegisterOptions): void
  abstract hasHandler(source: string): boolean
  abstract getAllowedIps(source: string): string[]
  abstract dispatch(input: WebhookReceivedInput): Promise<WebhookDispatchResult>
}
