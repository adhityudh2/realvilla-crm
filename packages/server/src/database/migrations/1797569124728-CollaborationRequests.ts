import { MigrationInterface, QueryRunner } from "typeorm";

export class CollaborationRequests1797569124728 implements MigrationInterface {
    name = 'CollaborationRequests1797569124728'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "collaboration_request" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "object_key" character varying NOT NULL, "record_id" uuid NOT NULL, "requester_id" uuid NOT NULL, "message" text NOT NULL DEFAULT '', "status" character varying NOT NULL DEFAULT 'pending', "access" character varying, "decided_by_id" uuid, "decided_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_0b16b9e838552c218021041df83" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_74f58fea314318b66c7f45f341" ON "collaboration_request" ("requester_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_78ae403c9ac31685d0c58db514" ON "collaboration_request" ("object_key", "record_id", "status") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_78ae403c9ac31685d0c58db514"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_74f58fea314318b66c7f45f341"`);
        await queryRunner.query(`DROP TABLE "collaboration_request"`);
    }

}
