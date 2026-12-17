import { MigrationInterface, QueryRunner } from "typeorm";

export class DealsDocuments1797545642158 implements MigrationInterface {
    name = 'DealsDocuments1797545642158'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "deal" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying NOT NULL DEFAULT '', "stage" character varying NOT NULL, "stage_changed_at" TIMESTAMP WITH TIME ZONE NOT NULL, "stage_reason" character varying, "stage_note" text, "buyer_id" uuid NOT NULL, "property_id" uuid NOT NULL, "owner_id" uuid, "responsible_user_id" uuid, "selling_agent_id" uuid, "offer_amount" numeric(12,2), "offer_expires_at" TIMESTAMP WITH TIME ZONE, "agreed_price" numeric(12,2), "conditions" text NOT NULL DEFAULT '', "reservation_deposit" numeric(12,2), "reservation_date" date, "reservation_refund_terms" text NOT NULL DEFAULT '', "deposit_received_at" TIMESTAMP WITH TIME ZONE, "deposit_received_by_id" uuid, "arras_type" character varying, "arras_deposit" numeric(12,2), "arras_signed_at" date, "completion_deadline" date, "financing_bank" character varying, "mortgage_status" character varying, "appraisal_date" date, "appraisal_value" numeric(12,2), "financing_deadline" date, "notary_name" character varying, "notary_at" TIMESTAMP WITH TIME ZONE, "notary_event_id" uuid, "deed_date" date, "final_price" numeric(12,2), "deposit_outcome" character varying, "seller_fee_type" character varying, "seller_fee_value" numeric(12,2), "buyer_fee_type" character varying, "buyer_fee_value" numeric(12,2), "vat_percent" numeric(5,2), "external_agency_name" character varying, "external_agency_percent" numeric(5,2), "splits" jsonb NOT NULL DEFAULT '[]', "commission_status" character varying NOT NULL DEFAULT 'expected', "invoiced_at" date, "received_at" date, "source" character varying NOT NULL DEFAULT 'manual', "submission_id" uuid, "custom" jsonb NOT NULL DEFAULT '{}', "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_9ce1c24acace60f6d7dc7a7189e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_536a988a889de5523f2edce7fa" ON "deal" ("stage") `);
        await queryRunner.query(`CREATE INDEX "IDX_4f9abb47a8045f369d01a3c618" ON "deal" ("buyer_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_4c5913465bf73d4315038d95a8" ON "deal" ("property_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_5073558bb509c992479ea007ae" ON "deal" ("owner_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_19e23b148630f4b6c16768dc89" ON "deal" ("responsible_user_id") `);
        await queryRunner.query(`CREATE TABLE "deal_offer" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "deal_id" uuid NOT NULL, "party" character varying NOT NULL, "amount" numeric(12,2) NOT NULL, "conditions" text NOT NULL DEFAULT '', "offered_at" TIMESTAMP WITH TIME ZONE NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE, "status" character varying NOT NULL DEFAULT 'open', "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ad158d0dd19f0c4f5f3d95cd0fc" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_74140341940bee76b659c01cca" ON "deal_offer" ("deal_id") `);
        await queryRunner.query(`CREATE TABLE "document" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "object_key" character varying NOT NULL, "record_id" uuid NOT NULL, "category" character varying NOT NULL, "title" character varying NOT NULL, "status" character varying NOT NULL DEFAULT 'draft', "signed_by" character varying, "signed_at" date, "expires_at" date, "notes" text NOT NULL DEFAULT '', "current_version" integer NOT NULL DEFAULT '1', "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_e57d3357f83f3cdc0acffc3d777" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_3c214c6343bbd5e9659a72b727" ON "document" ("category") `);
        await queryRunner.query(`CREATE INDEX "IDX_d4ec8dd297dbe4d10e4869bd56" ON "document" ("expires_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_aca91e7e2ccbea7f9f15711720" ON "document" ("object_key", "record_id") `);
        await queryRunner.query(`CREATE TABLE "document_version" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "document_id" uuid NOT NULL, "version" integer NOT NULL, "file_id" uuid NOT NULL, "file_name" character varying NOT NULL, "mime_type" character varying NOT NULL, "size" integer NOT NULL, "uploaded_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a4c39c95456c5dbb2e96cca713c" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_4fccd984b0ca4ced9be79e9631" ON "document_version" ("document_id", "version") `);
        // Databases seeded before deals existed: drop the two placeholder fee fields (the seed adds the real
        // ones), add the new list items, and give the deal stages their checklists. Admin changes are kept.
        await queryRunner.query(`DELETE FROM "field_metadata" WHERE "object_key" = 'deal' AND "name" IN ('sellerFee', 'buyerFee')`);
        const items: [string, string, string, string][] = [
            ['document_categories', 'offer_document', 'Signed offer', 'Oferta firmada'],
            ['document_categories', 'deposit_receipt', 'Deposit receipt', 'Justificante de la señal'],
            ['loss_reasons', 'buyer_withdrew', 'Buyer withdrew', 'El comprador se retiró'],
            ['loss_reasons', 'seller_withdrew', 'Seller withdrew', 'El vendedor se retiró'],
            ['loss_reasons', 'legal_issue', 'Legal or registry problem', 'Problema legal o registral'],
        ];
        for (const [list, key, en, es] of items) {
            await queryRunner.query(
                `INSERT INTO "option_list_item" ("list_id", "key", "label_en", "label_es", "position")
                 SELECT l."id", CAST($2 AS varchar), CAST($3 AS varchar), CAST($4 AS varchar), COALESCE((SELECT MAX(i."position") + 1 FROM "option_list_item" i WHERE i."list_id" = l."id"), 0)
                 FROM "option_list" l WHERE l."key" = $1
                 AND NOT EXISTS (SELECT 1 FROM "option_list_item" i WHERE i."list_id" = l."id" AND i."key" = CAST($2 AS varchar))`,
                [list, key, en, es],
            );
        }
        const stages: [string, string[], string[]][] = [
            ['offer_made', ['offerAmount'], []],
            ['accepted', ['agreedPrice'], []],
            ['reservation', ['reservationDeposit', 'reservationDate'], ['reservation_contract', 'deposit_receipt']],
            ['arras_signed', ['arrasDeposit', 'arrasSignedAt', 'completionDeadline'], ['arras_contract', 'nota_simple']],
            ['financing', [], ['mortgage_preapproval']],
            ['notary_scheduled', ['notaryAt'], ['id_document', 'energy_certificate']],
            ['completed', ['deedDate', 'finalPrice'], ['deed', 'invoice']],
        ];
        for (const [key, fields, docs] of stages) {
            await queryRunner.query(
                `UPDATE "pipeline_stage" s SET
                   "required_fields" = CASE WHEN s."required_fields" = '[]'::jsonb THEN $2::jsonb ELSE s."required_fields" END,
                   "required_documents" = CASE WHEN s."required_documents" = '[]'::jsonb THEN $3::jsonb ELSE s."required_documents" END
                 FROM "pipeline" p WHERE p."id" = s."pipeline_id" AND p."object_key" = 'deal' AND s."key" = $1`,
                [key, JSON.stringify(fields), JSON.stringify(docs)],
            );
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_4fccd984b0ca4ced9be79e9631"`);
        await queryRunner.query(`DROP TABLE "document_version"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_aca91e7e2ccbea7f9f15711720"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d4ec8dd297dbe4d10e4869bd56"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_3c214c6343bbd5e9659a72b727"`);
        await queryRunner.query(`DROP TABLE "document"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_74140341940bee76b659c01cca"`);
        await queryRunner.query(`DROP TABLE "deal_offer"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_19e23b148630f4b6c16768dc89"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_5073558bb509c992479ea007ae"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4c5913465bf73d4315038d95a8"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4f9abb47a8045f369d01a3c618"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_536a988a889de5523f2edce7fa"`);
        await queryRunner.query(`DROP TABLE "deal"`);
    }

}
