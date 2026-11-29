import { useEffect, useState } from "react";
import { Link, Redirect, useLocation, useSearch } from "wouter";
import { AlertTriangle, ArrowLeft, BookOpen, Check, Shield, Users } from "lucide-react";
import type { ReactNode } from "react";
import type { CatalogAccess, FlashcardSet, ManagedSet } from "@shared/managed-flashcards";
import { useAuth } from "@/hooks/use-auth";
import { catalogRequest, loadManagedSets } from "@/lib/managed-catalog";
import { useLibraryAccess } from "@/hooks/use-library-access";
import { SetEditor } from "@/components/library/set-editor";
import { StaffPanel } from "@/components/library/staff-panel";
import { JobsPanel } from "@/components/library/jobs-panel";

type Tab = "sets" | "staff" | "hiring";
const orderedSets = (items: ManagedSet[]) => [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label));
export default function LibraryManagePage() {
  const { isAuthenticated, user } = useAuth();
  const { access, canManage, isLoading: accessLoading, error: accessError, refreshAccess, setAccess } = useLibraryAccess();
  const [location] = useLocation();
  if (accessLoading) return <main className="bb-page grid min-h-[70dvh] place-items-center py-16"><p className="text-sm text-muted-foreground">Checking library access…</p></main>;
  if (!isAuthenticated) return <main className="bb-page grid min-h-[70dvh] place-items-center py-16"><section className="max-w-lg rounded-3xl border border-blue-100 bg-card p-8 text-center shadow-sm"><BookOpen className="mx-auto h-9 w-9 text-primary" /><h1 className="bb-display mt-4 text-3xl font-bold">BrightBoard library desk</h1><p className="mt-2 text-muted-foreground">Sign in to accept an invitation or manage your classroom sets.</p><Link href={`/login?redirect=${encodeURIComponent(location + window.location.search)}`} className="mt-5 inline-flex rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground">Sign in to continue</Link></section></main>;
  if (accessError) return <main className="bb-page grid min-h-[70dvh] place-items-center py-16"><section className="max-w-lg rounded-3xl border border-blue-100 bg-card p-8 text-center shadow-sm"><p role="alert" className="text-muted-foreground">Library access could not be checked.</p><button type="button" onClick={() => void refreshAccess()} className="mt-5 rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground">Retry access check</button></section></main>;
  if (!canManage) return <Redirect to="/flashcards" />;
  return <LibraryManageWorkspace key={user?.id ?? "account"} user={user} access={access} setAccess={setAccess} />;
}

