import { MigrationInterface, QueryRunner } from "typeorm";

export class ContactsAndLeads1797537111798 implements MigrationInterface {
    name = 'ContactsAndLeads1797537111798'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "buyer" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "stage" character varying NOT NULL, "stage_changed_at" TIMESTAMP WITH TIME ZONE, "stage_reason" character varying, "stage_note" text, "responsible_user_id" uuid, "tags" jsonb NOT NULL DEFAULT '[]', "first_name" character varying NOT NULL, "last_name" character varying NOT NULL DEFAULT '', "phone" character varying, "phone_normalized" character varying, "whatsapp" character varying, "whatsapp_normalized" character varying, "email" character varying, "email_normalized" character varying, "preferred_language" character varying, "address" character varying, "preferred_channel" character varying, "lead_source" character varying, "notes" text NOT NULL DEFAULT '', "privacy_accepted_at" TIMESTAMP WITH TIME ZONE, "privacy_channel" character varying, "marketing_consent" boolean, "contacted_at" TIMESTAMP WITH TIME ZONE, "escalated_at" TIMESTAMP WITH TIME ZONE, "ownership_review" boolean NOT NULL DEFAULT false, "custom" jsonb NOT NULL DEFAULT '{}', "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "nationality" character varying, "first_contact_at" date, "buyer_type" character varying, "target_move_date" date, "on_hold_until" date, "urgency" character varying, "savings" numeric(14,2), "down_payment" numeric(14,2), "max_budget" numeric(14,2), "needs_financing" boolean, "mortgage_amount" numeric(14,2), "potential_banks" jsonb NOT NULL DEFAULT '[]', "financing_type" character varying, "mortgage_status" character varying, "pre_approval_expires_at" date, "financial_notes" text NOT NULL DEFAULT '', "search_criteria" jsonb, "advisor_consent" boolean, "needs_financial_assessment" boolean NOT NULL DEFAULT false, "advisor_user_id" uuid, CONSTRAINT "PK_0480fc3c7289846a31b8e1bc503" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_3c1c31e3d5119388faf177b532" ON "buyer" ("stage") `);
        await queryRunner.query(`CREATE INDEX "IDX_995416c4a2275e9cac5ce9fb05" ON "buyer" ("responsible_user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_c97da2954e83850c961604eecc" ON "buyer" ("phone_normalized") `);
        await queryRunner.query(`CREATE INDEX "IDX_ec9c3b1a6a95539cd37a3a7282" ON "buyer" ("whatsapp_normalized") `);
        await queryRunner.query(`CREATE INDEX "IDX_14c34e028d0c8cd7975f616dac" ON "buyer" ("email_normalized") `);
        await queryRunner.query(`CREATE INDEX "IDX_d53192fe2065a9117234bb40ba" ON "buyer" ("created_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_573229dcc9ac8338ae2c649ac6" ON "buyer" ("advisor_user_id") `);
        await queryRunner.query(`CREATE TABLE "owner" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "stage" character varying NOT NULL, "stage_changed_at" TIMESTAMP WITH TIME ZONE, "stage_reason" character varying, "stage_note" text, "responsible_user_id" uuid, "tags" jsonb NOT NULL DEFAULT '[]', "first_name" character varying NOT NULL, "last_name" character varying NOT NULL DEFAULT '', "phone" character varying, "phone_normalized" character varying, "whatsapp" character varying, "whatsapp_normalized" character varying, "email" character varying, "email_normalized" character varying, "preferred_language" character varying, "address" character varying, "preferred_channel" character varying, "lead_source" character varying, "notes" text NOT NULL DEFAULT '', "privacy_accepted_at" TIMESTAMP WITH TIME ZONE, "privacy_channel" character varying, "marketing_consent" boolean, "contacted_at" TIMESTAMP WITH TIME ZONE, "escalated_at" TIMESTAMP WITH TIME ZONE, "ownership_review" boolean NOT NULL DEFAULT false, "custom" jsonb NOT NULL DEFAULT '{}', "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "estimated_value" numeric(14,2), "minimum_price" numeric(14,2), "outstanding_mortgage" numeric(14,2), "other_charges" character varying, "selling_reason" character varying, "urgency" character varying, "agreement_type" character varying, "fee_type" character varying, "fee_value" numeric(12,2), "fee_includes_vat" boolean, "agreement_start" date, "exclusivity_expires_at" date, "notice_period_days" integer, "renewal_status" character varying, "publish_consent" boolean, "valuation_address" character varying, "valuation_municipality" character varying, "valuation_property_type" character varying, "valuation_latitude" double precision, "valuation_longitude" double precision, CONSTRAINT "PK_8e86b6b9f94aece7d12d465dc0c" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_7bb6f0b13b7e383ea114fa6e7f" ON "owner" ("stage") `);
        await queryRunner.query(`CREATE INDEX "IDX_746f5173a2a8537891508889f3" ON "owner" ("responsible_user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_f422f492e52ad86298aee19149" ON "owner" ("phone_normalized") `);
        await queryRunner.query(`CREATE INDEX "IDX_8faef866826c2e06da46f2be62" ON "owner" ("whatsapp_normalized") `);
        await queryRunner.query(`CREATE INDEX "IDX_672c5aae6cdaec8b3071b299ef" ON "owner" ("email_normalized") `);
        await queryRunner.query(`CREATE INDEX "IDX_be784758029428f309481ffdbb" ON "owner" ("created_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_08dddb190f2054dc387de03bb0" ON "owner" ("exclusivity_expires_at") `);
        await queryRunner.query(`CREATE TABLE "owner_property" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "owner_id" uuid NOT NULL, "property_id" uuid NOT NULL, "role" character varying NOT NULL DEFAULT 'owner', "share_percent" numeric(5,2), "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_2afca1d96ec00a64b803e344903" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_a348d03c940075f876701bdf22" ON "owner_property" ("owner_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_e281a82130166679f550d7fc2a" ON "owner_property" ("property_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_73d54cb74dc26491aa0c78be7b" ON "owner_property" ("owner_id", "property_id") `);
        await queryRunner.query(`CREATE TABLE "activity" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "object_key" character varying NOT NULL, "record_id" uuid NOT NULL, "type" character varying NOT NULL, "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL, "user_id" uuid, "body" text NOT NULL DEFAULT '', "meta" jsonb NOT NULL DEFAULT '{}', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_24625a1d6b1b089c8ae206fe467" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_f0fa35adbdd474753c92395283" ON "activity" ("object_key", "record_id", "occurred_at") `);
        await queryRunner.query(`CREATE TABLE "consent_record" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "object_key" character varying NOT NULL, "record_id" uuid NOT NULL, "kind" character varying NOT NULL, "granted" boolean NOT NULL, "channel" character varying NOT NULL, "wording" text NOT NULL DEFAULT '', "submission_id" uuid, "recorded_by_id" uuid, "at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_b357c35aea3aa0be4647282324f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_85272abcbde5276f9d312c668f" ON "consent_record" ("object_key", "record_id") `);
        await queryRunner.query(`CREATE TABLE "portal_collection" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "buyer_id" uuid NOT NULL, "name" character varying NOT NULL, "sent_at" TIMESTAMP WITH TIME ZONE, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_82c4ca9560afee1f66a8449e663" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_84459514287f81315f1d6be904" ON "portal_collection" ("buyer_id") `);
        await queryRunner.query(`CREATE TABLE "portal_link" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "buyer_id" uuid NOT NULL, "collection_id" uuid, "url" character varying NOT NULL, "portal" character varying NOT NULL, "title" character varying NOT NULL DEFAULT '', "price" numeric(14,2), "location" character varying NOT NULL DEFAULT '', "bedrooms" numeric(6,1), "area" numeric(10,2), "notes" text NOT NULL DEFAULT '', "status" character varying NOT NULL DEFAULT 'to_send', "sent_at" TIMESTAMP WITH TIME ZONE, "unavailable" boolean NOT NULL DEFAULT false, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_4bd3c78abcfc8275bf0614416ff" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_de5326b77c53cda58103229e25" ON "portal_link" ("buyer_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_a62705a08474eb6f7dc5db1f22" ON "portal_link" ("collection_id") `);
        await queryRunner.query(`CREATE TABLE "website_submission" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "external_id" character varying NOT NULL, "form" character varying NOT NULL, "received_at" TIMESTAMP WITH TIME ZONE NOT NULL, "status" character varying NOT NULL DEFAULT 'created', "payload" jsonb NOT NULL, "object_key" character varying, "record_id" uuid, "property_id" uuid, "assigned_user_id" uuid, "error" text, "files" jsonb NOT NULL DEFAULT '[]', CONSTRAINT "PK_5f7ded3d829c18448c1cb281351" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_62b6c6fe9cba853790f9d8a3f7" ON "website_submission" ("external_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_cff22cafc0cdbe943ba886625b" ON "website_submission" ("received_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_a4e8f2bf6f4a93ae6b87806cbe" ON "website_submission" ("status") `);
        await queryRunner.query(`CREATE INDEX "IDX_6e49da88e22acf94d38fb714a8" ON "website_submission" ("record_id") `);
        await queryRunner.query(`CREATE TABLE "website_event" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "type" character varying NOT NULL, "property_id" uuid, "property_code" character varying, "path" character varying NOT NULL DEFAULT '', "locale" character varying, "at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_481a31a31fdeae21f078a9a3d0d" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_add3bfca1a803fea0e26d8bd6c" ON "website_event" ("property_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_475e60ea639eeba92dc65cd0a4" ON "website_event" ("at") `);
        await queryRunner.query(`CREATE TABLE "notification" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "type" character varying NOT NULL, "title" character varying NOT NULL, "body" text NOT NULL DEFAULT '', "object_key" character varying, "record_id" uuid, "dedupe_key" character varying, "read_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_705b6c7cdf9b2c2ff7ac7872cb7" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_928b7aa1754e08e1ed7052cb9d" ON "notification" ("user_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_b390c6bcca8179ba55a6eb95fa" ON "notification" ("dedupe_key") `);
        await queryRunner.query(`CREATE INDEX "IDX_8bdc07e9c41ce8d83730f0f5d8" ON "notification" ("created_at") `);
        await queryRunner.query(`CREATE TABLE "import_job" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "object_key" character varying NOT NULL, "file_name" character varying NOT NULL, "columns" jsonb NOT NULL, "rows" jsonb NOT NULL, "options" jsonb NOT NULL DEFAULT '{}', "status" character varying NOT NULL DEFAULT 'uploaded', "result" jsonb, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_65b4c7eccb8120972a7b8da7682" PRIMARY KEY ("id"))`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "import_job"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_8bdc07e9c41ce8d83730f0f5d8"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_b390c6bcca8179ba55a6eb95fa"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_928b7aa1754e08e1ed7052cb9d"`);
        await queryRunner.query(`DROP TABLE "notification"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_475e60ea639eeba92dc65cd0a4"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_add3bfca1a803fea0e26d8bd6c"`);
        await queryRunner.query(`DROP TABLE "website_event"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_6e49da88e22acf94d38fb714a8"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a4e8f2bf6f4a93ae6b87806cbe"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_cff22cafc0cdbe943ba886625b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_62b6c6fe9cba853790f9d8a3f7"`);
        await queryRunner.query(`DROP TABLE "website_submission"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a62705a08474eb6f7dc5db1f22"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_de5326b77c53cda58103229e25"`);
        await queryRunner.query(`DROP TABLE "portal_link"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_84459514287f81315f1d6be904"`);
        await queryRunner.query(`DROP TABLE "portal_collection"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_85272abcbde5276f9d312c668f"`);
        await queryRunner.query(`DROP TABLE "consent_record"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f0fa35adbdd474753c92395283"`);
        await queryRunner.query(`DROP TABLE "activity"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_73d54cb74dc26491aa0c78be7b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_e281a82130166679f550d7fc2a"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a348d03c940075f876701bdf22"`);
        await queryRunner.query(`DROP TABLE "owner_property"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_08dddb190f2054dc387de03bb0"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_be784758029428f309481ffdbb"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_672c5aae6cdaec8b3071b299ef"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_8faef866826c2e06da46f2be62"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f422f492e52ad86298aee19149"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_746f5173a2a8537891508889f3"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_7bb6f0b13b7e383ea114fa6e7f"`);
        await queryRunner.query(`DROP TABLE "owner"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_573229dcc9ac8338ae2c649ac6"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d53192fe2065a9117234bb40ba"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_14c34e028d0c8cd7975f616dac"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ec9c3b1a6a95539cd37a3a7282"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_c97da2954e83850c961604eecc"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_995416c4a2275e9cac5ce9fb05"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_3c1c31e3d5119388faf177b532"`);
        await queryRunner.query(`DROP TABLE "buyer"`);
    }

}
