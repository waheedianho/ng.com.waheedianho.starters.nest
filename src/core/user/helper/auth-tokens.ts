import { ITokenAdapter } from '@/libs/token'
import { UserRequest } from '@/utils/request'
import { InputValidator } from '@/utils/validator'

import { UserEntity } from '../entity/user'

export const AuthTokensResponseSchema = InputValidator.object({
  accessToken: InputValidator.string(),
  refreshToken: InputValidator.string(),
  roles: InputValidator.array(InputValidator.string())
})

export type AuthTokensOutput = {
  accessToken: string
  refreshToken: string
  roles: string[]
}

/** Issue access and refresh tokens along with the user's assigned roles. */
export const issueAuthTokens = (tokenService: ITokenAdapter, user: UserEntity): AuthTokensOutput => {
  const { token: accessToken } = tokenService.sign({
    email: user.email,
    name: user.name,
    id: user.id
  } as UserRequest)

  const { token: refreshToken } = tokenService.sign({ userId: user.id })
  const roles = (user.roles ?? []).map((el) => el.name)

  return {
    accessToken,
    refreshToken,
    roles
  }
}
