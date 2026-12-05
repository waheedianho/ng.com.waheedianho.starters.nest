export enum PaymentProviderEnum {
  STRIPE = 'stripe',
  PAYSTACK = 'paystack',
  MOCK = 'mock'
}

export enum PaymentStatusEnum {
  PENDING = 'pending',
  PROCESSING = 'processing',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  CANCELED = 'canceled'
}

export type PaymentMetadataValue = string | number | boolean

export type PaymentMetadata = Record<string, PaymentMetadataValue>

export type PaymentGatewayInitializeInput = {
  reference: string
  amount: number
  currency: string
  customerEmail: string
  description?: string
  callbackUrl?: string
  cancelUrl?: string
  metadata?: PaymentMetadata
}

export type PaymentGatewayInitializeOutput = {
  provider: PaymentProviderEnum
  providerReference: string
  status: PaymentStatusEnum
  checkoutUrl?: string
  clientSecret?: string
  rawResponse?: Record<string, unknown>
}

export type PaymentGatewayVerifyInput = {
  providerReference: string
  reference?: string
}

export type PaymentGatewayVerifyOutput = {
  provider: PaymentProviderEnum
  providerReference: string
  reference?: string
  status: PaymentStatusEnum
  amount?: number
  currency?: string
  paidAt?: Date
  rawResponse?: Record<string, unknown>
}

export type PaymentGatewayWebhookInput = {
  rawBody: Buffer | string
  signature?: string
  payload: Record<string, unknown>
}

export type PaymentGatewayWebhookOutput = {
  provider: PaymentProviderEnum
  eventType: string
  providerReference: string
  reference?: string
  status: PaymentStatusEnum
  ignored?: boolean
  amount?: number
  currency?: string
  paidAt?: Date
  rawEvent: Record<string, unknown>
}
