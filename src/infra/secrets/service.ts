import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { PaymentProviderEnum } from '../payment/types'
import { ISecretsAdapter } from './adapter'
import { EnvEnum, isMongoEnabled } from './types'

const parseCommaSeparatedList = (value?: string): string[] => {
  if (!value) return []
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

const parseBoolean = (value: string | undefined, defaultValue: boolean): boolean => {
  if (value === undefined || value === '') return defaultValue
  return value.trim().toLowerCase() === 'true'
}

@Injectable()
export class SecretsService implements ISecretsAdapter {
  constructor(private readonly config: ConfigService) {}

  TIMEOUT = this.config.get<number>('TIMEOUT') as number

  IS_LOCAL = this.config.get<EnvEnum>('NODE_ENV') === EnvEnum.LOCAL

  IS_PRODUCTION = this.config.get<EnvEnum>('NODE_ENV') === EnvEnum.PRD

  ENV = this.config.get<EnvEnum>('NODE_ENV') as string

  PORT = this.config.get<number>('PORT') as number

  HOST = this.config.get('HOST')

  LOG_LEVEL = this.config.get('LOG_LEVEL')

  DATE_FORMAT = this.config.get('DATE_FORMAT')

  TZ = this.config.get('TZ')

  REDIS_URL = this.config.get('REDIS_URL')

  MONGO = isMongoEnabled(this.config.get<string>('ENABLE_MONGO'))
    ? {
        MONGO_URL: this.config.get('MONGO_URL'),
        MONGO_DATABASE: this.config.get('MONGO_DATABASE'),
        MONGO_EXPRESS_URL: this.config.get('MONGO_EXPRESS_URL') || undefined
      }
    : undefined

  EMAIL = {
    HOST: this.config.get('EMAIL_HOST'),
    PORT: Number(this.config.get('EMAIL_PORT')),
    USER: this.config.get('EMAIL_USER'),
    PASS: this.config.get('EMAIL_PASS'),
    FROM: this.config.get('EMAIL_FROM'),
    FROM_NAME: this.config.get('EMAIL_FROM_NAME') || 'NestJS Starter'
  }

  POSTGRES = {
    POSTGRES_URL: `postgresql://${this.config.get('POSTGRES_USER')}:${this.config.get(
      'POSTGRES_PASSWORD'
    )}@${this.config.get('POSTGRES_HOST')}:${this.config.get('POSTGRES_PORT')}/${this.config.get('POSTGRES_DATABASE')}`,
    POSTGRES_PGADMIN_URL: this.config.get('PGADMIN_URL')
  }

  ZIPKIN_URL = this.config.get('ZIPKIN_URL')

  PROMETHUES_URL = this.config.get('PROMETHUES_URL')

  GRAFANA_URL = this.config.get('GRAFANA_URL')

  TOKEN_EXPIRATION = this.config.get<number | string>('TOKEN_EXPIRATION') as string
  REFRESH_TOKEN_EXPIRATION = this.config.get<number | string>('REFRESH_TOKEN_EXPIRATION') as string

  JWT_SECRET_KEY = this.config.get('JWT_SECRET_KEY')

  AUTH = {
    GOOGLE: {
      CLIENT_ID: this.config.get('GOOGLE_CLIENT_ID'),
      CLIENT_SECRET: this.config.get('GOOGLE_CLIENT_SECRET'),
      REDIRECT_URL: this.config.get('GOOGLE_REDIRECT_URI')
    }
  }

  PAYMENT = {
    PROVIDER: (this.config.get<string>('PAYMENT_PROVIDER') || PaymentProviderEnum.MOCK) as PaymentProviderEnum,
    DEFAULT_CURRENCY: (this.config.get<string>('PAYMENT_DEFAULT_CURRENCY') || 'USD').toUpperCase(),
    STRIPE: {
      SECRET_KEY: this.config.get<string>('STRIPE_SECRET_KEY') || undefined,
      WEBHOOK_SECRET: this.config.get<string>('STRIPE_WEBHOOK_SECRET') || undefined,
      BASE_URL: this.config.get<string>('STRIPE_BASE_URL') || 'https://api.stripe.com'
    },
    PAYSTACK: {
      SECRET_KEY: this.config.get<string>('PAYSTACK_SECRET_KEY') || undefined,
      BASE_URL: this.config.get<string>('PAYSTACK_BASE_URL') || 'https://api.paystack.co'
    }
  }

  WEBHOOK = {
    IP_WHITELIST_ENABLED: parseBoolean(this.config.get<string>('WEBHOOK_IP_WHITELIST_ENABLED'), true),
    TRUST_PROXY: parseBoolean(this.config.get<string>('WEBHOOK_TRUST_PROXY'), false),
    ALLOWED_IPS: parseCommaSeparatedList(this.config.get<string>('WEBHOOK_ALLOWED_IPS')),
    SOURCE_ALLOWED_IPS: {
      stripe: parseCommaSeparatedList(this.config.get<string>('STRIPE_WEBHOOK_ALLOWED_IPS')),
      paystack: parseCommaSeparatedList(this.config.get<string>('PAYSTACK_WEBHOOK_ALLOWED_IPS'))
    }
  }
}
