import { Module } from '@nestjs/common'

import { IUserRepository } from '@/core/user/repository/user'
import { LoginUsecase } from '@/core/user/use-cases/user-login'
import { LoginResendOtpUsecase } from '@/core/user/use-cases/user-login-resend-otp'
import { LoginVerifyOtpUsecase } from '@/core/user/use-cases/user-login-verify-otp'
import { RefreshTokenUsecase } from '@/core/user/use-cases/user-refresh-token'
import { ICacheAdapter } from '@/infra/cache'
import { RedisCacheModule } from '@/infra/cache/redis'
import { HttpModule } from '@/infra/http'
import { SecretsModule } from '@/infra/secrets'
import { EventLibModule, IEventAdapter } from '@/libs/event'
import { ITokenAdapter, TokenLibModule } from '@/libs/token'

import { UserModule } from '../user/module'
import { ILoginAdapter, ILoginResendOtpAdapter, ILoginVerifyOtpAdapter, IRefreshTokenAdapter } from './adapter'
import { LoginController } from './controller'

@Module({
  imports: [TokenLibModule, UserModule, SecretsModule, HttpModule, RedisCacheModule, EventLibModule],
  controllers: [LoginController],
  providers: [
    {
      provide: ILoginAdapter,
      useFactory: (repository: IUserRepository, cache: ICacheAdapter, event: IEventAdapter) => {
        return new LoginUsecase(repository, cache, event)
      },
      inject: [IUserRepository, ICacheAdapter, IEventAdapter]
    },
    {
      provide: ILoginVerifyOtpAdapter,
      useFactory: (repository: IUserRepository, tokenService: ITokenAdapter, cache: ICacheAdapter) => {
        return new LoginVerifyOtpUsecase(repository, tokenService, cache)
      },
      inject: [IUserRepository, ITokenAdapter, ICacheAdapter]
    },
    {
      provide: ILoginResendOtpAdapter,
      useFactory: (repository: IUserRepository, cache: ICacheAdapter, event: IEventAdapter) => {
        return new LoginResendOtpUsecase(repository, cache, event)
      },
      inject: [IUserRepository, ICacheAdapter, IEventAdapter]
    },
    {
      provide: IRefreshTokenAdapter,
      useFactory: (repository: IUserRepository, tokenService: ITokenAdapter) => {
        return new RefreshTokenUsecase(repository, tokenService)
      },
      inject: [IUserRepository, ITokenAdapter]
    }
  ]
})
export class LoginModule {}
