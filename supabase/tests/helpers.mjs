// Shared helpers for the database behaviour tests. Each *.test.mjs file builds
// its own in-memory PGlite database from the Supabase stand-ins plus every
// repository migration, so test files stay independent of each other.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const migrationsDir = path.resolve(here, "../migrations");

export async function createDatabase() {
  const db = await PGlite.create();
  await db.exec(readFileSync(path.join(here, "supabase-shim.sql"), "utf8"));
  for (const file of readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort()) {
    try {
      await db.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${error.message}`);
    }
  }
  return db;
}

export async function createUser(db, { email, first = "Test", last = "User", type = "client", provider = "email", anonymous = false }) {
  const id = randomUUID();
  const meta = type === null ? {} : { first_name: first, last_name: last, account_type: type };
  await db.query(
    "insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, is_anonymous) values ($1, $2, $3, $4, $5)",
    [id, email, JSON.stringify(meta), JSON.stringify({ provider }), anonymous],
  );
  return id;
}

// Run a callback as an API role with RLS applied, like PostgREST does.
export async function as(db, userId, callback, { aal = userId ? "aal2" : "aal1" } = {}) {
  const claims = userId ? { sub: userId, role: "authenticated", aal } : { role: "anon", aal: "aal1" };
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
  await db.exec(userId ? "set role authenticated" : "set role anon");
  try {
    return await callback();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    await db.query("select set_config('request.jwt.claims', '{}', false)");
  }
}

export async function rpc(db, userId, sql, params = [], aal = userId ? "aal2" : "aal1") {
  return as(db, userId, async () => (await db.query(sql, params)).rows, { aal });
}

export async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => {
    assert.match(String(error.message), pattern);
    return true;
  });
}

export const sampleItems = [
  { service_key: "website", package: "Growth", requirements: "A five page company website with a contact form.", timeline: "1-month" },
  { service_key: "marketing-seo", package: "Core", requirements: "Monthly search optimisation for our main services page.", timeline: "flexible" },
];
export const sampleContact = { name: "Amina Otieno", email: "amina@example.com", phone: "+254 712 345 678", company: "Otieno Studio" };
