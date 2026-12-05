import { Module } from '@nestjs/common'
import { ConfigModule, ConfigService } from '@nestjs/config'

import { ApiInternalServerException } from '@/utils/exception'
import { ZodInferSchema } from '@/utils/types'
import { InputValidator, ZodException, ZodExceptionIssue } from '@/utils/validator'

import { LogLevelEnum } from '../logger'
import { PaymentProviderEnum } from '../payment/types'
import { isSecureProviderBaseUrl } from '../payment/url'
import { ISecretsAdapter } from './adapter'
import { SecretsService } from './service'
import { EnvEnum } from './types'

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: ['.env']
    })
  ],
  providers: [
    {
      provide: ISecretsAdapter,
      useFactory: (config: ConfigService) => {
        const secret = new SecretsService(config)
        const paymentBaseUrlSchema = InputValidator.string()
          .url()
          .refine((url) => isSecureProviderBaseUrl(url, secret), {
            message: 'Payment provider BASE_URL must use https:// outside local and test environments'
          })

        const SecretsSchema = InputValidator.object<ZodInferSchema<ISecretsAdapter>>({
          ENV: InputValidator.enum(EnvEnum),
          TIMEOUT: InputValidator.number()
            .or(InputValidator.string())
            .transform((p) => Number(p)),
          HOST: InputValidator.string(),
          IS_LOCAL: InputValidator.boolean(),
          IS_PRODUCTION: InputValidator.boolean(),
          JWT_SECRET_KEY: InputValidator.string(),
          LOG_LEVEL: InputValidator.enum(LogLevelEnum),
          DATE_FORMAT: InputValidator.string(),
          TZ: InputValidator.string(),
          MONGO: InputValidator.object({
            MONGO_URL: InputValidator.string()
              .trim()
              .regex(/^mongodb(?:\+srv)?:\/\/.+/),
            MONGO_DATABASE: InputValidator.string().trim().min(1),
            MONGO_EXPRESS_URL: InputValidator.url().optional()
          }).optional(),
          POSTGRES: InputValidator.object({
            POSTGRES_URL: InputValidator.string().url(),
            POSTGRES_PGADMIN_URL: InputValidator.string().url()
          }),
          PORT: InputValidator.number()
            .or(InputValidator.string())
            .transform((p) => Number(p)),
          PROMETHUES_URL: InputValidator.string().url(),
          GRAFANA_URL: InputValidator.string().url(),
          REDIS_URL: InputValidator.string().url(),
          TOKEN_EXPIRATION: InputValidator.string().or(InputValidator.number()),
          REFRESH_TOKEN_EXPIRATION: InputValidator.string().or(InputValidator.number()),
          ZIPKIN_URL: InputValidator.string().url(),
          EMAIL: InputValidator.object({
            HOST: InputValidator.string(),
            PORT: InputValidator.number(),
            USER: InputValidator.string(),
            PASS: InputValidator.string(),
            FROM: InputValidator.string().email(),
            FROM_NAME: InputValidator.string()
          }),
          AUTH: InputValidator.object({
            GOOGLE: InputValidator.object({
              CLIENT_ID: InputValidator.string(),
              CLIENT_SECRET: InputValidator.string(),
              REDIRECT_URL: InputValidator.string().url()
            })
          }),
          PAYMENT: InputValidator.object({
            PROVIDER: InputValidator.enum(PaymentProviderEnum),
            DEFAULT_CURRENCY: InputValidator.string()
              .trim()
              .min(3)
              .max(3)
              .transform((v) => v.toUpperCase()),
            STRIPE: InputValidator.object({
              SECRET_KEY: InputValidator.string().optional(),
              WEBHOOK_SECRET: InputValidator.string().optional(),
              BASE_URL: paymentBaseUrlSchema
            }),
            PAYSTACK: InputValidator.object({
              SECRET_KEY: InputValidator.string().optional(),
              BASE_URL: paymentBaseUrlSchema
            })
          }).refine(
            (payment) =>
              payment.PROVIDER !== PaymentProviderEnum.MOCK || secret.IS_LOCAL || secret.ENV === EnvEnum.TEST,
            {
              path: ['PROVIDER'],
              message: 'Mock payment provider is only allowed in local and test environments'
            }
          ),
          WEBHOOK: InputValidator.object({
            IP_WHITELIST_ENABLED: InputValidator.boolean(),
            TRUST_PROXY: InputValidator.boolean(),
            ALLOWED_IPS: InputValidator.array(InputValidator.string()),
            SOURCE_ALLOWED_IPS: InputValidator.record(
              InputValidator.string(),
              InputValidator.array(InputValidator.string())
            )
          })
        })

        try {
          SecretsSchema.parse(secret)
        } catch (error) {
          const zodError = error as ZodException
          const message = zodError.issues
            .map((i: ZodExceptionIssue) => `${SecretsService.name}.${i.path.join('.')}: ${i.message}`)
            .join(',')
          throw new ApiInternalServerException(message)
        }

        return SecretsSchema.parse(secret)
      },
      inject: [ConfigService]
    }
  ],
  exports: [ISecretsAdapter]
})
export class SecretsModule {}
