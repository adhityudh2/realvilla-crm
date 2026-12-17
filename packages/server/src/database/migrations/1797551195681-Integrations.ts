import { MigrationInterface, QueryRunner } from "typeorm";

export class Integrations1797551195681 implements MigrationInterface {
    name = 'Integrations1797551195681'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "integration" ("key" character varying NOT NULL, "enabled" boolean NOT NULL DEFAULT false, "config" jsonb NOT NULL DEFAULT '{}', "secrets_enc" text, "last_run_at" TIMESTAMP WITH TIME ZONE, "last_error" text, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_by_id" uuid, CONSTRAINT "PK_a73c2a5aeda66bb6b2e3af023fc" PRIMARY KEY ("key"))`);
        await queryRunner.query(`CREATE TABLE "document_template" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "kind" character varying NOT NULL, "context" character varying NOT NULL, "locale" character varying NOT NULL DEFAULT 'es', "body" text NOT NULL DEFAULT '', "is_active" boolean NOT NULL DEFAULT true, "is_sample" boolean NOT NULL DEFAULT false, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_0e9c5bda0dd75f3bde7ae176c62" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "property" ADD "portals" jsonb NOT NULL DEFAULT '[]'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "property" DROP COLUMN "portals"`);
        await queryRunner.query(`DROP TABLE "document_template"`);
        await queryRunner.query(`DROP TABLE "integration"`);
    }

}
