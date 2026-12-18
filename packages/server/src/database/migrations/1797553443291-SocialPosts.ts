import { MigrationInterface, QueryRunner } from "typeorm";

export class SocialPosts1797553443291 implements MigrationInterface {
    name = 'SocialPosts1797553443291'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "social_post" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "set_id" uuid NOT NULL, "property_id" uuid NOT NULL, "network" character varying NOT NULL, "caption" text NOT NULL DEFAULT '', "scheduled_at" TIMESTAMP WITH TIME ZONE NOT NULL, "status" character varying NOT NULL DEFAULT 'scheduled', "external_id" character varying, "permalink" text, "error" text, "published_at" TIMESTAMP WITH TIME ZONE, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_33f77d83d5d8e1db11c99c5c3f3" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_35305d8385ee1171ae5df23312" ON "social_post" ("set_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_76633c9f3210073bc377e52675" ON "social_post" ("property_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_558ef816f45e40682ef5a0528a" ON "social_post" ("status", "scheduled_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_558ef816f45e40682ef5a0528a"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_76633c9f3210073bc377e52675"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_35305d8385ee1171ae5df23312"`);
        await queryRunner.query(`DROP TABLE "social_post"`);
    }

}
