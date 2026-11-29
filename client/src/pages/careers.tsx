import { useEffect, useState } from "react";
import { ArrowUpRight, BriefcaseBusiness, MapPin, RefreshCw } from "lucide-react";
import { Link } from "wouter";
import { Footer } from "@/components/footer";
import { catalogRequest } from "@/lib/managed-catalog";

type Job = { id: string; title: string; department: string; location: string; type: string; description: string; requirements: string; salary: string; isActive: boolean };
export default function CareersPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = async () => {
    setLoading(true); setError("");
    try { const result = await catalogRequest<{ jobs: Job[] }>("/api/jobs"); setJobs(result.jobs || []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Open roles could not be loaded."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  return <div className="flex min-h-[100dvh] flex-col bg-background">
    <header className="bg-primary text-primary-foreground"><div className="bb-page py-14 md:py-20"><p className="text-xs font-bold uppercase tracking-[.2em] text-blue-100">Build with teachers</p><h1 className="bb-display mt-3 max-w-3xl text-4xl font-extrabold md:text-6xl">Make useful things for the people who teach.</h1><p className="mt-5 max-w-2xl text-lg text-blue-100">BrightBoard is a small, practical team working at the intersection of learning and creative technology.</p></div></header>
    <main className="bb-page flex-1 py-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4"><div><p className="bb-eyebrow">Join the work</p><h2 className="bb-display mt-2 text-3xl font-bold">Current openings</h2><p className="mt-2 text-sm text-muted-foreground">We share roles here when they are active and accepting interest.</p></div><button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh roles</button></div>
      {loading ? <div className="space-y-4" aria-label="Loading openings"><div className="h-32 animate-pulse rounded-2xl bg-blue-50" /><div className="h-32 animate-pulse rounded-2xl bg-blue-50" /></div> :
        error ? <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950"><p className="font-semibold">Openings are temporarily unavailable.</p><p className="mt-1 text-sm">{error}</p><button type="button" onClick={() => void load()} className="mt-3 text-sm font-bold underline">Try again</button></div> :
          jobs.length ? <div className="divide-y divide-blue-100 border-y border-blue-100">{jobs.map(job => <article key={job.id} className="grid gap-6 py-7 md:grid-cols-[minmax(0,1fr)_200px]">
            <div><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary"><BriefcaseBusiness className="h-4 w-4" />{job.department}</div><h3 className="bb-display mt-2 text-2xl font-bold">{job.title}</h3><p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="h-4 w-4" />{job.location} · {job.type}</p><p className="mt-4 whitespace-pre-line text-sm leading-6 text-slate-700">{job.description}</p>{job.requirements && <div className="mt-4"><h4 className="text-sm font-bold">What will help</h4><p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-600">{job.requirements}</p></div>}{job.salary && <p className="mt-4 text-sm font-semibold">{job.salary}</p>}</div>
            <div className="md:pt-1"><Link href="/contact" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">Ask about this role<ArrowUpRight className="h-4 w-4" /></Link><p className="mt-2 text-xs text-muted-foreground">Mention “{job.title}” in your message.</p></div>
          </article>)}</div> :
            <section className="rounded-3xl border border-dashed border-blue-200 bg-blue-50/50 px-6 py-14 text-center"><BriefcaseBusiness className="mx-auto h-9 w-9 text-primary" /><h3 className="bb-display mt-4 text-2xl font-bold">No active roles today</h3><p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">We do not have an open position listed right now. Check back later for new ways to contribute to BrightBoard.</p></section>}
    </main><Footer />
  </div>;
}