function LibraryManageWorkspace({ user, access, setAccess }: { user: ReturnType<typeof useAuth>["user"]; access: CatalogAccess | null; setAccess: (value: CatalogAccess) => void }) {
  const search = useSearch();
  const [sets, setSets] = useState<ManagedSet[]>([]);
  const [localDraft, setLocalDraft] = useState<FlashcardSet | null>(null);
  const [localDirty, setLocalDirty] = useState(false);
  const [comparisonDraft, setComparisonDraft] = useState<FlashcardSet | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<Tab>("sets");
  const [busy, setBusy] = useState(false);
  const [setsLoading, setSetsLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [setLoadError, setSetLoadError] = useState("");
  const selected = sets.find(set => set.id === selectedId) || null;
  const refreshSets = async () => {
    setSetLoadError(""); setSetsLoading(true);
    try {
      const result = await loadManagedSets();
      setSets(orderedSets(result.sets || []));
      setSelectedId(current => result.sets.some(item => item.id === current) ? current : "");
    } catch (cause) { setSetLoadError(cause instanceof Error ? cause.message : "Managed sets are unavailable."); }
    finally { setSetsLoading(false); }
  };
  useEffect(() => { if (access?.permissions.edit) void refreshSets(); }, [access?.permissions.edit]);
  useEffect(() => {
    if (!localDirty) return;
    const beforeLeave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeLeave);
    return () => window.removeEventListener("beforeunload", beforeLeave);
  }, [localDirty]);
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get("invite") === "accept" && access?.pendingInvite) {
      void catalogRequest<CatalogAccess>("/api/catalog/invitations/accept", { method: "POST", body: JSON.stringify({}) })
        .then(result => { setAccess(result); setNotice("Library invitation accepted. Your assigned access is ready."); })
        .catch(cause => setError(cause instanceof Error ? cause.message : "The invitation could not be accepted."));
    }
  }, [search, access?.pendingInvite]);
  const saveSet = async (set: FlashcardSet, isNew: boolean) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = isNew
        ? await catalogRequest<ManagedSet>("/api/catalog/manage/sets", { method: "POST", body: JSON.stringify({ set }) })
        : await catalogRequest<ManagedSet>(`/api/catalog/manage/sets/${set.id}`, { method: "PUT", body: JSON.stringify({ set, expectedRevision: selected?.revision }) });
      setSets(current => orderedSets(isNew ? [result, ...current] : current.map(item => item.id === result.id ? result : item)));
      setSelectedId(result.id); setLocalDirty(false); setLocalDraft(null);
      setCreating(false); setNotice("Draft saved. Public changes require an explicit publish action.");
    } catch (cause) {
      const status = (cause as any)?.status;
      if (status === 409) setError("This set changed in another session. Your local edits are still here. Reload the latest revision to compare before saving again.");
      else setError(cause instanceof Error ? cause.message : "Could not save this set.");
    } finally { setBusy(false); }
  };
  const action = async (name: "publish" | "unpublish" | "archive" | "restore") => {
    if (!selected) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await catalogRequest<ManagedSet>(`/api/catalog/manage/sets/${selected.id}/${name}`, { method: "POST", body: JSON.stringify({ expectedRevision: selected.revision }) });
      setSets(current => orderedSets(current.map(item => item.id === result.id ? result : item)));
      setNotice(name === "publish" ? "The saved draft is now public." : name === "unpublish" ? "The set is no longer public." : name === "archive" ? "The set has been archived." : "The set was restored as a draft. Publish it separately to make it public.");
    } catch (cause) {
      if ((cause as any)?.status === 409) setError("A newer revision exists. Your local edits were preserved. Reload the latest revision before trying this action.");
      else setError(cause instanceof Error ? cause.message : `Could not ${name} this set.`);
    } finally { setBusy(false); }
  };
  const removeSet = async () => {
    if (!selected) return;
    setBusy(true); setError("");
    try {
      await catalogRequest(`/api/catalog/manage/sets/${selected.id}`, { method: "DELETE", body: JSON.stringify({ expectedRevision: selected.revision, confirmation: selected.id }) });
      setSets(current => current.filter(item => item.id !== selected.id)); setSelectedId(""); setNotice("Set removed. Existing shared snapshots remain unchanged.");
    } catch (cause) {
      if ((cause as any)?.status === 409) setError("This set changed elsewhere. Your edits remain intact; reload the latest revision before deleting.");
      else setError(cause instanceof Error ? cause.message : "Could not delete this set.");
    } finally { setBusy(false); }
  };
  const reloadLatest = async () => {
    if (!window.confirm("Reload the latest server revision? Your local draft will remain available below for comparison and download.")) return;
    if (localDraft) setComparisonDraft(localDraft);
    await refreshSets(); setError(""); setNotice("Latest server revision loaded. Your previous local draft is preserved below.");
  };
  const leaveEditor = (dirty: boolean, select?: () => void) => {
    if (dirty && !window.confirm("Leave this editor? Unsaved changes will be discarded. Cancel to keep editing.")) return;
    setLocalDirty(false); setLocalDraft(null);
    select?.();
  };
  const downloadComparison = () => {
    if (!comparisonDraft) return;
    const blob = new Blob([JSON.stringify(comparisonDraft, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), anchor = document.createElement("a");
    anchor.href = url; anchor.download = `${comparisonDraft.id}-local-draft-comparison.json`; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copyComparison = async () => {
    if (!comparisonDraft) return;
    try { await navigator.clipboard.writeText(JSON.stringify(comparisonDraft, null, 2)); setNotice("Local comparison draft copied."); }
    catch { setError("Clipboard unavailable. Download the preserved local draft instead."); }
  };
  const founder = !!user?.isOwner;
  const canSeeCatalog = !!access?.permissions.edit;
  return <main className="bb-library-workspace min-h-[100dvh] bg-background">
    <header className="border-b border-blue-100 bg-primary text-primary-foreground">
      <div className="bb-page py-8 md:py-10">
        <Link href="/flashcards" onClick={event => { if (localDirty && !window.confirm("Leave this editor? Unsaved changes will be discarded.")) event.preventDefault(); }} className="inline-flex items-center gap-2 text-sm font-semibold text-white/80 hover:text-white"><ArrowLeft className="h-4 w-4" />Public flashcard library</Link>
        <div className="mt-5 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.2em] text-blue-100">BrightBoard · workspace</p><h1 className="bb-display mt-1 text-4xl font-extrabold">Library desk</h1><p className="mt-2 max-w-xl text-sm text-blue-100">Shape a set, review every variant, and publish only when the draft is ready.</p></div><span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-2 text-sm"><Shield className="h-4 w-4" />{founder ? "Founder" : access?.permissions.publish ? "Publisher" : "Editor"}</span></div>
      </div>
    </header>
    <div className="bb-page py-7">
      {access?.pendingInvite && <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4"><div><h2 className="font-bold text-blue-950">Your library invitation is ready</h2><p className="text-sm text-blue-800">Accept to activate the permissions assigned by your BrightBoard founder.</p></div><button type="button" onClick={() => void catalogRequest<CatalogAccess>("/api/catalog/invitations/accept", { method: "POST", body: JSON.stringify({}) }).then(result => { setAccess(result); setNotice("Invitation accepted."); }).catch(cause => setError(cause instanceof Error ? cause.message : "The invitation could not be accepted."))} className="rounded-lg bg-primary px-4 py-2.5 font-semibold text-primary-foreground">Accept invitation</button></div>}
      {access && !access.storageReady && <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" /><div><strong>Asset storage is not available yet</strong><p className="mt-1 text-sm">Existing library access is preserved, but uploads and publishing are unavailable until storage is ready.</p></div></div>}
      {error && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}{/reload|newer revision/i.test(error) && <button type="button" onClick={() => void reloadLatest()} className="rounded-lg border border-red-300 px-3 py-1.5 font-semibold">Reload latest</button>}</div>}
      {notice && <p role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><Check className="h-4 w-4" />{notice}</p>}
      {comparisonDraft && <section className="mb-5 rounded-2xl border border-blue-200 bg-blue-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold text-blue-950">Previous local draft preserved</h2><p className="text-sm text-blue-800">This is the version you had open before loading the latest saved revision.</p></div>
          <div className="flex gap-2"><button type="button" onClick={() => void copyComparison()} className="rounded-lg border border-blue-300 bg-white px-3 py-2 text-sm font-semibold">Copy draft</button><button type="button" onClick={downloadComparison} className="rounded-lg border border-blue-300 bg-white px-3 py-2 text-sm font-semibold">Download draft</button><button type="button" onClick={() => setComparisonDraft(null)} className="rounded-lg px-2 text-sm font-semibold text-blue-800">Dismiss</button></div>
        </div>
        <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold text-blue-900">Inspect local draft JSON</summary><pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-white p-3 text-xs">{JSON.stringify(comparisonDraft, null, 2)}</pre></details>
      </section>}
      <nav className="mb-6 flex flex-wrap gap-2 border-b border-border pb-3" aria-label="Library sections">
        <TabButton active={tab === "sets"} onClick={() => { if (tab !== "sets") leaveEditor(localDirty, () => setTab("sets")); }}>Flashcard sets</TabButton>
        {founder && <TabButton active={tab === "staff"} onClick={() => { if (tab !== "staff") leaveEditor(localDirty, () => setTab("staff")); }}><Users className="h-4 w-4" />Staff & activity</TabButton>}
        {founder && <TabButton active={tab === "hiring"} onClick={() => { if (tab !== "hiring") leaveEditor(localDirty, () => setTab("hiring")); }}>Hiring</TabButton>}
      </nav>
      {tab === "sets" && <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="h-fit rounded-2xl border border-blue-100 bg-card p-3">
          <div className="flex items-center justify-between px-2 pb-3"><h2 className="font-bold">Your sets</h2><button type="button" disabled={!access?.permissions.edit} onClick={() => leaveEditor(localDirty, () => { setSelectedId(""); setCreating(true); })} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-40">New set</button></div>
          {setLoadError ? <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{setLoadError}<button type="button" onClick={() => void refreshSets()} className="ml-1 font-bold underline">Retry</button></div> :
            !canSeeCatalog ? <div className="rounded-xl bg-blue-50 p-4 text-sm text-blue-900">{access?.pendingInvite ? "Accept your invitation to open assigned library tools." : "This account has no flashcard editing permission. Ask the founder for library access."}</div> :
            setsLoading ? <div className="space-y-2 p-2"><div className="h-12 animate-pulse rounded-lg bg-blue-50" /><div className="h-12 animate-pulse rounded-lg bg-blue-50" /><div className="h-12 animate-pulse rounded-lg bg-blue-50" /></div> :
            sets.length ? <div className="space-y-1">{sets.map(set => <button key={set.id} type="button" onClick={() => leaveEditor(localDirty, () => { setSelectedId(set.id); setCreating(false); })} className={`w-full rounded-xl px-3 py-3 text-left ${selectedId === set.id ? "bg-primary text-primary-foreground" : "hover:bg-blue-50"}`}><span className="flex items-center justify-between gap-2"><strong className="truncate">{set.label}</strong><span className="text-xs opacity-75">{set.cards.length}</span></span><span className="mt-1 block text-xs opacity-75">Order {set.sortOrder} · {set.published ? "Published" : "Draft"}{set.archived ? " · archived" : ""} · rev {set.revision}</span></button>)}</div> :
              <div className="rounded-xl bg-blue-50 p-5 text-center text-sm text-slate-600"><BookOpen className="mx-auto h-6 w-6 text-primary" /><p className="mt-2 font-semibold text-slate-800">No managed sets yet</p><p className="mt-1">Create the first lesson collection.</p></div>}
          {access && !access.storageReady && <p className="mt-3 text-xs text-amber-800">Uploads are paused until storage is available.</p>}
        </aside>
        <section className="min-w-0">
          {!canSeeCatalog ? <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">Set editing requires explicit library access.</div> :
            creating || selected ? <SetEditor key={creating ? "new" : `${selected!.id}:${selected!.revision}`} source={selected} busy={busy} canUpload={!!access?.storageReady} permissions={access?.permissions || { edit: false, publish: false, delete: false }} onSave={saveSet} onAction={action} onDelete={removeSet} onBack={dirty => leaveEditor(dirty, () => { setCreating(false); setSelectedId(""); })} onDraftChange={setLocalDraft} onDirtyChange={setLocalDirty} /> :
              <div className="rounded-2xl border border-dashed border-blue-200 bg-blue-50/50 px-6 py-16 text-center"><BookOpen className="mx-auto h-9 w-9 text-primary" /><h2 className="bb-display mt-4 text-2xl font-bold">Select a set to edit</h2><p className="mt-2 text-sm text-muted-foreground">Draft edits stay private until someone with publish permission makes them public.</p></div>}
        </section>
      </div>}
      {tab === "staff" && founder && <StaffPanel />}
      {tab === "hiring" && founder && <JobsPanel />}
      <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5 text-sm text-muted-foreground"><span>Revisioned drafts protect published classroom materials.</span>{founder && <Link href="/owner-dashboard" onClick={event => { if (localDirty && !window.confirm("Leave this editor? Unsaved changes will be discarded.")) event.preventDefault(); }} className="font-semibold text-primary hover:underline">Owner dashboard</Link>}</footer>
    </div>
  </main>;
}
function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-blue-50 hover:text-blue-900"}`}>{children}</button>;
}
