import { MigrationInterface, QueryRunner } from "typeorm";

export class EsignWhatsapp1797552243418 implements MigrationInterface {
    name = 'EsignWhatsapp1797552243418'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "signature_request" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "document_id" uuid NOT NULL, "document_version" integer NOT NULL, "provider" character varying NOT NULL, "environment" character varying NOT NULL, "external_id" character varying NOT NULL, "status" character varying NOT NULL DEFAULT 'sent', "signers" jsonb NOT NULL DEFAULT '[]', "sent_by_id" uuid, "sent_at" TIMESTAMP WITH TIME ZONE NOT NULL, "completed_at" TIMESTAMP WITH TIME ZONE, "signed_version" integer, "last_checked_at" TIMESTAMP WITH TIME ZONE, "last_error" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_6429820dd4d2a6051adde8f6673" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_0b3a040adddb2440128d54f622" ON "signature_request" ("document_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_f3db0d73b47d4636ee98b1f0a9" ON "signature_request" ("external_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_dc4c73cc72b8fa0def0b6ac8c9" ON "signature_request" ("status") `);
        await queryRunner.query(`CREATE TABLE "whatsapp_message" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "purpose" character varying NOT NULL, "related_id" uuid NOT NULL, "object_key" character varying NOT NULL, "record_id" uuid NOT NULL, "to" character varying NOT NULL, "template" character varying NOT NULL, "external_id" character varying, "status" character varying NOT NULL DEFAULT 'sending', "error" text, "sent_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d7b16d171c675c93098598a54d8" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_445b1816c70acc96de650173dd" ON "whatsapp_message" ("external_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_44300cec3e328834140df21360" ON "whatsapp_message" ("purpose", "related_id", "record_id") `);
        await queryRunner.query(`ALTER TABLE "buyer" ADD "whatsapp_opt_out_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "owner" ADD "whatsapp_opt_out_at" TIMESTAMP WITH TIME ZONE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "owner" DROP COLUMN "whatsapp_opt_out_at"`);
        await queryRunner.query(`ALTER TABLE "buyer" DROP COLUMN "whatsapp_opt_out_at"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_44300cec3e328834140df21360"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_445b1816c70acc96de650173dd"`);
        await queryRunner.query(`DROP TABLE "whatsapp_message"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_dc4c73cc72b8fa0def0b6ac8c9"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f3db0d73b47d4636ee98b1f0a9"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0b3a040adddb2440128d54f622"`);
        await queryRunner.query(`DROP TABLE "signature_request"`);
    }

}
