import { useState, type FormEvent } from "react";
import { Button, Card, CardContent, Input, PageHeader, Textarea, useToast } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { AudienceGate } from "./components";
import { jobDeadlineError, jobDeadlineMin, jobTitleError } from "./job-submit";

const MAX_FILES = 3;
const MAX_FILE_SIZE = 15 * 1024 * 1024;
const ACCEPTED = new Set(["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","image/jpeg","image/png","image/webp"]);

function submissionErrorMessage(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  if (cause && typeof cause === "object" && "message" in cause && typeof cause.message === "string") return cause.message;
  return "Your job could not be submitted. Please try again.";
}

export default function JobSubmitPage() {
  return <AudienceGate allow={["client"]}><JobSubmitForm /></AudienceGate>;
}

function JobSubmitForm() {
  const toast = useToast();
  const [title,setTitle] = useState("");
  const [category,setCategory] = useState("Web development");
  const [description,setDescription] = useState("");
  const [skills,setSkills] = useState("");
  const [budget,setBudget] = useState("");
  const [deadline,setDeadline] = useState("");
  const [arrangement,setArrangement] = useState("remote");
  const [experience,setExperience] = useState("");
  const [duration,setDuration] = useState("");
  const [files,setFiles] = useState<File[]>([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const titleProblem = jobTitleError(title);
    if (titleProblem) { setError(titleProblem); return; }
    const deadlineProblem = jobDeadlineError(deadline);
    if (deadlineProblem) { setError(deadlineProblem); return; }
    const amount = Number(budget);
    if (!Number.isSafeInteger(amount) || amount < 100 || amount > 10_000_000) { setError("Enter an estimated budget between KSh 100 and KSh 10,000,000."); return; }
    if (description.trim().length < 30) { setError("Please provide at least 30 characters describing the work."); return; }
    if (files.length > MAX_FILES || files.some(file => file.size > MAX_FILE_SIZE || !ACCEPTED.has(file.type))) {
      setError("Attach up to 3 PDF, Word or image files. Each file must be 15 MB or smaller."); return;
    }
    setBusy(true); setError("");
    const uploaded: string[] = [];
    try {
      const client = await getSupabase();
      const {data:auth,error:authError} = await client.auth.getUser();
      if (authError) throw authError;
      if (!auth.user || auth.user.is_anonymous) throw new Error("Sign in to your Venus client account before posting a job.");
      const attachments = [];
      for (const file of files) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100);
        const path = auth.user.id + "/" + crypto.randomUUID() + "-" + safeName;
        const {error:uploadError} = await client.storage.from("job-attachments").upload(path,file,{upsert:false,contentType:file.type});
        if (uploadError) throw uploadError;
        uploaded.push(path);
        attachments.push({name:file.name,path,size:file.size,mime_type:file.type});
      }
      const {error:insertError} = await client.from("jobs").insert({
        client_id:auth.user.id,title:title.trim(),category,description:description.trim(),budget_kes:amount,status:"draft",
        required_skills:skills.split(",").map(value=>value.trim()).filter(Boolean),
        deadline:deadline || null,work_arrangement:arrangement,experience_level:experience || null,
        estimated_duration:duration.trim() || null,attachments,
      });
      if (insertError) throw insertError;
      toast("Your job brief has been submitted to Venus for review.","success");
      setTitle(""); setDescription(""); setSkills(""); setBudget(""); setDeadline(""); setExperience(""); setDuration(""); setFiles([]);
    } catch (cause) {
      if (uploaded.length) { const client = await getSupabase(); await client.storage.from("job-attachments").remove(uploaded); }
      setError(submissionErrorMessage(cause));
    } finally { setBusy(false); }
  }

  return <div className="grid gap-6">
    <PageHeader eyebrow="Client workspace" title="Post a job" description="Share your project brief with Venus. Our team will review the requirements and follow up about suitable support, scope and next steps." />
    <Card><CardContent className="p-5 sm:p-7">
      <form className="grid gap-5" onSubmit={event=>void submit(event)}>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-ink">Job title<Input required maxLength={140} value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Build an online booking website" /></label>
          <label className="grid gap-2 text-sm font-medium text-ink">Category<select required value={category} onChange={e=>setCategory(e.target.value)} className="w-full rounded-xl border border-line bg-card px-3 py-3 text-sm text-ink"><option>Web development</option><option>Software and mobile apps</option><option>AI and automation</option><option>Design and creative</option><option>Digital marketing</option><option>Video and content</option><option>Cloud and IT support</option><option>Other online work</option></select></label>
        </div>
        <label className="grid gap-2 text-sm font-medium text-ink">Project brief and expected outcome<Textarea required minLength={30} maxLength={8000} rows={7} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Explain what needs to be done, the outcome you expect, key requirements, deliverables and any useful context." /></label>
        <label className="grid gap-2 text-sm font-medium text-ink">Required skills (optional)<Input value={skills} onChange={e=>setSkills(e.target.value)} placeholder="React, UI design, SEO — separate skills with commas" /></label>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-ink">Estimated budget (KSh)<Input required type="number" min="100" max="10000000" step="1" value={budget} onChange={e=>setBudget(e.target.value)} placeholder="50000" /></label>
          <label className="grid gap-2 text-sm font-medium text-ink">Preferred completion date (optional)<Input type="date" min={jobDeadlineMin()} value={deadline} onChange={e=>setDeadline(e.target.value)} /></label>
          <label className="grid gap-2 text-sm font-medium text-ink">Work arrangement (optional)<select value={arrangement} onChange={e=>setArrangement(e.target.value)} className="w-full rounded-xl border border-line bg-card px-3 py-3 text-sm text-ink"><option value="remote">Remote</option><option value="onsite">On-site</option><option value="hybrid">Hybrid</option></select></label>
          <label className="grid gap-2 text-sm font-medium text-ink">Experience level (optional)<select value={experience} onChange={e=>setExperience(e.target.value)} className="w-full rounded-xl border border-line bg-card px-3 py-3 text-sm text-ink"><option value="">Not specified</option><option>Entry level</option><option>Intermediate</option><option>Experienced</option><option>Specialist</option></select></label>
        </div>
        <label className="grid gap-2 text-sm font-medium text-ink">Expected duration (optional)<Input maxLength={80} value={duration} onChange={e=>setDuration(e.target.value)} placeholder="e.g. 2 weeks, 1 month, ongoing" /></label>
        <label className="grid gap-2 text-sm font-medium text-ink">Attach a sample, reference or project brief (optional)<input type="file" multiple accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp" onChange={e=>setFiles(Array.from(e.target.files ?? []).slice(0,MAX_FILES))} className="w-full rounded-xl border border-line bg-card px-3 py-3 text-sm text-ink" /><span className="text-xs text-mut">Up to 3 files · PDF, Word or images · 15 MB per file. {files.length ? files.map(file=>file.name).join(" · ") : "No files selected."}</span></label>
        {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-xl text-xs text-mut">Your brief is saved as a draft for Venus review. It is not published publicly and does not commit you to payment. Our team will contact you to clarify the scope.</p><Button type="submit" disabled={busy}>{busy ? "Submitting…" : "Submit job for review"}</Button></div>
      </form>
    </CardContent></Card>
  </div>;
}
