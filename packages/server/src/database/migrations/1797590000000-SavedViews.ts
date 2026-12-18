import { MigrationInterface, QueryRunner } from "typeorm";

export class SavedViews1797590000000 implements MigrationInterface {
    name = 'SavedViews1797590000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user" ADD "saved_views" jsonb NOT NULL DEFAULT '[]'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "saved_views"`);
    }

}
