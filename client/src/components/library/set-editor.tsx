import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import type { FlashcardSet, ManagedSet } from "@shared/managed-flashcards";
import { AssetUploadQueue, type UploadedAsset } from "@/components/library/asset-upload-queue";
import { Button } from "@/components/ui/button";

function editableSet(set: FlashcardSet): FlashcardSet {
  return {
    id: set.id, label: set.label, description: set.description, sortOrder: set.sortOrder, icon: set.icon,
    ...(set.iconImage ? { iconImage: set.iconImage } : {}),
    cards: set.cards.map(card => ({
      id: card.id, label: card.label,
      variants: {
        ...(card.variants.cartoon ? { cartoon: { ...card.variants.cartoon } } : {}),
        ...(card.variants.photo ? { photo: { ...card.variants.photo } } : {}),
      },
    })),
  };
}
const blankSet = (): FlashcardSet => ({
  id: `set-${crypto.randomUUID()}`, label: "", description: "", sortOrder: 1000, icon: "", cards: [],
});
const blankCardId = () => `card-${crypto.randomUUID()}`;

export function SetEditor({ source, busy, permissions, canUpload, onSave, onAction, onDelete, onBack, onDraftChange, onDirtyChange }: {
  source: ManagedSet | null;
  busy: boolean;
  permissions: { edit: boolean; publish: boolean; delete: boolean };
  canUpload: boolean;
  onSave: (set: FlashcardSet, isNew: boolean) => void;
  onAction: (action: "publish" | "unpublish" | "archive" | "restore") => void;
  onDelete: () => void;
  onBack: (dirty: boolean) => void;
  onDraftChange?: (set: FlashcardSet) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState<FlashcardSet>(() => source ? editableSet(source) : blankSet());
  const [deleteText, setDeleteText] = useState("");
  const [bulkStyle, setBulkStyle] = useState<"cartoon" | "photo">("cartoon");
  const initialBase = useRef(source ? editableSet(source) : { id: draft.id, label: "", description: "", sortOrder: 1000, icon: "", cards: [] });
  const draftCallback = useRef(onDraftChange);
  const dirtyCallback = useRef(onDirtyChange);
  draftCallback.current = onDraftChange;
  dirtyCallback.current = onDirtyChange;
  const canEdit = permissions.edit && !source?.archived;
  const base = source ? editableSet(source) : initialBase.current;
  const dirty = JSON.stringify(editableSet(draft)) !== JSON.stringify(base);
  useEffect(() => { draftCallback.current?.(editableSet(draft)); }, [draft]);
  useEffect(() => { dirtyCallback.current?.(dirty); }, [dirty]);

  const patchCard = (index: number, changes: Partial<FlashcardSet["cards"][number]>) =>
    setDraft(current => ({ ...current, cards: current.cards.map((card, i) => i === index ? { ...card, ...changes } : card) }));
  const addCard = () => setDraft(current => ({ ...current, cards: [...current.cards, { id: blankCardId(), label: "", variants: {} }] }));
  const addBulkCard = (asset: UploadedAsset, label: string) => setDraft(current => {
    if (current.cards.length >= 200) return current;
    const card: FlashcardSet["cards"][number] = {
      id: blankCardId(), label: label.trim().slice(0, 100) || `Card ${current.cards.length + 1}`,
      variants: { [bulkStyle]: { imageUrl: asset.imageUrl, posterUrl: asset.posterUrl, animated: asset.animated } },
    };
    return { ...current, cards: [...current.cards, card] };
  });
  const removeCard = (index: number) => setDraft(current => ({ ...current, cards: current.cards.filter((_, i) => i !== index) }));
  const moveCard = (index: number, delta: number) => setDraft(current => {
    const target = index + delta;
    if (target < 0 || target >= current.cards.length) return current;
    const cards = [...current.cards]; [cards[index], cards[target]] = [cards[target], cards[index]];
    return { ...current, cards };
  });
  const updateArtwork = (cardId: string, style: "cartoon" | "photo", asset: UploadedAsset) => setDraft(current => ({
    ...current,
    cards: current.cards.map(card => card.id === cardId
      ? { ...card, variants: { ...card.variants, [style]: { imageUrl: asset.imageUrl, posterUrl: asset.posterUrl, animated: asset.animated } } }
      : card),
  }));
  const validCards = draft.cards.length <= 200 &&
    draft.cards.every(card => card.id.trim() && card.label.trim()) &&
    new Set(draft.cards.map(card => card.id)).size === draft.cards.length;
  const publish = () => {
    if (dirty) return;
    if (window.confirm("Publish the saved draft to the public flashcard library?")) onAction("publish");
  };
  const unpublish = () => {
    if (window.confirm("Unpublish this set? Existing shared snapshots will remain unchanged.")) onAction("unpublish");
  };
  const archive = () => {
    if (window.confirm("Archive this set? It will leave the public library. Shared snapshots will remain unchanged.")) onAction("archive");
  };
  const restore = () => {
    if (window.confirm("Restore this archived set to the active library?")) onAction("restore");
  };
  const remove = () => {
    if (!source?.archived || deleteText !== source.id) return;
    if (window.confirm("Delete this archived library set permanently? Its catalog link will no longer open. Existing shared snapshots and stored image files are not deleted.")) onDelete();
  };
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Button type="button" variant="ghost" onClick={() => onBack(dirty)} className="gap-2"><ArrowLeft className="h-4 w-4" />All sets</Button>
      <div className="flex flex-wrap gap-2">
        {source && !source.archived && permissions.publish && <Button type="button" variant="outline" disabled={busy || dirty} onClick={publish}>Publish saved draft</Button>}
        {source?.published && permissions.publish && <Button type="button" variant="outline" disabled={busy || dirty} onClick={unpublish}>Unpublish</Button>}
        {source && !source.archived && permissions.delete && <Button type="button" variant="outline" disabled={busy || dirty} onClick={archive}>Archive</Button>}
        {source?.archived && permissions.delete && <Button type="button" variant="outline" disabled={busy || dirty} onClick={restore}>Restore</Button>}
        {source?.archived && permissions.delete && <Button type="button" variant="destructive" disabled={busy || deleteText !== source.id} onClick={remove} className="gap-2"><Trash2 className="h-4 w-4" />Delete set</Button>}
      </div>
    </div>
    {source && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm">
      <strong>Revision {source.revision}</strong><span>{source.published ? "Published" : "Draft only"}</span><span>{source.archived ? "Archived" : "Active"}</span>
      {source.archived && permissions.delete && <div className="ml-auto text-right"><label className="flex items-center gap-2">Type <code className="rounded bg-white px-1.5">{source.id}</code> to confirm <input value={deleteText} onChange={event => setDeleteText(event.target.value)} className="w-32 rounded border px-2 py-1" /></label><p className="mt-1 text-xs text-slate-600">Previously shared snapshots are retained.</p></div>}
    </div>}
    {dirty && source && <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">This draft has unsaved changes. Save it first; publish and status actions are disabled until the saved revision is current.</p>}
    <section className="grid gap-4 rounded-2xl border border-blue-100 bg-card p-5 md:grid-cols-2">
      <label className="text-sm font-semibold">Set name<input disabled={!canEdit} maxLength={120} value={draft.label} onChange={event => setDraft(current => ({ ...current, label: event.target.value }))} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal" /></label>
      <label className="text-sm font-semibold">Assigned library ID<input readOnly value={draft.id} className="mt-1 w-full cursor-not-allowed rounded-lg border border-input bg-muted px-3 py-2.5 font-mono text-sm font-normal" /></label>
      <label className="text-sm font-semibold">Display order<input disabled={!canEdit} type="number" min={-1000000} max={1000000} step="1" value={draft.sortOrder} onChange={event => setDraft(current => ({ ...current, sortOrder: Math.max(-1000000, Math.min(1000000, Number(event.target.value) || 0)) }))} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal" /><span className="mt-1 block text-xs font-normal text-muted-foreground">Lower values appear first in the library.</span></label>
      <label className="text-sm font-semibold md:col-span-2">Description<textarea disabled={!canEdit} maxLength={1000} value={draft.description} onChange={event => setDraft(current => ({ ...current, description: event.target.value }))} rows={3} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal" /></label>
      <label className="text-sm font-semibold">Set icon value<input disabled={!canEdit} maxLength={24} value={draft.icon} onChange={event => setDraft(current => ({ ...current, icon: event.target.value }))} placeholder="Short icon text or existing icon glyph" className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal" /></label>
      <div className="flex items-center gap-3 rounded-xl bg-blue-50 p-3"><span className="grid h-12 w-12 place-items-center rounded-lg bg-white text-3xl">{draft.iconImage ? <img src={draft.iconImage} alt="" className="bb-art-paper h-10 w-10 object-contain" /> : draft.icon}</span><span className="text-xs text-slate-600">Set mark preview</span></div>
      <div className="md:col-span-2"><AssetUploadQueue title="Set icon artwork (still poster)" maxFiles={1} disabled={!canEdit || !canUpload || busy} onAccepted={asset => setDraft(current => ({ ...current, iconImage: asset.posterUrl }))} /></div>
    </section>
    <section className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="bb-display text-xl font-bold">Bulk add cards</h2><p className="mt-1 text-sm text-slate-600">Each upload becomes a new card with the filename as its editable label.</p></div>
        <label className="text-sm font-semibold">Variant for these cards
          <select value={bulkStyle} onChange={event => setBulkStyle(event.target.value as "cartoon" | "photo")} disabled={!canEdit || busy} className="ml-2 rounded-lg border border-input bg-background px-3 py-2"><option value="cartoon">Cartoon</option><option value="photo">Photo</option></select>
        </label>
      </div>
      <AssetUploadQueue title="Upload a card batch" disabled={!canEdit || !canUpload || busy || draft.cards.length >= 200} onAccepted={addBulkCard} />
    </section>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="bb-display text-2xl font-bold">Cards <span className="text-base font-medium text-muted-foreground">({draft.cards.length}/200)</span></h2><p className="text-sm text-muted-foreground">Artwork variants remain independent; missing variants never silently substitute.</p></div><Button type="button" variant="outline" disabled={!canEdit || busy || draft.cards.length >= 200} onClick={addCard} className="gap-2"><Plus className="h-4 w-4" />Add blank card</Button></div>
    {draft.cards.length === 0 && <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">Start with a blank card or add a set of illustrations above.</div>}
    {draft.cards.length > 0 && !validCards && <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Every card needs a label and unique ID before saving.</p>}
    <div className="space-y-4">{draft.cards.map((card, index) => <article key={card.id} className="space-y-4 rounded-2xl border border-blue-100 bg-card p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-blue-100 px-2.5 py-1 text-xs font-bold text-blue-900">{String(index + 1).padStart(2, "0")}</span>
        <label className="min-w-0 flex-1 text-xs font-semibold text-muted-foreground">Card label<input disabled={!canEdit || busy} maxLength={100} value={card.label} onChange={event => patchCard(index, { label: event.target.value })} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal text-foreground" /></label>
        <label className="w-40 text-xs font-semibold text-muted-foreground">Card ID<input readOnly value={card.id} className="mt-1 w-full rounded-lg border border-input bg-background px-2 py-2 font-mono text-xs font-normal text-foreground" /></label>
        <div className="flex gap-1"><button type="button" aria-label="Move card up" disabled={!canEdit || busy || index === 0} onClick={() => moveCard(index, -1)} className="rounded-lg border p-2 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label="Move card down" disabled={!canEdit || busy || index === draft.cards.length - 1} onClick={() => moveCard(index, 1)} className="rounded-lg border p-2 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button><button type="button" aria-label="Remove card" disabled={!canEdit || busy} onClick={() => removeCard(index)} className="rounded-lg border p-2 text-red-700 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button></div>
      </div>
      {(["cartoon", "photo"] as const).map(style => <div key={style} className="grid gap-3 md:grid-cols-[190px_minmax(0,1fr)]">
        <div className="flex items-center gap-3 rounded-xl bg-blue-50 p-3">{card.variants[style] ? <img src={card.variants[style]?.posterUrl} alt="" className="bb-art-paper h-16 w-16 rounded-lg bg-white object-contain" /> : <div className="grid h-16 w-16 place-items-center rounded-lg bg-white text-xs text-slate-400">Not set</div>}<div><strong className="capitalize">{style}</strong><p className="text-xs text-slate-600">{card.variants[style]?.animated ? "Animated" : card.variants[style] ? "Still artwork" : "No variant"}</p></div></div>
        <AssetUploadQueue title={`Replace ${style} variant`} maxFiles={1} disabled={!canEdit || !canUpload || busy} onAccepted={asset => updateArtwork(card.id, style, asset)} />
      </div>)}
    </article>)}</div>
    <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-background/95 p-3 shadow-lg backdrop-blur">
      <p className="text-xs text-muted-foreground">{source?.published ? "Saving creates a private revision. Publishing it is a separate action." : "Save your draft before publishing it to the public library."}</p>
      <Button type="button" disabled={!canEdit || busy || !draft.label.trim() || !draft.id || !validCards} onClick={() => onSave(editableSet(draft), !source)} className="gap-2"><Save className="h-4 w-4" />{busy ? "Saving…" : source ? "Save draft" : "Create set"}</Button>
    </div>
  </div>;
}
