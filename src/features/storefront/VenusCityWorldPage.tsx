import Gate from "../../../earth-3000/src/ui/Gate";
import type { Identity } from "../../../earth-3000/src/lib/api";
import "../../../earth-3000/src/styles.css";
import { getSupabase } from "@/lib/supabase";

/** Venus City uses the visitor's Venus Work sign-in. Its own server verifies the token; this page only passes it on. */
const identity: Identity = {
  signInUrl: "/login?next=%2Fvenus-city%2Fworld",
  token: async () => (await (await getSupabase()).auth.getSession()).data.session?.access_token ?? null,
  signOut: async () => {
    await (await getSupabase()).auth.signOut({ scope: "local" });
  },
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

/** Venus City (Earth 3000). The gate lets in only accounts its database approves; the countdown page stays as it is. */
export default function VenusCityWorldPage() {
  return <Gate home="/venus-city" identity={identity} />;
}
