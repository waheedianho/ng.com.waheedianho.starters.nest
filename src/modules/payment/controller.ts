import { Controller, Get, HttpCode, Post, Req, Version } from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags
} from '@nestjs/swagger'
import { z } from 'zod'

import { PaymentEntity, PaymentEntitySchema } from '@/core/payment/entity/payment'
import { PaymentGetByIdInput, PaymentGetByIdOutput } from '@/core/payment/use-cases/payment-get-by-id'
import {
  PaymentInitializeInput,
  PaymentInitializeOutput,
  PaymentInitializeSchema
} from '@/core/payment/use-cases/payment-initialize'
import { PaymentListInput, PaymentListOutput } from '@/core/payment/use-cases/payment-list'
import { PaymentVerifyInput, PaymentVerifyOutput } from '@/core/payment/use-cases/payment-verify'
import { PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment/types'
import { Permission, ResponseMessage } from '@/utils/decorators'
import { ApiErrors, ApiPaginatedResponse, ApiResourceId, apiResponseSchema, openApiSchema } from '@/utils/openapi'
import { ApiRequest } from '@/utils/request'
import { SearchHttpSchema } from '@/utils/search'
import { SortHttpSchema } from '@/utils/sort'

import {
  IPaymentGetByIdAdapter,
  IPaymentInitializeAdapter,
  IPaymentListAdapter,
  IPaymentVerifyAdapter
} from './adapter'

const paymentSchema = apiResponseSchema(PaymentEntitySchema)
const initializePaymentResponseSchema = apiResponseSchema(
  z.object({
    id: z.string().uuid(),
    reference: z.string(),
    provider: z.nativeEnum(PaymentProviderEnum),
    providerReference: z.string(),
    status: z.nativeEnum(PaymentStatusEnum),
    checkoutUrl: z.string().optional(),
    clientSecret: z.string().optional(),
    amount: z.number().int(),
    currency: z.string()
  })
)

@ApiTags('Payments')
@ApiBearerAuth()
@ApiErrors(401, 403)
@Controller('payments')
export class PaymentController {
  constructor(
    private readonly initializeUsecase: IPaymentInitializeAdapter,
    private readonly verifyUsecase: IPaymentVerifyAdapter,
    private readonly getByIdUsecase: IPaymentGetByIdAdapter,
    private readonly listUsecase: IPaymentListAdapter
  ) {}

  @ApiOperation({ summary: 'Initialize a payment with the configured or specified provider' })
  @ApiBody({ schema: openApiSchema(PaymentInitializeSchema) })
  @ApiCreatedResponse({ schema: initializePaymentResponseSchema })
  @ApiErrors(400, 409)
  @Post('initialize')
  @Version('1')
  @Permission('payment:create')
  @HttpCode(201)
  @ResponseMessage('Payment initialized successfully')
  async initialize(@Req() { body, user, tracing }: ApiRequest): Promise<PaymentInitializeOutput> {
    return await this.initializeUsecase.execute(body as PaymentInitializeInput, { user, tracing })
  }

  @ApiOperation({ summary: 'Verify payment status against its payment provider' })
  @ApiParam({ name: 'reference', schema: { type: 'string' } })
  @ApiOkResponse({ schema: paymentSchema })
  @ApiErrors(400, 404)
  @Post(':reference/verify')
  @Version('1')
  @Permission('payment:verify')
  @HttpCode(200)
  @ResponseMessage('Payment verified successfully')
  async verify(@Req() { params, user, tracing }: ApiRequest): Promise<PaymentVerifyOutput> {
    const payment = await this.verifyUsecase.execute({ reference: params.reference } as PaymentVerifyInput, {
      user,
      tracing
    })
    return this.sanitizePayment(payment)
  }

  @ApiOperation({ summary: 'List payments' })
  @ApiPaginatedResponse(PaymentEntitySchema)
  @Get()
  @Version('1')
  @Permission('payment:list')
  async list(@Req() { query, user, tracing }: ApiRequest): Promise<PaymentListOutput> {
    const input: PaymentListInput = {
      sort: SortHttpSchema.parse(query.sort),
      search: SearchHttpSchema.parse(query.search),
      limit: Number(query.limit),
      page: Number(query.page)
    }

    const result = await this.listUsecase.execute(input, { user, tracing })
    return {
      ...result,
      docs: result.docs.map((doc) => this.sanitizePayment(doc))
    }
  }

  @ApiOperation({ summary: 'Get payment by id' })
  @ApiResourceId()
  @ApiOkResponse({ schema: paymentSchema })
  @ApiErrors(400, 404)
  @Get(':id')
  @Version('1')
  @Permission('payment:getbyid')
  async getById(@Req() { params, user, tracing }: ApiRequest): Promise<PaymentGetByIdOutput> {
    const payment = await this.getByIdUsecase.execute(params as PaymentGetByIdInput, { user, tracing })
    return this.sanitizePayment(payment)
  }

  private sanitizePayment(payment: PaymentEntity): PaymentEntity {
    const sanitized = { ...payment }
    delete sanitized.providerResponse
    return sanitized as PaymentEntity
  }
}
