import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(new URL("../migrations/20261226130000_venus_team_directory_owner_access_and_webmcp.sql", import.meta.url), "utf8");
async function setCaller(db, userId, aal = "aal1") {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [userId ?? ""]);
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(userId ? { sub: userId, role: "authenticated", aal } : { role: "anon", aal: "aal1" })]);
  await db.exec(userId ? "set role authenticated" : "set role anon");
}
async function clearCaller(db) { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub','',false)"); await db.query("select set_config('request.jwt.claims','{}',false)"); }
async function as(db, userId, aal, callback) { await setCaller(db, userId, aal); try { return await callback(); } finally { await clearCaller(db); } }

describe("Venus team directory migration", () => {
  let db; let owner; let applicant; let pendingApplicant; let unconfirmedApplicant; let customer; let staff;
  before(async () => {
    db = await PGlite.create();
    await db.exec(`
      create role anon; create role authenticated; create schema auth; create schema private;
      grant usage on schema private to authenticated;
      create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz,raw_app_meta_data jsonb not null default '{}'::jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
      create table public.admin_users(user_id uuid primary key references auth.users(id));
      create table public.staff_permissions(user_id uuid references auth.users(id),permission text,primary key(user_id,permission));
      create table public.profiles(id uuid primary key references auth.users(id),first_name text,last_name text,account_type text,updated_at timestamptz not null default now());
      create table public.account_status(user_id uuid primary key references auth.users(id),verification_status text not null default 'pending',is_suspended boolean not null default false,updated_at timestamptz not null default now(),review_note text);
      create table public.venus_team_applications(user_id uuid primary key references auth.users(id),first_name text not null,last_name text not null,email text not null,status text not null default 'pending',applicant_kind text not null default 'human',review_note text,submitted_at timestamptz not null default now(),reviewed_at timestamptz,reviewed_by uuid);
      create table public.freelancer_profiles(user_id uuid primary key references auth.users(id));
      create table public.freelancer_applications(user_id uuid primary key references auth.users(id));
      create table public.consents(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),doc text not null,version text not null,accepted_at timestamptz not null default now(),unique(user_id,doc,version));
      create table public.audit_log(id bigint generated always as identity primary key,actor_id uuid,action text not null,entity text not null,entity_id text,meta jsonb not null default '{}'::jsonb,created_at timestamptz not null default now());
      create function private.guard_venus_google_account_type() returns trigger language plpgsql as $$ begin return new; end $$;
      create function private.guard_profile_account_type() returns trigger language plpgsql as $$ begin return new; end $$;
      create trigger guard_venus_google_account_type before update of account_type on public.profiles for each row execute function private.guard_venus_google_account_type();
      create trigger profiles_guard_account_type before update of account_type on public.profiles for each row execute function private.guard_profile_account_type();
    `);
    await db.exec(migration);
    owner = "10000000-0000-4000-8000-000000000001"; applicant = "10000000-0000-4000-8000-000000000002";
    pendingApplicant = "10000000-0000-4000-8000-000000000003"; unconfirmedApplicant = "10000000-0000-4000-8000-000000000004";
    customer = "10000000-0000-4000-8000-000000000005"; staff = "10000000-0000-4000-8000-000000000006";
    const aiAgent = "10000000-0000-4000-8000-000000000007";
    const users = [
      [owner,"owner@example.com","Owner","Account","client",true], [applicant,"approved@example.com","Muna","Chi",null,true],
      [pendingApplicant,"pending@example.com","Pending","Person",null,true], [unconfirmedApplicant,"unconfirmed@example.com","Unconfirmed","Person",null,false],
      [customer,"customer@example.com","Client","Account","client",true], [staff,"staff@example.com","Staff","Account","client",true],
      [aiAgent,"ivyassistantai@gmail.com","Ivy","AI",null,true],
    ];
    for (const [id,email,first,last,type,confirmed] of users) {
      await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,$3,$4)",[id,email,confirmed?new Date().toISOString():null,JSON.stringify({provider:"google"})]);
      await db.query("insert into public.profiles(id,first_name,last_name,account_type) values($1,$2,$3,$4)",[id,first,last,type]);
      await db.query("insert into public.account_status(user_id) values($1)",[id]);
    }
    await db.query("insert into public.admin_users(user_id) values($1)",[owner]);
    await db.query("insert into public.staff_permissions(user_id,permission) values($1,'analytics.view')",[staff]);
    await db.query("insert into public.venus_team_applications(user_id,first_name,last_name,email,status) values($1,'Muna','Chi','approved@example.com','approved'),($2,'Pending','Person','pending@example.com','pending'),($3,'Unconfirmed','Person','unconfirmed@example.com','approved'),($4,'Ivy','AI','ivyassistantai@gmail.com','approved')",[applicant,pendingApplicant,unconfirmedApplicant,aiAgent]);
    await db.query("update public.venus_team_applications set applicant_kind='ai_agent' where user_id=$1",[aiAgent]);
  });

  it("lets only the mapped owner use owner RPCs at AAL1 and flags staff for MFA", async () => {
    const ownerAccess = await as(db,owner,"aal1",async()=> (await db.query("select private.is_admin() allowed,public.my_staff_access() access")).rows[0]);
    assert.equal(ownerAccess.allowed,true); assert.equal(ownerAccess.access.is_owner,true); assert.equal(ownerAccess.access.requires_mfa,false);
    const staffAccess = await as(db,staff,"aal1",async()=> (await db.query("select public.my_staff_access() access")).rows[0].access);
    assert.equal(staffAccess.requires_mfa,true); assert.deepEqual(staffAccess.permissions,[]);
    await as(db,staff,"aal2",async()=> assert.rejects(db.query("select public.admin_list_venus_team()"),/Only Venus owners/));
  });

  it("activates only an approved confirmed freelancer and leaves verification pending", async () => {
    const result = await as(db,owner,"aal1",async()=> (await db.query("select public.admin_activate_venus_freelancer($1) result",[applicant])).rows[0].result);
    assert.equal(result.account_type,"freelancer"); assert.equal(result.verification_status,"pending");
    assert.equal((await db.query("select account_type from public.profiles where id=$1",[applicant])).rows[0].account_type,"freelancer");
    assert.equal((await db.query("select count(*)::int count from public.freelancer_profiles where user_id=$1",[applicant])).rows[0].count,1);
    assert.equal((await db.query("select count(*)::int count from public.venus_team_directory where user_id=$1",[applicant])).rows[0].count,1);
  });

  it("refuses pending applications, unconfirmed email and conversion of an existing client", async () => {
    await as(db,owner,"aal1",async()=>{
      await assert.rejects(db.query("select public.admin_activate_venus_freelancer($1)",[pendingApplicant]),/Approve the Venus team application/);
      await assert.rejects(db.query("select public.admin_activate_venus_freelancer($1)",[unconfirmedApplicant]),/confirm their email/);
      await db.query("insert into public.venus_team_applications(user_id,first_name,last_name,email,status) values($1,'Client','Account','customer@example.com','approved')",[customer]);
      await assert.rejects(db.query("select public.admin_activate_venus_freelancer($1)",[customer]),/different Venus account type/);
    });
    assert.equal((await db.query("select account_type from public.profiles where id=$1",[customer])).rows[0].account_type,"client");
  });

  it("prevents the Ivy AI service account from receiving a human freelancer role", async () => {
    const aiAgent = "10000000-0000-4000-8000-000000000007";
    await as(db,owner,"aal1",async()=> await assert.rejects(db.query("select public.admin_activate_venus_freelancer($1)",[aiAgent]),/Service and automation accounts cannot be activated/));
    assert.equal((await db.query("select account_type from public.profiles where id=$1",[aiAgent])).rows[0].account_type,null);
  });

  it("reviews applications and saves an owner-only team profile", async () => {
    await as(db,owner,"aal1",async()=>{
      const reviewed=(await db.query("select public.admin_review_venus_team_application($1,'approved','Reviewed') result",[pendingApplicant])).rows[0].result;
      assert.equal(reviewed.status,"approved");
      await db.query("select public.admin_save_venus_team_member($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",["approved@example.com","Full-stack developer","freelancer","Web and API developer","Builds accessible business applications.","Nairobi, Kenya",["React","TypeScript","PostgreSQL"],"https://portfolio.example.com","https://images.example.com/profile.png",true]);
      const snapshot=(await db.query("select public.admin_list_venus_team() result")).rows[0].result;
      const member=snapshot.members.find((item)=>item.user_id===applicant);
      assert.equal(member.role_title,"Full-stack developer"); assert.deepEqual(member.skills,["React","TypeScript","PostgreSQL"]);
      assert.equal(Object.hasOwn(member,"id_document_path"),false);
    });
  });

  it("blocks direct table reads and requires the current Freelancer Agreement", async () => {
    await as(db,staff,"aal2",async()=> assert.rejects(db.query("select * from public.venus_team_directory"),/permission denied/));
    await db.query("update public.account_status set verification_status='verified' where user_id=$1",[applicant]);
    await db.query("insert into public.consents(user_id,doc,version) values($1,'freelancer_agreement','2026-12-05')",[applicant]);
    const oldConsent=await as(db,applicant,"aal1",async()=> (await db.query("select private.is_verified_freelancer() allowed")).rows[0].allowed);
    assert.equal(oldConsent,false);
    await db.query("insert into public.consents(user_id,doc,version) values($1,'freelancer_agreement','2026-12-06')",[applicant]);
    const currentConsent=await as(db,applicant,"aal1",async()=> (await db.query("select private.is_verified_freelancer() allowed")).rows[0].allowed);
    assert.equal(currentConsent,true);
  });
});
