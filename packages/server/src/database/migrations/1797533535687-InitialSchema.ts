import { MigrationInterface, QueryRunner } from "typeorm";

export class InitialSchema1797533535687 implements MigrationInterface {
    name = 'InitialSchema1797533535687'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
        await queryRunner.query(`
            CREATE TABLE "role" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "key" character varying NOT NULL,
                "name_en" character varying NOT NULL,
                "name_es" character varying NOT NULL,
                "description_en" character varying NOT NULL DEFAULT '',
                "description_es" character varying NOT NULL DEFAULT '',
                "is_system" boolean NOT NULL DEFAULT false,
                "is_external" boolean NOT NULL DEFAULT false,
                "require_two_factor" boolean NOT NULL DEFAULT false,
                "colleague_visibility" character varying,
                "publish_mode" character varying NOT NULL DEFAULT 'none',
                "objects" jsonb NOT NULL DEFAULT '{}',
                "field_groups" jsonb NOT NULL DEFAULT '{}',
                "flags" jsonb NOT NULL DEFAULT '[]',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_b36bcfe02fc8de3c57a8b2391c2" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_128d7c8c9af53479d0b9e00eb5" ON "role" ("key")
        `);
        await queryRunner.query(`
            CREATE TABLE "user" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "email" character varying NOT NULL,
                "first_name" character varying NOT NULL,
                "last_name" character varying NOT NULL DEFAULT '',
                "phone" character varying NOT NULL DEFAULT '',
                "password_hash" character varying,
                "role_id" uuid NOT NULL,
                "locale" character varying NOT NULL DEFAULT 'es',
                "status" character varying NOT NULL DEFAULT 'invited',
                "totp_secret_enc" character varying,
                "totp_enabled" boolean NOT NULL DEFAULT false,
                "recovery_code_hashes" jsonb NOT NULL DEFAULT '[]',
                "failed_login_count" integer NOT NULL DEFAULT '0',
                "locked_until" TIMESTAMP WITH TIME ZONE,
                "last_login_at" TIMESTAMP WITH TIME ZONE,
                "deactivated_at" TIMESTAMP WITH TIME ZONE,
                "avatar_color" character varying NOT NULL DEFAULT 'gold',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_cace4a159ff9f2512dd42373760" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_e12875dfb3b1d92d7d7c5377e2" ON "user" ("email")
        `);
        await queryRunner.query(`
            CREATE TABLE "session" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "user_id" character varying NOT NULL,
                "token_hash" character varying NOT NULL,
                "ip" character varying NOT NULL DEFAULT '',
                "user_agent" character varying NOT NULL DEFAULT '',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "last_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "revoked_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_f55da76ac1c3ac420f444d2ff11" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_30e98e8746699fb9af235410af" ON "session" ("user_id")
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_a83507eb0338ac037780e02f2b" ON "session" ("token_hash")
        `);
        await queryRunner.query(`
            CREATE TABLE "auth_token" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "user_id" character varying NOT NULL,
                "type" character varying NOT NULL,
                "token_hash" character varying NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "used_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_4572ff5d1264c4a523f01aa86a0" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_26b580c89e141c75426f44317b" ON "auth_token" ("user_id")
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_bf636362c6d210728e4539630b" ON "auth_token" ("token_hash")
        `);
        await queryRunner.query(`
            CREATE TABLE "object_metadata" (
                "key" character varying NOT NULL,
                "label_singular_en" character varying NOT NULL,
                "label_singular_es" character varying NOT NULL,
                "label_plural_en" character varying NOT NULL,
                "label_plural_es" character varying NOT NULL,
                "icon" character varying NOT NULL,
                "customizable" boolean NOT NULL DEFAULT true,
                "has_pipeline" boolean NOT NULL DEFAULT false,
                CONSTRAINT "PK_5761da2acab4415185253e52438" PRIMARY KEY ("key")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "field_group" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "object_key" character varying NOT NULL,
                "key" character varying NOT NULL,
                "label_en" character varying NOT NULL,
                "label_es" character varying NOT NULL,
                "is_sensitive" boolean NOT NULL DEFAULT false,
                "is_system" boolean NOT NULL DEFAULT false,
                "position" integer NOT NULL DEFAULT '0',
                CONSTRAINT "PK_fe18423dcdf6854450479054de3" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_f61290a294fd1b6b9e070c7265" ON "field_group" ("object_key", "key")
        `);
        await queryRunner.query(`
            CREATE TABLE "field_metadata" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "object_key" character varying NOT NULL,
                "name" character varying NOT NULL,
                "type" character varying NOT NULL,
                "label_en" character varying NOT NULL,
                "label_es" character varying NOT NULL,
                "description_en" character varying NOT NULL DEFAULT '',
                "description_es" character varying NOT NULL DEFAULT '',
                "field_group_key" character varying NOT NULL,
                "is_custom" boolean NOT NULL DEFAULT false,
                "is_required" boolean NOT NULL DEFAULT false,
                "is_active" boolean NOT NULL DEFAULT true,
                "position" integer NOT NULL DEFAULT '0',
                "settings" jsonb NOT NULL DEFAULT '{}',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_c75db587904cad6af109b5c65f1" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_c6378b52d44d38ef734d1769d1" ON "field_metadata" ("object_key", "name")
        `);
        await queryRunner.query(`
            CREATE TABLE "pipeline" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "object_key" character varying NOT NULL,
                "name_en" character varying NOT NULL,
                "name_es" character varying NOT NULL,
                CONSTRAINT "PK_df8aedd50509192d995535d68cd" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_45bf8c088e8d58281704eae2a6" ON "pipeline" ("object_key")
        `);
        await queryRunner.query(`
            CREATE TABLE "pipeline_stage" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "pipeline_id" uuid NOT NULL,
                "key" character varying NOT NULL,
                "label_en" character varying NOT NULL,
                "label_es" character varying NOT NULL,
                "color" character varying NOT NULL DEFAULT 'gray',
                "kind" character varying NOT NULL DEFAULT 'open',
                "position" integer NOT NULL DEFAULT '0',
                "requires_reason" boolean NOT NULL DEFAULT false,
                "required_fields" jsonb NOT NULL DEFAULT '[]',
                "required_documents" jsonb NOT NULL DEFAULT '[]',
                "is_active" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_1d98a4c60c2cf5e2bc816a3e54d" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_6ec45f250df764976c893cf90f" ON "pipeline_stage" ("pipeline_id", "key")
        `);
        await queryRunner.query(`
            CREATE TABLE "option_list" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "key" character varying NOT NULL,
                "label_en" character varying NOT NULL,
                "label_es" character varying NOT NULL,
                "is_system" boolean NOT NULL DEFAULT false,
                CONSTRAINT "PK_40446ca8372e307c4db3a0ed0ef" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_bcf3b42f8cea265e7044e638dd" ON "option_list" ("key")
        `);
        await queryRunner.query(`
            CREATE TABLE "option_list_item" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "list_id" uuid NOT NULL,
                "key" character varying NOT NULL,
                "label_en" character varying NOT NULL,
                "label_es" character varying NOT NULL,
                "position" integer NOT NULL DEFAULT '0',
                "is_active" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_b8e206fd4fafa356bb0e47ac16d" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_8d11605e019ebf0af102b788c0" ON "option_list_item" ("list_id", "key")
        `);
        await queryRunner.query(`
            CREATE TABLE "tag" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "key" character varying NOT NULL,
                "label_en" character varying NOT NULL,
                "label_es" character varying NOT NULL,
                "color" character varying NOT NULL DEFAULT 'gray',
                "position" integer NOT NULL DEFAULT '0',
                "is_active" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_8e4052373c579afc1471f526760" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_28cb5c00311cc4d6db1b51603d" ON "tag" ("key")
        `);
        await queryRunner.query(`
            CREATE TABLE "app_setting" (
                "key" character varying NOT NULL,
                "value" jsonb NOT NULL,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_by_id" uuid,
                CONSTRAINT "PK_0d66bfb0d9f93124a4549d21af0" PRIMARY KEY ("key")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "record_share" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "object_key" character varying NOT NULL,
                "record_id" uuid NOT NULL,
                "user_id" uuid NOT NULL,
                "access" character varying NOT NULL DEFAULT 'view',
                "created_by_id" uuid,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_0b4ec76fe2a9a7c3e6012b58230" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_7e14230a861e2d8db92453cef9" ON "record_share" ("record_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_97f9bfc39126875572eebc1d0d" ON "record_share" ("user_id")
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_4a03901600233d6f3a18c05380" ON "record_share" ("object_key", "record_id", "user_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "audit_log" (
                "id" BIGSERIAL NOT NULL,
                "at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "user_id" uuid,
                "action" character varying NOT NULL,
                "object_key" character varying,
                "record_id" character varying,
                "summary" character varying NOT NULL DEFAULT '',
                "before" jsonb,
                "after" jsonb,
                "ip" character varying NOT NULL DEFAULT '',
                "user_agent" character varying NOT NULL DEFAULT '',
                CONSTRAINT "PK_07fefa57f7f5ab8fc3f52b3ed0b" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_ba27cef5b8b2b1a756e06ebcc5" ON "audit_log" ("at")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_cb11bd5b662431ea0ac455a27d" ON "audit_log" ("user_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_0c8cb970a1cf8f1a39bc18c332" ON "audit_log" ("object_key")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_11d6c7245dc92a2a2bf662bc39" ON "audit_log" ("record_id")
        `);
        await queryRunner.query(`
            ALTER TABLE "user"
            ADD CONSTRAINT "FK_fb2e442d14add3cefbdf33c4561" FOREIGN KEY ("role_id") REFERENCES "role"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "pipeline_stage"
            ADD CONSTRAINT "FK_c2ae136a5386adb1cec01e1019a" FOREIGN KEY ("pipeline_id") REFERENCES "pipeline"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "option_list_item"
            ADD CONSTRAINT "FK_19e406d39de411a40f77ddc045d" FOREIGN KEY ("list_id") REFERENCES "option_list"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "option_list_item" DROP CONSTRAINT "FK_19e406d39de411a40f77ddc045d"
        `);
        await queryRunner.query(`
            ALTER TABLE "pipeline_stage" DROP CONSTRAINT "FK_c2ae136a5386adb1cec01e1019a"
        `);
        await queryRunner.query(`
            ALTER TABLE "user" DROP CONSTRAINT "FK_fb2e442d14add3cefbdf33c4561"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_11d6c7245dc92a2a2bf662bc39"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_0c8cb970a1cf8f1a39bc18c332"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_cb11bd5b662431ea0ac455a27d"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_ba27cef5b8b2b1a756e06ebcc5"
        `);
        await queryRunner.query(`
            DROP TABLE "audit_log"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_4a03901600233d6f3a18c05380"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_97f9bfc39126875572eebc1d0d"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_7e14230a861e2d8db92453cef9"
        `);
        await queryRunner.query(`
            DROP TABLE "record_share"
        `);
        await queryRunner.query(`
            DROP TABLE "app_setting"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_28cb5c00311cc4d6db1b51603d"
        `);
        await queryRunner.query(`
            DROP TABLE "tag"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_8d11605e019ebf0af102b788c0"
        `);
        await queryRunner.query(`
            DROP TABLE "option_list_item"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_bcf3b42f8cea265e7044e638dd"
        `);
        await queryRunner.query(`
            DROP TABLE "option_list"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_6ec45f250df764976c893cf90f"
        `);
        await queryRunner.query(`
            DROP TABLE "pipeline_stage"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_45bf8c088e8d58281704eae2a6"
        `);
        await queryRunner.query(`
            DROP TABLE "pipeline"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_c6378b52d44d38ef734d1769d1"
        `);
        await queryRunner.query(`
            DROP TABLE "field_metadata"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_f61290a294fd1b6b9e070c7265"
        `);
        await queryRunner.query(`
            DROP TABLE "field_group"
        `);
        await queryRunner.query(`
            DROP TABLE "object_metadata"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_bf636362c6d210728e4539630b"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_26b580c89e141c75426f44317b"
        `);
        await queryRunner.query(`
            DROP TABLE "auth_token"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_a83507eb0338ac037780e02f2b"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_30e98e8746699fb9af235410af"
        `);
        await queryRunner.query(`
            DROP TABLE "session"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_e12875dfb3b1d92d7d7c5377e2"
        `);
        await queryRunner.query(`
            DROP TABLE "user"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_128d7c8c9af53479d0b9e00eb5"
        `);
        await queryRunner.query(`
            DROP TABLE "role"
        `);
    }

}
