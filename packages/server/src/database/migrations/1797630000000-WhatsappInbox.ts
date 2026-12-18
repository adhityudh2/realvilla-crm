import { MigrationInterface, QueryRunner } from "typeorm";

/** Every WhatsApp message in and out, so conversations can be read and answered in the CRM. */
export class WhatsappInbox1797630000000 implements MigrationInterface {
    name = 'WhatsappInbox1797630000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "whatsapp_chat_message" (
            "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
            "number" character varying NOT NULL,
            "direction" character varying NOT NULL,
            "kind" character varying NOT NULL DEFAULT 'text',
            "body" text NOT NULL DEFAULT '',
            "media_file_id" uuid,
            "mime_type" character varying,
            "file_name" character varying,
            "external_id" character varying,
            "status" character varying NOT NULL DEFAULT 'received',
            "error" text,
            "object_key" character varying,
            "record_id" uuid,
            "profile_name" character varying,
            "sent_by_id" uuid,
            "read_at" TIMESTAMP WITH TIME ZONE,
            "at" TIMESTAMP WITH TIME ZONE NOT NULL,
            "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT "PK_whatsapp_chat_message" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_whatsapp_chat_number_at" ON "whatsapp_chat_message" ("number", "at")`);
        await queryRunner.query(`CREATE INDEX "IDX_whatsapp_chat_record" ON "whatsapp_chat_message" ("record_id")`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_whatsapp_chat_external" ON "whatsapp_chat_message" ("external_id") WHERE external_id IS NOT NULL`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "whatsapp_chat_message"`);
    }

}
