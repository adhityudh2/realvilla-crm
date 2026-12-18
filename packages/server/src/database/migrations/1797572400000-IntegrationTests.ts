import { MigrationInterface, QueryRunner } from "typeorm";

export class IntegrationTests1797572400000 implements MigrationInterface {
    name = 'IntegrationTests1797572400000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "integration" ADD "tested_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "integration" ADD "test_error" text`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "integration" DROP COLUMN "test_error"`);
        await queryRunner.query(`ALTER TABLE "integration" DROP COLUMN "tested_at"`);
    }

}
