import Gate from "../../../earth-3000/src/ui/Gate";
import type { Identity } from "../../../earth-3000/src/lib/api";
import "../../../earth-3000/src/styles.css";
import { confirmPhoneVerification, startPhoneVerification } from "@/lib/api";
import { phoneConfirmed } from "@/lib/phone";
import { getSupabase } from "@/lib/supabase";

/** Venus City uses the visitor's Venus Work sign-in. Its own server verifies the token; this page only passes it on. */
const identity: Identity = {
  signInUrl: "/login?next=%2Fvenus-city%2Fworld",
  token: async () => (await (await getSupabase()).auth.getSession()).data.session?.access_token ?? null,
  signOut: async () => {
    await (await getSupabase()).auth.signOut({ scope: "local" });
  },
  phoneStatus: async () => {
    const { data } = await (await getSupabase()).auth.getUser();
    return { confirmed: phoneConfirmed(data.user) };
  },
  startPhoneVerify: (phone) => startPhoneVerification(phone),
  confirmPhone: (phone, code) => confirmPhoneVerification(phone, code),
  onSignOut: (done) => {
    let stop = () => {};
    let gone = false;
    void getSupabase().then((client) => {
      const { data } = client.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") done();
      });
      if (gone) data.subscription.unsubscribe();
      else stop = () => data.subscription.unsubscribe();
    });
    return () => {
      gone = true;
      stop();
    };
  },
};

/** Venus City (Earth 3000). Anyone may explore; its own server decides who may do what. */
export default function VenusCityWorldPage() {
  return <Gate identity={identity} />;
}
