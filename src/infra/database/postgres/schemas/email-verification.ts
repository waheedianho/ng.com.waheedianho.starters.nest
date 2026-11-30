import { BaseEntity, Column, CreateDateColumn, Entity, Index, UpdateDateColumn } from 'typeorm'

@Entity({ name: 'email_verifications' })
@Index('idx_email_verifications_email', ['email'])
export class EmailVerificationSchema extends BaseEntity {
  @Column({ type: 'uuid', primary: true })
  id!: string

  @Column('text')
  email!: string

  @Column('text')
  code!: string

  @Column({ type: 'timestamp with time zone' })
  expiresAt!: Date

  @CreateDateColumn()
  createdAt!: Date

  @UpdateDateColumn()
  updatedAt!: Date
}
