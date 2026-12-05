import { MigrationInterface, QueryRunner } from 'typeorm'

import { IDGeneratorUtils } from '@/utils/id-generator'

const paymentPermissions = ['payment:create', 'payment:verify', 'payment:getbyid', 'payment:list']

export class createPaymentsTable1736000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "payments" (
        "id" uuid NOT NULL,
        "reference" text NOT NULL,
        "provider" text NOT NULL,
        "provider_reference" text,
        "amount" integer NOT NULL,
        "currency" character varying(10) NOT NULL,
        "status" text NOT NULL,
        "customer_email" text NOT NULL,
        "user_id" uuid,
        "description" text,
        "checkout_url" text,
        "callback_url" text,
        "metadata" jsonb,
        "provider_response" jsonb,
        "paid_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_payments_id" PRIMARY KEY ("id")
      )
    `)

    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "idx_payments_reference" ON "payments" ("reference")`)
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_payments_provider_ref" ON "payments" ("provider", "provider_reference")`
    )
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_payments_user_id" ON "payments" ("user_id")`)
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_payments_status" ON "payments" ("status")`)

    const roles: Array<{ id: string; name: string }> = await queryRunner.query(`SELECT "id", "name" FROM "roles"`)

    for (const permissionName of paymentPermissions) {
      const existing: Array<{ id: string }> = await queryRunner.query(
        `SELECT "id" FROM "permissions" WHERE "name" = $1`,
        [permissionName]
      )
      const permissionId = existing[0]?.id ?? IDGeneratorUtils.uuid()

      if (!existing[0]) {
        await queryRunner.query(`INSERT INTO "permissions" ("id", "name") VALUES ($1, $2)`, [
          permissionId,
          permissionName
        ])
      }

      for (const role of roles) {
        const linked: Array<{ roles_id: string }> = await queryRunner.query(
          `SELECT "roles_id" FROM "permissions_roles" WHERE "roles_id" = $1 AND "permissions_id" = $2`,
          [role.id, permissionId]
        )
        if (linked.length === 0) {
          await queryRunner.query(`INSERT INTO "permissions_roles" ("roles_id", "permissions_id") VALUES ($1, $2)`, [
            role.id,
            permissionId
          ])
        }
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const permissionName of paymentPermissions) {
      const existing: Array<{ id: string }> = await queryRunner.query(
        `SELECT "id" FROM "permissions" WHERE "name" = $1`,
        [permissionName]
      )
      if (existing[0]) {
        await queryRunner.query(`DELETE FROM "permissions_roles" WHERE "permissions_id" = $1`, [existing[0].id])
        await queryRunner.query(`DELETE FROM "permissions" WHERE "id" = $1`, [existing[0].id])
      }
    }

    await queryRunner.query(`DROP INDEX IF EXISTS "idx_payments_status"`)
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_payments_user_id"`)
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_payments_provider_ref"`)
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_payments_reference"`)
    await queryRunner.query(`DROP TABLE IF EXISTS "payments"`)
  }
}

