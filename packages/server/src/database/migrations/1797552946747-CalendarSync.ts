import { MigrationInterface, QueryRunner } from "typeorm";

export class CalendarSync1797552946747 implements MigrationInterface {
    name = 'CalendarSync1797552946747'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "calendar_connection" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "provider" character varying NOT NULL, "account_email" character varying NOT NULL DEFAULT '', "refresh_token_enc" text NOT NULL, "cursor" text, "cursor_started_at" TIMESTAMP WITH TIME ZONE, "status" character varying NOT NULL DEFAULT 'active', "last_sync_at" TIMESTAMP WITH TIME ZONE, "last_error" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_0a1c6279c8e8e5ccd43f9455650" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_c1a9d3d53cce970989138b1560" ON "calendar_connection" ("user_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_d542697b8ed91f6c74c4ae70c7" ON "calendar_connection" ("user_id", "provider") `);
        await queryRunner.query(`CREATE TABLE "calendar_event_link" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "event_id" uuid NOT NULL, "connection_id" uuid NOT NULL, "external_id" character varying NOT NULL, "origin" character varying NOT NULL, "synced_at" TIMESTAMP WITH TIME ZONE NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_fe60dfa8c92f7bf794a4ff50096" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_0eb3ddfcfff9fc00dd023cdcb1" ON "calendar_event_link" ("event_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_2feb47743cc034bdc792420c07" ON "calendar_event_link" ("connection_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_eec3896ea02500f0e8a41bf2ad" ON "calendar_event_link" ("event_id", "connection_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_3417ff9dc8678a36dc387f75ad" ON "calendar_event_link" ("connection_id", "external_id") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_3417ff9dc8678a36dc387f75ad"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_eec3896ea02500f0e8a41bf2ad"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2feb47743cc034bdc792420c07"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0eb3ddfcfff9fc00dd023cdcb1"`);
        await queryRunner.query(`DROP TABLE "calendar_event_link"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d542697b8ed91f6c74c4ae70c7"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_c1a9d3d53cce970989138b1560"`);
        await queryRunner.query(`DROP TABLE "calendar_connection"`);
    }

}
