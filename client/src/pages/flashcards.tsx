import { useEffect, useState } from "react";
import { ArrowLeft, Download, Layers3, Loader2, PencilLine, Printer } from "lucide-react";
import { Link } from "wouter";
import type { FlashcardSet } from "@shared/managed-flashcards";
import { flashcardSnapshot } from "@shared/managed-flashcards";
import { Button } from "@/components/ui/button";
import { Footer } from "@/components/footer";
import { ShareDocumentButton } from "@/components/document-sharing";
import { FlashcardView } from "@/components/flashcard-view";
import { loadCatalogSets, catalogRequest } from "@/lib/managed-catalog";
import { useLibraryAccess } from "@/hooks/use-library-access";

type Layout = 1 | 2 | 4;
type Orientation = "portrait" | "landscape";
export default function FlashcardsPage() {
  const { canManage } = useLibraryAccess();
  const [sets, setSets] = useState<FlashcardSet[]>([]);
  const [active, setActive] = useState<FlashcardSet | null>(null);
  const [layout, setLayout] = useState<Layout>(4);
  const [orientation, setOrientation] = useState<Orientation>("landscape");
  const [style, setStyle] = useState<"cartoon" | "photo">("cartoon");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [catalogLoading, setCatalogLoading] = useState(true);
  const refreshCatalog = async () => {
    setCatalogLoading(true); setCatalogError("");
    try {
      const result = await loadCatalogSets();
      setSets([...result.sets].sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label)));
    } catch (cause) {
      setSets([]);
      setCatalogError(cause instanceof Error ? cause.message : "Published sets could not be loaded. Retry to check the library.");
    } finally { setCatalogLoading(false); }
  };
  useEffect(() => { void refreshCatalog(); }, []);
  useEffect(() => {
    const selected = new URLSearchParams(window.location.search).get("set");
    if (selected) setActive(sets.find(item => item.id === selected) || null);
  }, [sets]);
  const select = (set: FlashcardSet | null) => {
    setActive(set);
    const url = new URL(window.location.href);
    if (set) url.searchParams.set("set", set.id); else url.searchParams.delete("set");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  };
  const download = async () => {
    if (!active) return;
    setBusy(true); setError("");
    try {
      const blob = await catalogRequest<Blob>("/api/catalog/pdf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ setId: active.id, layout, orientation, style }) });
      const url = URL.createObjectURL(blob), anchor = document.createElement("a");
      anchor.href = url; anchor.download = `${active.id}-flashcards.pdf`; anchor.click(); URL.revokeObjectURL(url);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The PDF could not be prepared."); }
    finally { setBusy(false); }
  };
  return <div className="flex min-h-[100dvh] flex-col bg-background">
    <div className="bg-primary text-primary-foreground">
      <div className="bb-page py-11 md:py-16">
        {active && <button type="button" onClick={() => select(null)} className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-white/80 hover:text-white"><ArrowLeft className="h-4 w-4" /> All flashcard sets</button>}
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-3xl">
            <p className="mb-3 text-xs font-bold uppercase tracking-[.2em] text-blue-100">BrightBoard classroom library</p>
            {active && <div className="mb-3 flex items-center gap-3">{active.iconImage && <img src={active.iconImage} alt="" className="h-12 w-12 rounded-xl bg-white/15 object-contain p-1" />}{active.icon && <span className="text-4xl" aria-hidden="true">{active.icon}</span>}</div>}
            <h1 className="bb-display text-4xl font-extrabold leading-tight md:text-5xl">{active?.label || "Print-ready ideas for curious minds"}</h1>
            <p className="mt-3 max-w-2xl text-base text-blue-100 md:text-lg">{active ? active.description || `${active.cards.length} cards, ready for your next lesson.` : "Browse illustrated cards for classroom routines, vocabulary practice and quick learning games."}</p>
          </div>
          {active && <div className="rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-sm"><strong>{active.cards.length}</strong> cards <span className="mx-2 text-white/40">/</span> Free to print</div>}
        </div>
      </div>
    </div>
    {active ? <>
      <div className="sticky top-0 z-20 border-b border-border bg-background/95 shadow-sm backdrop-blur">
        <div className="bb-page flex flex-wrap items-center gap-3 py-3">
          <label className="text-sm font-semibold">Artwork
            <select value={style} onChange={event => setStyle(event.target.value as "cartoon" | "photo")} className="ml-2 rounded-lg border border-input bg-card px-3 py-2">
              <option value="cartoon">Cartoon</option><option value="photo">Photo</option>
            </select>
          </label>
          <label className="text-sm font-semibold">Cards / page
            <select value={layout} onChange={event => setLayout(Number(event.target.value) as Layout)} className="ml-2 rounded-lg border border-input bg-card px-3 py-2">
              {[1, 2, 4].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Page
            <select value={orientation} onChange={event => setOrientation(event.target.value as Orientation)} className="ml-2 rounded-lg border border-input bg-card px-3 py-2">
              <option value="landscape">Landscape</option><option value="portrait">Portrait</option>
            </select>
          </label>
          <div className="ml-auto flex flex-wrap gap-2">
            <ShareDocumentButton kind="studio" title={`${active.label} flashcards`} label="Share set" content={{ type: "flashcards", body: JSON.stringify(flashcardSnapshot(active, layout, orientation, style)) }} />
            <Button type="button" onClick={download} disabled={busy} className="gap-2">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{busy ? "Preparing PDF" : "Download PDF"}</Button>
          </div>
        </div>
      </div>
      <main className="bb-page flex-1 py-8">
        {error && <p role="alert" className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
        <FlashcardView set={active} snapshot={flashcardSnapshot(active, layout, orientation, style)} layout={layout} orientation={orientation} />
        <p className="mt-7 text-center text-sm text-muted-foreground"><Printer className="mr-1 inline h-4 w-4" /> Preview uses {style} artwork. Cards without that variant stay clearly marked—no substitute style is used.</p>
      </main><Footer />
    </> : <>
      <main className="bb-page flex-1 py-10 md:py-14">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div><p className="bb-eyebrow">Pick up and teach</p><h2 className="bb-display mt-2 text-3xl font-bold">Topic sets</h2><p className="mt-1 text-sm text-muted-foreground">Choose a collection to preview, share or print.</p></div>
          {canManage && <Link href="/library/manage" className="inline-flex items-center gap-2 rounded-lg border border-primary/30 px-4 py-2.5 text-sm font-semibold text-primary hover:bg-primary/5"><PencilLine className="h-4 w-4" />Manage library</Link>}
        </div>
        {error && <p role="alert" className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
        {catalogError && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><span>The published library is temporarily unavailable. Private or unpublished sets will not be shown.</span><Button type="button" variant="outline" disabled={catalogLoading} onClick={() => void refreshCatalog()}>{catalogLoading ? "Checking…" : "Retry"}</Button></div>}
        {catalogLoading ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">{[1,2,3,4,5,6].map(n => <div key={n} className="overflow-hidden rounded-2xl border bg-card"><div className="h-28 animate-pulse bg-blue-100" /><div className="space-y-2 p-3"><div className="h-4 w-2/3 animate-pulse rounded bg-blue-100" /><div className="h-3 w-1/3 animate-pulse rounded bg-blue-50" /></div></div>)}</div> :
        catalogError ? null : !sets.length ? <div className="rounded-2xl border border-dashed p-12 text-center"><Layers3 className="mx-auto h-8 w-8 text-primary" /><h3 className="mt-3 font-semibold">No public sets are available yet</h3></div> :
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">{sets.map((set, index) =>
            <button key={set.id} type="button" onClick={() => select(set)} className="group overflow-hidden rounded-2xl border border-blue-100 bg-card text-left transition-transform hover:-translate-y-1 hover:border-primary/50 hover:shadow-md" data-testid={`button-flashcard-set-${set.id}`}>
              <div className={`flex h-28 items-center justify-center ${index % 2 ? "bg-blue-100" : "bg-blue-50"}`}>{set.iconImage ? <img src={set.iconImage} alt="" className="h-16 w-16 rounded-xl bg-white/70 object-contain p-2" /> : <span className="text-5xl" aria-hidden="true">{set.icon || <Layers3 className="h-10 w-10 text-primary" />}</span>}</div>
              <div className="p-3"><p className="font-bold leading-tight">{set.label}</p><p className="mt-1 text-xs text-muted-foreground">{set.cards.length} cards</p></div>
            </button>)}</div>}
        <section className="mt-12 grid gap-4 border-t border-border pt-8 md:grid-cols-[1fr_auto] md:items-center">
          <div><p className="bb-eyebrow">Teacher-built, classroom-ready</p><h3 className="bb-display mt-2 text-2xl font-bold">Make the next five minutes count.</h3><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Use a quick vocabulary round, print a sorting activity, or build a new set for the words your learners need today.</p></div>
          <Link href="/signup" className="inline-flex items-center justify-center rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground">Create with BrightBoard</Link>
        </section>
      </main><Footer />
    </>}
  </div>;
}
