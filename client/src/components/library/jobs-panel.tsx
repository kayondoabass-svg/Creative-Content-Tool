import { useEffect, useState } from "react";
import { BriefcaseBusiness, Plus, Save, Trash2 } from "lucide-react";
import { catalogRequest } from "@/lib/managed-catalog";
import { Button } from "@/components/ui/button";

type Job = { id: string; title: string; department: string; location: string; type: string; description: string; requirements: string; salary: string; isActive: boolean };
const JOB_TYPES = [
  ["full-time", "Full-time"], ["part-time", "Part-time"], ["contract", "Contract"], ["remote", "Remote"],
] as const;
type JobType = typeof JOB_TYPES[number][0];
const emptyJob = (): Omit<Job, "id"> => ({ title: "", department: "", location: "", type: "full-time", description: "", requirements: "", salary: "", isActive: false });
export function JobsPanel() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [draft, setDraft] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = async () => {
    setBusy(true); setError("");
    try { const result = await catalogRequest<{ jobs: Job[] }>("/api/owner/jobs"); setJobs(result.jobs || []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Hiring records are unavailable."); }
    finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, []);
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (!draft) return;
    setBusy(true); setError("");
    try {
      const result = await catalogRequest<{ job?: Job }>(draft.id ? `/api/owner/jobs/${draft.id}` : "/api/owner/jobs", { method: draft.id ? "PUT" : "POST", body: JSON.stringify({
        title: draft.title, department: draft.department, location: draft.location, type: draft.type, description: draft.description, requirements: draft.requirements, salary: draft.salary, isActive: draft.isActive,
      }) });
      setDraft(null); setJobs(current => result.job ? [result.job, ...current.filter(job => job.id !== result.job?.id)] : current); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this opening."); }
    finally { setBusy(false); }
  };
  const remove = async (job: Job) => {
    if (!window.confirm(`Delete the job opening “${job.title}”?`)) return;
    const confirmation = window.prompt(`Type the opening ID (${job.id}) to confirm permanent deletion.`);
    if (confirmation !== job.id) return;
    setBusy(true);
    try { await catalogRequest(`/api/owner/jobs/${job.id}`, { method: "DELETE", body: JSON.stringify({ confirmation: job.id }) }); setJobs(current => current.filter(item => item.id !== job.id)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not remove this opening."); }
    finally { setBusy(false); }
  };
  return <section className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="bb-eyebrow">Founder controls</p><h2 className="bb-display mt-1 text-2xl font-bold">Hiring desk</h2><p className="mt-1 text-sm text-muted-foreground">Draft roles privately; publish active openings on the public careers page.</p></div><Button type="button" onClick={() => setDraft({ id: "", ...emptyJob() })} className="gap-2"><Plus className="h-4 w-4" />Add opening</Button></header>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}<button type="button" onClick={() => void load()} className="ml-2 font-bold underline">Retry</button></div>}
    {draft && <form onSubmit={save} className="space-y-4 rounded-2xl border border-blue-200 bg-blue-50/60 p-5">
      <div className="flex items-center justify-between"><h3 className="font-semibold">{draft.id ? "Edit opening" : "New opening"}</h3><button type="button" onClick={() => setDraft(null)} className="text-sm text-muted-foreground">Close</button></div>
      <div className="grid gap-3 md:grid-cols-2">{([
        ["title", "Job title"], ["department", "Department"], ["location", "Location"], ["salary", "Salary range"],
      ] as const).map(([key, label]) => <label key={key} className="text-sm font-semibold">{label}<input required={key === "title"} value={draft[key]} onChange={event => setDraft(current => current && ({ ...current, [key]: event.target.value }))} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-normal" /></label>)}
        <label className="text-sm font-semibold">Employment type<select value={draft.type} onChange={event => setDraft(current => current && ({ ...current, type: event.target.value as JobType }))} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-normal">{JOB_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="flex items-center gap-2 self-end rounded-lg border bg-background px-3 py-2.5 text-sm"><input type="checkbox" checked={draft.isActive} onChange={event => setDraft(current => current && ({ ...current, isActive: event.target.checked }))} className="accent-primary" />Publish on careers page</label>
      </div>
      <label className="block text-sm font-semibold">Description<textarea rows={5} value={draft.description} onChange={event => setDraft(current => current && ({ ...current, description: event.target.value }))} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-normal" /></label>
      <label className="block text-sm font-semibold">Requirements<textarea rows={4} value={draft.requirements} onChange={event => setDraft(current => current && ({ ...current, requirements: event.target.value }))} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-normal" /></label>
      <Button disabled={busy || !draft.title.trim()} className="gap-2"><Save className="h-4 w-4" />Save opening</Button>
    </form>}
    {busy && !jobs.length ? <div className="space-y-3"><div className="h-20 animate-pulse rounded-xl bg-muted" /><div className="h-20 animate-pulse rounded-xl bg-muted" /></div> : jobs.length ? <div className="space-y-3">{jobs.map(job => <article key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-100 bg-card p-4"><div className="flex min-w-0 items-start gap-3"><div className="rounded-xl bg-blue-50 p-3"><BriefcaseBusiness className="h-5 w-5 text-primary" /></div><div><h3 className="font-bold">{job.title}</h3><p className="text-sm text-muted-foreground">{job.department} · {job.location} · {job.type}</p><span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${job.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{job.isActive ? "Published" : "Draft"}</span></div></div><div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setDraft(job)}>Edit</Button><Button type="button" variant="outline" onClick={() => void remove(job)} disabled={busy} className="gap-2 text-red-700"><Trash2 className="h-4 w-4" />Delete</Button></div></article>)}</div> : !error ? <div className="rounded-2xl border border-dashed p-10 text-center"><BriefcaseBusiness className="mx-auto h-8 w-8 text-primary" /><p className="mt-3 font-semibold">No open roles yet</p><p className="text-sm text-muted-foreground">Add a role when your team is ready to grow.</p></div> : null}
  </section>;
}
