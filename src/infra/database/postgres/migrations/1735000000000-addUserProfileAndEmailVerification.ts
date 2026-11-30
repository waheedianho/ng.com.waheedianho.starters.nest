import { MigrationInterface, QueryRunner } from 'typeorm'

export class addUserProfileAndEmailVerification1735000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "timezone" text NOT NULL DEFAULT 'UTC'`)
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "profile_image_url" text`)
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_email_verified" boolean NOT NULL DEFAULT false`
    )
    await queryRunner.query(`UPDATE "users" SET "is_email_verified" = true WHERE "email" = 'admin@admin.com'`)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "email_verifications" (
        "id" uuid NOT NULL,
        "email" text NOT NULL,
        "code" text NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_email_verifications_id" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_email_verifications_email" ON "email_verifications" ("email")`
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_email_verifications_email"`)
    await queryRunner.query(`DROP TABLE IF EXISTS "email_verifications"`)
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "is_email_verified"`)
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "profile_image_url"`)
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "timezone"`)
  }
}
