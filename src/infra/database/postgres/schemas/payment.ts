import { BaseEntity, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, UpdateDateColumn } from 'typeorm'

import { PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment/types'

@Entity({ name: 'payments' })
@Index('idx_payments_reference', ['reference'], { unique: true })
@Index('idx_payments_provider_ref', ['provider', 'providerReference'])
@Index('idx_payments_user_id', ['userId'])
@Index('idx_payments_status', ['status'])
export class PaymentSchema extends BaseEntity {
  @Column({ type: 'uuid', primary: true })
  id!: string

  @Column('text')
  reference!: string

  @Column('text')
  provider!: PaymentProviderEnum

  @Column('text', { nullable: true })
  providerReference!: string | null

  @Column('integer')
  amount!: number

  @Column({ type: 'varchar', length: 10 })
  currency!: string

  @Column('text')
  status!: PaymentStatusEnum

  @Column('text')
  customerEmail!: string

  @Column('uuid', { nullable: true })
  userId!: string | null

  @Column('text', { nullable: true })
  description!: string | null

  @Column('text', { nullable: true })
  checkoutUrl!: string | null

  @Column('text', { nullable: true })
  callbackUrl!: string | null

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, string | number | boolean> | null

  @Column({ type: 'jsonb', nullable: true })
  providerResponse!: Record<string, unknown> | null

  @Column({ type: 'timestamp with time zone', nullable: true })
  paidAt!: Date | null

  @CreateDateColumn()
  createdAt!: Date

  @UpdateDateColumn()
  updatedAt!: Date

  @DeleteDateColumn({ nullable: true })
  deletedAt!: Date | null
}
