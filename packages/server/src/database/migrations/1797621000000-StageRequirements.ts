import { MigrationInterface, QueryRunner } from "typeorm";

/** Buyer and owner stages ask for the details that belong to them, where an agency has not set its own. */
export class StageRequirements1797621000000 implements MigrationInterface {
    name = 'StageRequirements1797621000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        const stages: [string, string, string[], string[]][] = [
            ['buyer', 'qualified', ['leadSource', 'buyerType'], []],
            ['buyer', 'financially_assessed', ['maxBudget', 'needsFinancing'], ['maxBudget']],
            ['buyer', 'reserved', ['privacyAcceptedAt'], []],
            ['owner', 'valuation_scheduled', ['valuationAddress'], []],
            ['owner', 'agreement_signed', ['agreementType', 'feeType', 'feeValue', 'agreementStart'], []],
        ];
        for (const [object, key, fields, was] of stages) {
            await queryRunner.query(
                `UPDATE "pipeline_stage" s SET "required_fields" = $3::jsonb
                 FROM "pipeline" p WHERE p."id" = s."pipeline_id" AND p."object_key" = $1 AND s."key" = $2 AND s."required_fields" = $4::jsonb`,
                [object, key, JSON.stringify(fields), JSON.stringify(was)],
            );
        }
    }

    public async down(): Promise<void> {
        // The agency may have changed these since; they stay as they are.
    }

}
