export type WebhookReceivedInput = {
  source: string
  rawBody: Buffer | string
  payload: Record<string, unknown>
  headers: Record<string, string | string[] | undefined>
  clientIp?: string
}

export type WebhookDispatchResult = {
  received: boolean
  source: string
  handledBy?: string
  data?: unknown
}

export type WebhookRegisterOptions = {
  allowedIps?: string[]
}
