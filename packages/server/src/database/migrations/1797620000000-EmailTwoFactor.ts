import { MigrationInterface, QueryRunner } from "typeorm";

export class EmailTwoFactor1797620000000 implements MigrationInterface {
    name = 'EmailTwoFactor1797620000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user" ADD "two_factor_method" character varying NOT NULL DEFAULT 'totp'`);
        await queryRunner.query(`ALTER TABLE "user" ADD "email_code_hash" character varying`);
        await queryRunner.query(`ALTER TABLE "user" ADD "email_code_expires_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "user" ADD "email_code_sent_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "user" ADD "email_code_attempts" integer NOT NULL DEFAULT 0`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "email_code_attempts"`);
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "email_code_sent_at"`);
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "email_code_expires_at"`);
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "email_code_hash"`);
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "two_factor_method"`);
    }

}
