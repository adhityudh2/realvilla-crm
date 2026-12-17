import { MigrationInterface, QueryRunner } from 'typeorm';

/** Audit entries cannot be edited or deleted (brief: "Entries cannot be edited"). */
export class AuditLogImmutable1797533535700 implements MigrationInterface {
  name = 'AuditLogImmutable1797533535700';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE OR REPLACE FUNCTION audit_log_block_change() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'audit_log entries are immutable';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await q.query(`
      CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON "audit_log"
      FOR EACH ROW EXECUTE FUNCTION audit_log_block_change();
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TRIGGER IF EXISTS audit_log_no_update ON "audit_log"`);
    await q.query(`DROP FUNCTION IF EXISTS audit_log_block_change()`);
  }
}
