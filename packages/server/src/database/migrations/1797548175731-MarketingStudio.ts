import { MigrationInterface, QueryRunner } from "typeorm";

export class MarketingStudio1797548175731 implements MigrationInterface {
    name = 'MarketingStudio1797548175731'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "marketing_template" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "scope" character varying NOT NULL, "owner_user_id" uuid, "kind" character varying NOT NULL, "theme" character varying NOT NULL, "layout" character varying NOT NULL, "formats" jsonb NOT NULL DEFAULT '[]', "options" jsonb NOT NULL DEFAULT '{}', "caption_en" text NOT NULL DEFAULT '', "caption_es" text NOT NULL DEFAULT '', "copied_from_id" uuid, "archived" boolean NOT NULL DEFAULT false, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_8f86754eb7159b59d95863fed48" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_597f827f8243e1fd6f715818f0" ON "marketing_template" ("scope") `);
        await queryRunner.query(`CREATE INDEX "IDX_a64f632d8a03fa0d40a201c56e" ON "marketing_template" ("owner_user_id") `);
        await queryRunner.query(`CREATE TABLE "marketing_asset" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "property_id" uuid NOT NULL, "template_id" uuid, "template_name" character varying NOT NULL DEFAULT '', "kind" character varying NOT NULL, "format" character varying NOT NULL, "locale" character varying NOT NULL DEFAULT 'es', "set_id" uuid NOT NULL, "position" integer NOT NULL DEFAULT '1', "title" character varying NOT NULL DEFAULT '', "caption" text NOT NULL DEFAULT '', "status" character varying NOT NULL DEFAULT 'ready', "review_note" text, "reviewed_by_id" uuid, "reviewed_at" TIMESTAMP WITH TIME ZONE, "file_id" uuid NOT NULL, "file_name" character varying NOT NULL, "mime_type" character varying NOT NULL, "size" integer NOT NULL, "width" integer, "height" integer, "pages" integer, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_fe6544f4f71927edb01b1965919" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_a344baab0481964b3eed643cdb" ON "marketing_asset" ("set_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_44ad842c909ec982e9e29ee96b" ON "marketing_asset" ("status") `);
        await queryRunner.query(`CREATE INDEX "IDX_8ed9d149d59dea6ae1606fa932" ON "marketing_asset" ("created_by_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_870d1dc98ac5f01f4473a52116" ON "marketing_asset" ("property_id", "created_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_870d1dc98ac5f01f4473a52116"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_8ed9d149d59dea6ae1606fa932"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_44ad842c909ec982e9e29ee96b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a344baab0481964b3eed643cdb"`);
        await queryRunner.query(`DROP TABLE "marketing_asset"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a64f632d8a03fa0d40a201c56e"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_597f827f8243e1fd6f715818f0"`);
        await queryRunner.query(`DROP TABLE "marketing_template"`);
    }

}
