import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = resolve(
  process.cwd(),
  'prisma/migrations/20260825020000_audit_log_append_only/migration.sql',
);

describe('AuditLog DB append-only migration (spec §7.12/§17.3/§18.3)', () => {
  it('revokes destructive runtime privileges and grants only write/read access', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    expect(sql).toContain('REVOKE UPDATE, DELETE ON TABLE "AuditLog" FROM PUBLIC;');
    expect(sql).toContain(
      'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "AuditLog" FROM "app_runtime";',
    );
    expect(sql).toContain('GRANT INSERT, SELECT ON TABLE "AuditLog" TO "app_runtime";');
  });
});
