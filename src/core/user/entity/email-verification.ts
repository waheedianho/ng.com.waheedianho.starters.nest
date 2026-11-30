import { BaseEntity } from '@/utils/entity'
import { Infer, InputValidator } from '@/utils/validator'

const ID = InputValidator.uuid()
const Email = InputValidator.email()
const Code = InputValidator.string().length(6)
const ExpiresAt = InputValidator.date()
const CreatedAt = InputValidator.date().nullish()
const UpdatedAt = InputValidator.date().nullish()

export const EmailVerificationEntitySchema = InputValidator.object({
  id: ID,
  email: Email,
  code: Code,
  expiresAt: ExpiresAt,
  createdAt: CreatedAt,
  updatedAt: UpdatedAt
})

type EmailVerification = Infer<typeof EmailVerificationEntitySchema>

export class EmailVerificationEntity extends BaseEntity<EmailVerificationEntity>() {
  email!: EmailVerification['email']

  code!: EmailVerification['code']

  expiresAt!: EmailVerification['expiresAt']

  constructor(entity: EmailVerification) {
    super(EmailVerificationEntitySchema)
    this.validate(entity)
    this.ensureID()
  }
}
