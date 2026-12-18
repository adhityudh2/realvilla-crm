import { MigrationInterface, QueryRunner } from "typeorm";

export class RecordComments1797600000000 implements MigrationInterface {
    name = 'RecordComments1797600000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "record_comment" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "object_key" character varying NOT NULL, "record_id" uuid NOT NULL, "author_id" uuid, "body" text NOT NULL, "mentions" jsonb NOT NULL DEFAULT '[]', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "edited_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_record_comment_id" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_record_comment_record" ON "record_comment" ("object_key", "record_id", "created_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_record_comment_record"`);
        await queryRunner.query(`DROP TABLE "record_comment"`);
    }

}
