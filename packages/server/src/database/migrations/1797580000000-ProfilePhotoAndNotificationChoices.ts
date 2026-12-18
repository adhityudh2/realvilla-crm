import { MigrationInterface, QueryRunner } from "typeorm";

export class ProfilePhotoAndNotificationChoices1797580000000 implements MigrationInterface {
    name = 'ProfilePhotoAndNotificationChoices1797580000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user" ADD "avatar_path" character varying`);
        await queryRunner.query(`ALTER TABLE "user" ADD "muted_notifications" jsonb NOT NULL DEFAULT '[]'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "muted_notifications"`);
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "avatar_path"`);
    }

}
