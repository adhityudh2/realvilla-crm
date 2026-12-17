import { MigrationInterface, QueryRunner } from "typeorm";

export class CalendarTasksMatching1797540113270 implements MigrationInterface {
    name = 'CalendarTasksMatching1797540113270'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "calendar_event" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "type" character varying NOT NULL, "title" character varying NOT NULL DEFAULT '', "start_at" TIMESTAMP WITH TIME ZONE NOT NULL, "end_at" TIMESTAMP WITH TIME ZONE NOT NULL, "all_day" boolean NOT NULL DEFAULT false, "location" character varying NOT NULL DEFAULT '', "notes" text NOT NULL DEFAULT '', "user_id" uuid NOT NULL, "attendee_user_ids" jsonb NOT NULL DEFAULT '[]', "property_id" uuid, "buyer_ids" jsonb NOT NULL DEFAULT '[]', "owner_id" uuid, "status" character varying NOT NULL DEFAULT 'scheduled', "report" jsonb, "report_notes" text NOT NULL DEFAULT '', "reported_at" TIMESTAMP WITH TIME ZONE, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_176fe24e6eb48c3fef696c7641f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_4f44d4e4d0fc0a8a966db88e85" ON "calendar_event" ("user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_a54922339d29ccb56f90036df8" ON "calendar_event" ("property_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_9e30ff24fe0a4f3a614d063015" ON "calendar_event" ("owner_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_5550a0ac253243f55d87847a39" ON "calendar_event" ("status") `);
        await queryRunner.query(`CREATE INDEX "IDX_547e38f1832288a603e1801fb8" ON "calendar_event" ("start_at", "end_at") `);
        await queryRunner.query(`CREATE TABLE "task" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying NOT NULL, "description" text NOT NULL DEFAULT '', "due_at" TIMESTAMP WITH TIME ZONE, "due_all_day" boolean NOT NULL DEFAULT true, "priority" character varying NOT NULL DEFAULT 'normal', "status" character varying NOT NULL DEFAULT 'open', "assignee_id" uuid NOT NULL, "created_by_id" uuid, "object_key" character varying, "record_id" uuid, "event_id" uuid, "recurrence" character varying NOT NULL DEFAULT 'none', "automation_key" character varying, "completed_at" TIMESTAMP WITH TIME ZONE, "completed_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_fb213f79ee45060ba925ecd576e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_f8a7b4528b9638a7cef9aee470" ON "task" ("due_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_2fe7a278e6f08d2be55740a939" ON "task" ("status") `);
        await queryRunner.query(`CREATE INDEX "IDX_75114a0b55080c15694f3d40ec" ON "task" ("assignee_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_32a1faaabd7b0c816002ddc0ed" ON "task" ("automation_key") `);
        await queryRunner.query(`CREATE INDEX "IDX_44b84c998254f0cd97ff964d2c" ON "task" ("object_key", "record_id") `);
        await queryRunner.query(`CREATE TABLE "buyer_property_match" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "buyer_id" uuid NOT NULL, "property_id" uuid NOT NULL, "state" character varying NOT NULL, "sent_at" TIMESTAMP WITH TIME ZONE, "updated_by_id" uuid, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_9072aa006b65e36dfc6999692b9" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_babd873138cbf9839bd5293a59" ON "buyer_property_match" ("buyer_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_4c6264a5420b271b157b785ebe" ON "buyer_property_match" ("property_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_0d2e2cfb934a3e3b1d7f8c2c01" ON "buyer_property_match" ("buyer_id", "property_id") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_0d2e2cfb934a3e3b1d7f8c2c01"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4c6264a5420b271b157b785ebe"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_babd873138cbf9839bd5293a59"`);
        await queryRunner.query(`DROP TABLE "buyer_property_match"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_44b84c998254f0cd97ff964d2c"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_32a1faaabd7b0c816002ddc0ed"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_75114a0b55080c15694f3d40ec"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2fe7a278e6f08d2be55740a939"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f8a7b4528b9638a7cef9aee470"`);
        await queryRunner.query(`DROP TABLE "task"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_547e38f1832288a603e1801fb8"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_5550a0ac253243f55d87847a39"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9e30ff24fe0a4f3a614d063015"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a54922339d29ccb56f90036df8"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4f44d4e4d0fc0a8a966db88e85"`);
        await queryRunner.query(`DROP TABLE "calendar_event"`);
    }

}
