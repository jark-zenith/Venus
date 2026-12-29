import { useState, type FormEvent } from "react";
import { Button, Card, CardContent, Input, PageHeader, Textarea, useToast } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { AudienceGate } from "./components";

export default function JobSubmitPage() {
  return <AudienceGate allow={["client"]}><JobSubmitForm /></AudienceGate>;
}

function JobSubmitForm() {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Web development");
  const [description, setDescription] = useState("");
  const [skills, setSkills] = useState("");
  const [budget, setBudget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const amount = Number(budget);
    if (!Number.isSafeInteger(amount) || amount < 1) { setError("Enter an estimated budget in KSh."); return; }
    if (description.trim().length < 30) { setError("Please provide at least 30 characters describing the work."); return; }
    setBusy(true); setError("");
    try {
      const client = await getSupabase();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user || auth.user.is_anonymous) throw new Error("Sign in to your Venus client account before posting a job.");
      const { error: insertError } = await client.from("jobs").insert({
        client_id: auth.user.id, title: title.trim(), category, description: description.trim(),
        budget_kes: amount, status: "draft", required_skills: skills.split(",").map((v) => v.trim()).filter(Boolean),
        deadline: deadline || null,
      });
      if (insertError) throw insertError;
      toast("Your job brief has been submitted to Venus for review.", "success");
      setTitle(""); setDescription(""); setSkills(""); setBudget(""); setDeadline("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Your job could not be submitted."); }
    finally { setBusy(false); }
  }
  return <div className="grid gap-6"><PageHeader eyebrow="Client workspace" title="Post a job" description="Tell Venus what you need done. Your brief goes to our admin team for review and suitable personnel assignment." />
    <Card><CardContent className="p-5 sm:p-7"><form className="grid gap-5" onSubmit={(event) => void submit(event)}>
      <label className="grid gap-2 text-sm font-medium text-ink">Job title<Input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Build an online booking website" /></label>
      <label className="grid gap-2 text-sm font-medium text-ink">Category<select required value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-xl border border-line bg-card px-3 py-3 text-sm text-ink"><option>Web development</option><option>Software and mobile apps</option><option>AI and automation</option><option>Design and creative</option><option>Digital marketing</option><option>Video and content</option><option>Cloud and IT support</option><option>Other online work</option></select></label>
      <label className="grid gap-2 text-sm font-medium text-ink">Job description<Textarea required minLength={30} maxLength={8000} rows={7} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe the work, expected outcome, requirements and any important context." /></label>
      <label className="grid gap-2 text-sm font-medium text-ink">Required skills (comma separated)<Input value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="React, UI design, SEO" /></label>
      <div className="grid gap-5 sm:grid-cols-2"><label className="grid gap-2 text-sm font-medium text-ink">Estimated budget (KSh)<Input required type="number" min="1" step="1" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="50000" /></label><label className="grid gap-2 text-sm font-medium text-ink">Preferred deadline<Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label></div>
      {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-xl text-xs text-mut">Submitting a brief does not publish it publicly or commit you to a payment. Venus will review it and contact you.</p><Button type="submit" disabled={busy}>{busy ? "Submitting…" : "Submit job for review"}</Button></div>
    </form></CardContent></Card></div>;
}
