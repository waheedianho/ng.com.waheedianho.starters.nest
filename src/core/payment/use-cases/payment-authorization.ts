import { RoleEnum } from '@/core/role/entity/role'
import { IUserRepository } from '@/core/user/repository/user'
import { ApiForbiddenException, ApiUnauthorizedException } from '@/utils/exception'
import { ApiTrancingInput } from '@/utils/request'

import { PaymentEntity } from '../entity/payment'

export async function isPaymentBackofficeUser(userId: string, userRepository?: IUserRepository): Promise<boolean> {
  if (!userRepository) {
    return false
  }

  const user = await userRepository.findOneWithRelation({ id: userId }, { roles: true })
  return Boolean(user?.roles?.some((role) => role.name === RoleEnum.BACKOFFICE))
}

export async function assertPaymentAccess(
  payment: PaymentEntity,
  trace?: Partial<ApiTrancingInput>,
  userRepository?: IUserRepository
): Promise<void> {
  if (!trace || !('user' in trace)) {
    return
  }

  if (!trace.user?.id) {
    throw new ApiUnauthorizedException('Authentication required to access payment')
  }

  if (payment.userId === trace.user.id) {
    return
  }

  if (await isPaymentBackofficeUser(trace.user.id, userRepository)) {
    return
  }

  throw new ApiForbiddenException('You do not have permission to access this payment')
}

export async function scopePaymentListInput<T extends { search?: Record<string, unknown> | null }>(
  input: T,
  trace?: Partial<ApiTrancingInput>,
  userRepository?: IUserRepository
): Promise<T> {
  if (!trace || !('user' in trace)) {
    return input
  }

  if (!trace.user?.id) {
    throw new ApiUnauthorizedException('Authentication required to list payments')
  }

  if (await isPaymentBackofficeUser(trace.user.id, userRepository)) {
    return input
  }

  return {
    ...input,
    search: {
      ...(input.search ?? {}),
      userId: trace.user.id
    }
  }
}
