// Regression tests for anonymous-role least-privilege grants.
// Uses the repository's in-memory PGlite schema and all migrations; no production writes.

import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, rpc } from "./helpers.mjs";

describe("anonymous database privileges", () => {
  let db;

  before(async () => {
    db = await createDatabase();
  });

  it("allows anonymous users to read the public service catalogue only", async () => {
    const result = await db.query(`
      select
        has_table_privilege('anon', 'public.service_catalog', 'select') as can_select,
        has_table_privilege('anon', 'public.service_catalog', 'insert') as can_insert,
        has_table_privilege('anon', 'public.service_catalog', 'update') as can_update,
        has_table_privilege('anon', 'public.service_catalog', 'delete') as can_delete,
        has_table_privilege('anon', 'public.service_catalog', 'truncate') as can_truncate
    `);
    assert.deepEqual(result.rows[0], {
      can_select: true,
      can_insert: false,
      can_update: false,
      can_delete: false,
      can_truncate: false,
    });
  });

  it("denies anonymous privileges on quotations, installments and payment attempts", async () => {
    const tables = ["service_quotes", "service_quote_installments", "service_quote_payment_attempts"];
    for (const table of tables) {
      const result = await db.query(
        "select has_table_privilege('anon', $1, 'select') as can_select, has_table_privilege('anon', $1, 'insert') as can_insert, has_table_privilege('anon', $1, 'update') as can_update, has_table_privilege('anon', $1, 'delete') as can_delete",
        [`public.${table}`],
      );
      assert.deepEqual(result.rows[0], {
        can_select: false,
        can_insert: false,
        can_update: false,
        can_delete: false,
      }, `unexpected anonymous grants on public.${table}`);
    }
  });

  it("keeps public catalogue RLS limited to active services", async () => {
    const rows = await rpc(db, null, "select is_active from public.service_catalog");
    assert.ok(rows.every((row) => row.is_active === true));
  });
});
