import { MigrationInterface, QueryRunner } from "typeorm";

/** Two-step sign-in becomes required for every role. People without it set it up at their next sign-in. */
export class TwoFactorForEveryone1797622000000 implements MigrationInterface {
    name = 'TwoFactorForEveryone1797622000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "role" ALTER COLUMN "require_two_factor" SET DEFAULT true`);
        await queryRunner.query(`UPDATE "role" SET "require_two_factor" = true`);
        // Signed-in people without two-step sign-in sign in again, so the requirement applies at once.
        await queryRunner.query(`DELETE FROM "session" s USING "user" u WHERE u."id"::text = s."user_id"::text AND u."totp_enabled" = false`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "role" ALTER COLUMN "require_two_factor" SET DEFAULT false`);
    }

}
