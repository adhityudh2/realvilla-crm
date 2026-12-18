import { MigrationInterface, QueryRunner } from "typeorm";

export class StoredBlobs1797570184451 implements MigrationInterface {
    name = 'StoredBlobs1797570184451'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "stored_blob" ("path" character varying(300) NOT NULL, "data" bytea NOT NULL, "size" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_46f533e49ccf0f6a506707dd76d" PRIMARY KEY ("path"))`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "stored_blob"`);
    }

}
