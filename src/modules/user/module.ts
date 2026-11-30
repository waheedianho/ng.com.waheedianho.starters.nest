import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common'
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm'
import { Repository } from 'typeorm'

import { IRoleRepository } from '@/core/role/repository/role'
import { UserEntity } from '@/core/user/entity/user'
import { IUserRepository } from '@/core/user/repository/user'
import { UserChangePasswordUsecase } from '@/core/user/use-cases/user-change-password'
import { UserCreateUsecase } from '@/core/user/use-cases/user-create'
import { UserDeleteUsecase } from '@/core/user/use-cases/user-delete'
import { UserGetByIdUsecase } from '@/core/user/use-cases/user-get-by-id'
import { UserListUsecase } from '@/core/user/use-cases/user-list'
import { UserRegisterUsecase } from '@/core/user/use-cases/user-register'
import { UserResendEmailVerificationUsecase } from '@/core/user/use-cases/user-resend-email-verification'
import { UserUpdateUsecase } from '@/core/user/use-cases/user-update'
import { UserVerifyEmailUsecase } from '@/core/user/use-cases/user-verify-email'
import { RedisCacheModule } from '@/infra/cache/redis'
import { EmailVerificationSchema } from '@/infra/database/postgres/schemas/email-verification'
import { UserSchema } from '@/infra/database/postgres/schemas/user'
import { ILoggerAdapter, LoggerModule } from '@/infra/logger'
import { SecretsModule } from '@/infra/secrets'
import { EventLibModule, IEventAdapter } from '@/libs/event'
import { ITokenAdapter, TokenLibModule } from '@/libs/token'
import { AuthenticationMiddleware } from '@/middlewares/middlewares'

import { RoleModule } from '../role/module'
import {
  IUserChangePasswordAdapter,
  IUserCreateAdapter,
  IUserDeleteAdapter,
  IUserGetByIdAdapter,
  IUserListAdapter,
  IUserRegisterAdapter,
  IUserResendEmailVerificationAdapter,
  IUserUpdateAdapter,
  IUserVerifyEmailAdapter
} from './adapter'
import { UserController } from './controller'
import { UserRepository } from './repository'

@Module({
  imports: [
    TokenLibModule,
    SecretsModule,
    LoggerModule,
    RedisCacheModule,
    EventLibModule,
    TypeOrmModule.forFeature([UserSchema, EmailVerificationSchema]),
    RoleModule
  ],
  controllers: [UserController],
  providers: [
    {
      provide: IUserRepository,
      useFactory: (repository: Repository<UserSchema & UserEntity>) => {
        return new UserRepository(repository)
      },
      inject: [getRepositoryToken(UserSchema)]
    },
    {
      provide: IUserCreateAdapter,
      useFactory: (
        userRepository: IUserRepository,
        loggerService: ILoggerAdapter,
        event: IEventAdapter,
        roleRepository: IRoleRepository
      ) => {
        return new UserCreateUsecase(userRepository, loggerService, event, roleRepository)
      },
      inject: [IUserRepository, ILoggerAdapter, IEventAdapter, IRoleRepository]
    },
    {
      provide: IUserRegisterAdapter,
      useFactory: (
        userRepository: IUserRepository,
        loggerService: ILoggerAdapter,
        event: IEventAdapter,
        roleRepository: IRoleRepository
      ) => {
        return new UserRegisterUsecase(userRepository, loggerService, event, roleRepository)
      },
      inject: [IUserRepository, ILoggerAdapter, IEventAdapter, IRoleRepository]
    },
    {
      provide: IUserUpdateAdapter,
      useFactory: (userRepository: IUserRepository, loggerService: ILoggerAdapter, roleRepository: IRoleRepository) => {
        return new UserUpdateUsecase(userRepository, loggerService, roleRepository)
      },
      inject: [IUserRepository, ILoggerAdapter, IRoleRepository]
    },
    {
      provide: IUserListAdapter,
      useFactory: (userRepository: IUserRepository) => {
        return new UserListUsecase(userRepository)
      },
      inject: [IUserRepository]
    },
    {
      provide: IUserDeleteAdapter,
      useFactory: (userRepository: IUserRepository) => {
        return new UserDeleteUsecase(userRepository)
      },
      inject: [IUserRepository]
    },
    {
      provide: IUserGetByIdAdapter,
      useFactory: (userRepository: IUserRepository) => {
        return new UserGetByIdUsecase(userRepository)
      },
      inject: [IUserRepository]
    },
    {
      provide: IUserChangePasswordAdapter,
      useFactory: (userRepository: IUserRepository) => {
        return new UserChangePasswordUsecase(userRepository)
      },
      inject: [IUserRepository]
    },
    {
      provide: IUserVerifyEmailAdapter,
      useFactory: (userRepository: IUserRepository, tokenService: ITokenAdapter) => {
        return new UserVerifyEmailUsecase(userRepository, tokenService)
      },
      inject: [IUserRepository, ITokenAdapter]
    },
    {
      provide: IUserResendEmailVerificationAdapter,
      useFactory: (userRepository: IUserRepository, event: IEventAdapter) => {
        return new UserResendEmailVerificationUsecase(userRepository, event)
      },
      inject: [IUserRepository, IEventAdapter]
    }
  ],
  exports: [
    IUserRepository,
    IUserCreateAdapter,
    IUserRegisterAdapter,
    IUserUpdateAdapter,
    IUserListAdapter,
    IUserDeleteAdapter,
    IUserGetByIdAdapter,
    IUserVerifyEmailAdapter,
    IUserResendEmailVerificationAdapter
  ]
})
export class UserModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(AuthenticationMiddleware)
      .exclude(
        { path: 'users/register', method: RequestMethod.POST },
        { path: 'api/v1/users/register', method: RequestMethod.POST },
        { path: 'v1/users/register', method: RequestMethod.POST },
        { path: 'users/verify-email', method: RequestMethod.POST },
        { path: 'api/v1/users/verify-email', method: RequestMethod.POST },
        { path: 'v1/users/verify-email', method: RequestMethod.POST },
        { path: 'users/resend-verification', method: RequestMethod.POST },
        { path: 'api/v1/users/resend-verification', method: RequestMethod.POST },
        { path: 'v1/users/resend-verification', method: RequestMethod.POST }
      )
      .forRoutes(UserController)
  }
}
