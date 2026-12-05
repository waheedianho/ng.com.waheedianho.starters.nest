import { RoleEnum } from '@/core/role/entity/role'
import { IUserRepository } from '@/core/user/repository/user'
import { PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment'
import { ApiForbiddenException } from '@/utils/exception'
import { TestUtils } from '@/utils/test/util'

import { PaymentEntity } from '../../entity/payment'
import { IPaymentRepository } from '../../repository/payment'
import { PaymentGetByIdUsecase } from '../payment-get-by-id'
import { PaymentListUsecase } from '../payment-list'

describe('PaymentGetByIdUsecase & PaymentListUsecase access control', () => {
  const ownerId = '11111111-1111-4111-8111-111111111111'
  const otherId = '22222222-2222-4222-8222-222222222222'

  let paymentRepository: jest.Mocked<IPaymentRepository>
  let userRepository: jest.Mocked<IUserRepository>
  let getByIdUsecase: PaymentGetByIdUsecase
  let listUsecase: PaymentListUsecase

  beforeEach(() => {
    paymentRepository = {
      findById: jest.fn(),
      paginate: jest.fn().mockResolvedValue({ docs: [], total: 0, page: 1, limit: 10 })
    } as unknown as jest.Mocked<IPaymentRepository>

    userRepository = {
      findOneWithRelation: jest.fn()
    } as unknown as jest.Mocked<IUserRepository>

    getByIdUsecase = new PaymentGetByIdUsecase(paymentRepository, userRepository)
    listUsecase = new PaymentListUsecase(paymentRepository, userRepository)
  })

  test('getById allows owner and BACKOFFICE, rejects other users', async () => {
    const paymentId = TestUtils.getMockUUID()
    const entity = new PaymentEntity({
      id: paymentId,
      reference: 'pay_owned_1',
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_1',
      amount: 1000,
      currency: 'USD',
      status: PaymentStatusEnum.PENDING,
      customerEmail: 'owner@example.com',
      userId: ownerId
    })
    paymentRepository.findById.mockResolvedValue(entity)

    const ownerResult = await getByIdUsecase.execute(
      { id: paymentId },
      { user: { id: ownerId, email: 'owner@example.com', name: 'Owner' } }
    )
    expect(ownerResult.id).toBe(paymentId)

    userRepository.findOneWithRelation.mockResolvedValue({
      id: otherId,
      roles: [{ name: RoleEnum.USER }]
    } as never)

    await expect(
      getByIdUsecase.execute({ id: paymentId }, { user: { id: otherId, email: 'other@example.com', name: 'Other' } })
    ).rejects.toThrow(ApiForbiddenException)

    userRepository.findOneWithRelation.mockResolvedValue({
      id: otherId,
      roles: [{ name: RoleEnum.BACKOFFICE }]
    } as never)

    const adminResult = await getByIdUsecase.execute(
      { id: paymentId },
      { user: { id: otherId, email: 'admin@example.com', name: 'Admin' } }
    )
    expect(adminResult.id).toBe(paymentId)
  })

  test('list scopes search.userId to caller unless caller has BACKOFFICE role', async () => {
    userRepository.findOneWithRelation.mockResolvedValue({
      id: ownerId,
      roles: [{ name: RoleEnum.USER }]
    } as never)

    await listUsecase.execute(
      { page: 1, limit: 10, search: { userId: otherId, status: PaymentStatusEnum.SUCCEEDED }, sort: {} },
      { user: { id: ownerId, email: 'owner@example.com', name: 'Owner' } }
    )

    expect(paymentRepository.paginate).toHaveBeenCalledWith(
      expect.objectContaining({
        search: expect.objectContaining({ userId: ownerId, status: PaymentStatusEnum.SUCCEEDED })
      })
    )

    userRepository.findOneWithRelation.mockResolvedValue({
      id: otherId,
      roles: [{ name: RoleEnum.BACKOFFICE }]
    } as never)

    await listUsecase.execute(
      { page: 1, limit: 10, search: { userId: ownerId }, sort: {} },
      { user: { id: otherId, email: 'admin@example.com', name: 'Admin' } }
    )

    expect(paymentRepository.paginate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        search: expect.objectContaining({ userId: ownerId })
      })
    )
  })
})
