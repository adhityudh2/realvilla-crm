import { MigrationInterface, QueryRunner } from "typeorm";

/** Lets settings say what a deal stage does to the buyer, owner and property. NULL keeps the built-in rule. */
export class StageCascade1797610000000 implements MigrationInterface {
    name = 'StageCascade1797610000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "pipeline_stage" ADD "cascade" jsonb`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "pipeline_stage" DROP COLUMN "cascade"`);
    }

}
