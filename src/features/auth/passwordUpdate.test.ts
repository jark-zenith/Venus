import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isExpiredRecoveryRedirect, recoveryPasswordNeedsAuthenticator, updateRecoveryPassword } from "./passwordUpdate.ts";

type Call = { name: string; args?: unknown };

function fakeClient(options: {
  factors?: Array<{ id: string; status: string }>;
  currentLevel?: string | null;
  verifyError?: Error | null;
}): { client: SupabaseClient; calls: Call[] } {
  const calls: Call[] = [];
  const client = {
    auth: {
      mfa: {
        listFactors: async () => {
          calls.push({ name: "listFactors" });
          return { data: { totp: options.factors ?? [] }, error: null };
        },
        getAuthenticatorAssuranceLevel: async () => {
          calls.push({ name: "getAuthenticatorAssuranceLevel" });
          return { data: { currentLevel: options.currentLevel ?? "aal1", nextLevel: "aal2" }, error: null };
        },
        challenge: async (args: unknown) => {
          calls.push({ name: "challenge", args });
          return { data: { id: "challenge-1" }, error: null };
        },
        verify: async (args: unknown) => {
          calls.push({ name: "verify", args });
          return { data: {}, error: options.verifyError ?? null };
        },
      },
      updateUser: async (args: unknown) => {
        calls.push({ name: "updateUser", args });
        return { data: {}, error: null };
      },
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe("recovery password update", () => {
  it("updates the password when the account has no verified authenticator", async () => {
    const { client, calls } = fakeClient({ factors: [], currentLevel: "aal1" });
    assert.equal(await recoveryPasswordNeedsAuthenticator(client), false);
    await updateRecoveryPassword(client, "new-password");
    assert.deepEqual(
      calls.map((call) => call.name),
      ["listFactors", "listFactors", "updateUser"],
    );
  });

  it("challenges a verified authenticator before updating the password", async () => {
    const { client, calls } = fakeClient({
      factors: [{ id: "factor-1", status: "verified" }],
      currentLevel: "aal1",
    });
    assert.equal(await recoveryPasswordNeedsAuthenticator(client), true);
    await updateRecoveryPassword(client, "new-password", "123456");
    assert.deepEqual(
      calls.map((call) => call.name),
      ["listFactors", "getAuthenticatorAssuranceLevel", "listFactors", "getAuthenticatorAssuranceLevel", "listFactors", "challenge", "verify", "updateUser"],
    );
    assert.deepEqual(calls.find((call) => call.name === "verify")?.args, {
      factorId: "factor-1",
      challengeId: "challenge-1",
      code: "123456",
    });
  });

  it("does not update the password when the authenticator code is rejected", async () => {
    const { client, calls } = fakeClient({
      factors: [{ id: "factor-1", status: "verified" }],
      currentLevel: "aal1",
      verifyError: new Error("Invalid TOTP code"),
    });
    await assert.rejects(() => updateRecoveryPassword(client, "new-password", "000000"), /Invalid TOTP code/);
    assert.equal(calls.some((call) => call.name === "updateUser"), false);
  });

  it("skips the authenticator step when the recovery session is already AAL2", async () => {
    const { client, calls } = fakeClient({
      factors: [{ id: "factor-1", status: "verified" }],
      currentLevel: "aal2",
    });
    assert.equal(await recoveryPasswordNeedsAuthenticator(client), false);
    await updateRecoveryPassword(client, "new-password");
    assert.equal(calls.some((call) => call.name === "challenge"), false);
    assert.equal(calls.some((call) => call.name === "updateUser"), true);
  });

  it("recognises an expired reset link in the redirect URL", () => {
    assert.equal(isExpiredRecoveryRedirect("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired", ""), true);
    assert.equal(isExpiredRecoveryRedirect("", "?error=access_denied&error_code=otp_expired"), true);
    assert.equal(isExpiredRecoveryRedirect("#access_token=abc&type=recovery", ""), false);
  });
});
