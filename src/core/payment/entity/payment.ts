import { PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment/types'
import { BaseEntity } from '@/utils/entity'
import { ApiUnprocessableEntityException } from '@/utils/exception'
import { Infer, InputValidator } from '@/utils/validator'

export const HttpUrlSchema = InputValidator.string()
  .url()
  .refine((value) => {
    try {
      const parsed = new URL(value)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch {
      return false
    }
  }, 'URL must use http:// or https://')

const ID = InputValidator.uuid()
const Reference = InputValidator.string().trim().min(3).max(128)
const Provider = InputValidator.enum(PaymentProviderEnum)
const ProviderReference = InputValidator.string().nullish()
const Amount = InputValidator.number().int().positive()
const Currency = InputValidator.string()
  .trim()
  .length(3)
  .transform((value) => value.toUpperCase())
const Status = InputValidator.enum(PaymentStatusEnum)
const CustomerEmail = InputValidator.email()
const UserId = InputValidator.uuid().nullish()
const Description = InputValidator.string().trim().max(500).nullish()
const CheckoutUrl = HttpUrlSchema.nullish()
const CallbackUrl = HttpUrlSchema.nullish()
const Metadata = InputValidator.record(
  InputValidator.string(),
  InputValidator.union([InputValidator.string(), InputValidator.number(), InputValidator.boolean()])
).nullish()
const ProviderResponse = InputValidator.record(InputValidator.string(), InputValidator.unknown()).nullish()
const PaidAt = InputValidator.date().nullish()
const CreatedAt = InputValidator.date().nullish()
const UpdatedAt = InputValidator.date().nullish()
const DeletedAt = InputValidator.date().nullish()

export const PaymentEntitySchema = InputValidator.object({
  id: ID,
  reference: Reference,
  provider: Provider,
  providerReference: ProviderReference,
  amount: Amount,
  currency: Currency,
  status: Status,
  customerEmail: CustomerEmail,
  userId: UserId,
  description: Description,
  checkoutUrl: CheckoutUrl,
  callbackUrl: CallbackUrl,
  metadata: Metadata,
  providerResponse: ProviderResponse,
  paidAt: PaidAt,
  createdAt: CreatedAt,
  updatedAt: UpdatedAt,
  deletedAt: DeletedAt
})

type Payment = Infer<typeof PaymentEntitySchema>

export class PaymentEntity extends BaseEntity<PaymentEntity>() {
  reference!: Payment['reference']

  provider!: Payment['provider']

  providerReference?: Payment['providerReference']

  amount!: Payment['amount']

  currency!: Payment['currency']

  status!: Payment['status']

  customerEmail!: Payment['customerEmail']

  userId?: Payment['userId']

  description?: Payment['description']

  checkoutUrl?: Payment['checkoutUrl']

  callbackUrl?: Payment['callbackUrl']

  metadata?: Payment['metadata']

  providerResponse?: Payment['providerResponse']

  paidAt?: Payment['paidAt']

  constructor(entity: Payment) {
    super(PaymentEntitySchema)
    this.validate(entity)
    this.ensureID()
  }

  /** Ensures provider-reported totals match the stored payment before persisting a terminal state. */
  assertMatchesProviderTotals(reportedAmount?: number, reportedCurrency?: string, requireTotals = false): void {
    if (requireTotals && reportedAmount === undefined) {
      throw new ApiUnprocessableEntityException(`Missing reported payment amount for ${this.reference}`)
    }

    if (requireTotals && !reportedCurrency) {
      throw new ApiUnprocessableEntityException(`Missing reported payment currency for ${this.reference}`)
    }

    if (reportedAmount !== undefined && reportedAmount !== this.amount) {
      throw new ApiUnprocessableEntityException(
        `Payment amount mismatch for ${this.reference}: expected ${this.amount}, received ${reportedAmount}`
      )
    }

    if (reportedCurrency !== undefined && reportedCurrency.toUpperCase() !== this.currency.toUpperCase()) {
      throw new ApiUnprocessableEntityException(
        `Payment currency mismatch for ${this.reference}: expected ${this.currency}, received ${reportedCurrency.toUpperCase()}`
      )
    }
  }
}
