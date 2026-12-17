import { MigrationInterface, QueryRunner } from "typeorm";

export class Properties1797535258645 implements MigrationInterface {
    name = 'Properties1797535258645'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "property" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "reference" character varying NOT NULL, "status" character varying NOT NULL DEFAULT 'draft', "status_changed_at" TIMESTAMP WITH TIME ZONE, "responsible_user_id" uuid, "operation" character varying, "property_type" character varying, "price" numeric(14,2), "title_en" character varying NOT NULL DEFAULT '', "title_es" character varying NOT NULL DEFAULT '', "description_en" text NOT NULL DEFAULT '', "description_es" text NOT NULL DEFAULT '', "bedrooms" numeric(6,1), "bathrooms" numeric(6,1), "built_area" numeric(10,2), "usable_area" numeric(10,2), "plot_area" numeric(12,2), "complex_name" character varying, "street_address" character varying, "municipality" character varying, "postal_code" character varying, "latitude" double precision, "longitude" double precision, "cadastral_reference" character varying, "energy_rating" character varying, "energy_certificate_expires_at" date, "community_fees_monthly" numeric(12,2), "ibi_yearly" numeric(12,2), "attributes" jsonb NOT NULL DEFAULT '[]', "media" jsonb NOT NULL DEFAULT '{"cover":null,"groups":[]}', "custom" jsonb NOT NULL DEFAULT '{}', "website_state" character varying NOT NULL DEFAULT 'none', "website_pending_review" boolean NOT NULL DEFAULT false, "sanity_id_en" character varying, "sanity_id_es" character varying, "sanity_translation_id" character varying, "sanity_rev_en" character varying, "sanity_rev_es" character varying, "sync_status" character varying NOT NULL DEFAULT 'never', "sync_error" text, "last_synced_at" TIMESTAMP WITH TIME ZONE, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d80743e6191258a5003d5843b4f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_b4dbfe47a77dfa49b93a72b329" ON "property" ("reference") `);
        await queryRunner.query(`CREATE INDEX "IDX_66a03c6018e0d86da3a6ffba98" ON "property" ("status") `);
        await queryRunner.query(`CREATE INDEX "IDX_6320e20ad17fcca9e57ee8675b" ON "property" ("responsible_user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_488b64b5bc241072ae50a17dbe" ON "property" ("municipality") `);
        await queryRunner.query(`CREATE INDEX "IDX_8760b774709bf45e85d8c2a19a" ON "property" ("sanity_id_en") `);
        await queryRunner.query(`CREATE INDEX "IDX_823f6f4bbe586cdb3938d8beda" ON "property" ("sanity_id_es") `);
        await queryRunner.query(`CREATE TABLE "property_price_change" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "property_id" uuid NOT NULL, "old_price" numeric(14,2), "new_price" numeric(14,2), "changed_by_id" uuid, "source" character varying NOT NULL DEFAULT 'crm', "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_4a39f2f226d1e2137b5b6712201" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_55f4b6ca18508b68b795990bf2" ON "property_price_change" ("property_id") `);
        await queryRunner.query(`CREATE TABLE "website_attribute" ("sanity_id" character varying NOT NULL, "label_en" character varying NOT NULL DEFAULT '', "label_es" character varying NOT NULL DEFAULT '', "short_label_en" character varying NOT NULL DEFAULT '', "short_label_es" character varying NOT NULL DEFAULT '', "value_type" character varying NOT NULL DEFAULT 'string', "options" jsonb NOT NULL DEFAULT '[]', "is_multi_select" boolean NOT NULL DEFAULT false, "unit" character varying NOT NULL DEFAULT '', "category_en" character varying NOT NULL DEFAULT '', "category_es" character varying NOT NULL DEFAULT '', "display_order" integer NOT NULL DEFAULT '0', "is_active" boolean NOT NULL DEFAULT true, "synced_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_0c592c46629219175a78750ac88" PRIMARY KEY ("sanity_id"))`);
        await queryRunner.query(`CREATE TABLE "media_file" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "sha256" character varying NOT NULL, "file_name" character varying NOT NULL, "mime_type" character varying NOT NULL, "size" integer NOT NULL, "path" character varying NOT NULL, "sanity_asset_id" character varying, "uploaded_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_cac82b29eea888470cc40043b76" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_e7eef98e036a11a6c1598362d0" ON "media_file" ("sha256") `);
        await queryRunner.query(`ALTER TABLE "option_list_item" ADD "external_ref" character varying`);
        // Reference codes (RV0001...) come from a sequence, so a code is never issued twice,
        // even after a property is deleted. Imports move the sequence past the highest code found.
        await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS "property_reference_seq" START 1 MINVALUE 1`);
        // The municipality became a choice from the website's list.
        await queryRunner.query(`UPDATE "field_metadata" SET "type" = 'SELECT', "settings" = '{"listKey":"municipalities"}' WHERE "object_key" = 'property' AND "name" = 'municipality'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`UPDATE "field_metadata" SET "type" = 'TEXT', "settings" = '{}' WHERE "object_key" = 'property' AND "name" = 'municipality'`);
        await queryRunner.query(`DROP SEQUENCE IF EXISTS "property_reference_seq"`);
        await queryRunner.query(`ALTER TABLE "option_list_item" DROP COLUMN "external_ref"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_e7eef98e036a11a6c1598362d0"`);
        await queryRunner.query(`DROP TABLE "media_file"`);
        await queryRunner.query(`DROP TABLE "website_attribute"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_55f4b6ca18508b68b795990bf2"`);
        await queryRunner.query(`DROP TABLE "property_price_change"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_823f6f4bbe586cdb3938d8beda"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_8760b774709bf45e85d8c2a19a"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_488b64b5bc241072ae50a17dbe"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_6320e20ad17fcca9e57ee8675b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_66a03c6018e0d86da3a6ffba98"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_b4dbfe47a77dfa49b93a72b329"`);
        await queryRunner.query(`DROP TABLE "property"`);
    }

}
