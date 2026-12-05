import { PaymentGetByIdInput, PaymentGetByIdOutput } from '@/core/payment/use-cases/payment-get-by-id'
import { PaymentInitializeInput, PaymentInitializeOutput } from '@/core/payment/use-cases/payment-initialize'
import { PaymentListInput, PaymentListOutput } from '@/core/payment/use-cases/payment-list'
import { PaymentVerifyInput, PaymentVerifyOutput } from '@/core/payment/use-cases/payment-verify'
import { PaymentWebhookInput, PaymentWebhookOutput } from '@/core/payment/use-cases/payment-webhook'
import { ApiTrancingInput } from '@/utils/request'
import { IUsecase } from '@/utils/usecase'

export abstract class IPaymentInitializeAdapter implements IUsecase {
  abstract execute(input: PaymentInitializeInput, trace?: Partial<ApiTrancingInput>): Promise<PaymentInitializeOutput>
}

export abstract class IPaymentVerifyAdapter implements IUsecase {
  abstract execute(input: PaymentVerifyInput, trace?: Partial<ApiTrancingInput>): Promise<PaymentVerifyOutput>
}

export abstract class IPaymentWebhookAdapter implements IUsecase {
  abstract execute(input: PaymentWebhookInput): Promise<PaymentWebhookOutput>
}

export abstract class IPaymentGetByIdAdapter implements IUsecase {
  abstract execute(input: PaymentGetByIdInput, trace?: Partial<ApiTrancingInput>): Promise<PaymentGetByIdOutput>
}

export abstract class IPaymentListAdapter implements IUsecase {
  abstract execute(input: PaymentListInput, trace?: Partial<ApiTrancingInput>): Promise<PaymentListOutput>
}
