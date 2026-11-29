import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, CircleAlert, FileImage, LoaderCircle, RotateCcw, Trash2, Upload, X } from "lucide-react";
import { CATALOG_LIMITS } from "@shared/managed-flashcards";
import { catalogUploadMime } from "@/lib/managed-catalog";

export type UploadedAsset = { id: string; imageUrl: string; posterUrl: string; animated: boolean; bytes: number; duplicate: boolean };
type QueueEntry = { key: string; file: File; label: string; status: "queued" | "uploading" | "accepted" | "failed" | "cancelled"; progress: number; asset?: UploadedAsset; error?: string };
const allowedMime = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const mimeLabel = "PNG, JPEG, WebP, or GIF";

export function AssetUploadQueue({ onAccepted, title = "Add artwork", disabled = false, maxFiles = CATALOG_LIMITS.batchFiles }: {
  onAccepted: (asset: UploadedAsset, label: string) => void; title?: string; disabled?: boolean; maxFiles?: number;
}) {
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [running, setRunning] = useState(false);
  const active = useRef<XMLHttpRequest | null>(null);
  const cancelled = useRef(false);
  const mounted = useRef(false);
  const callbackRef = useRef(onAccepted);
  callbackRef.current = onAccepted;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelled.current = true;
      active.current?.abort();
      active.current = null;
    };
  }, []);
  const setEntry = (key: string, update: Partial<QueueEntry>) => {
    if (!mounted.current) return;
    setEntries(current => current.map(item => item.key === key ? { ...item, ...update } : item));
  };
  const upload = (entry: QueueEntry) => new Promise<UploadedAsset>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    active.current = xhr;
    xhr.open("POST", "/api/catalog/manage/assets");
    xhr.withCredentials = true;
    xhr.timeout = 150_000;
    xhr.setRequestHeader("Content-Type", catalogUploadMime(entry.file));
    xhr.upload.onprogress = event => { if (event.lengthComputable) setEntry(entry.key, { progress: Math.round(100 * event.loaded / event.total) }); };
    xhr.onerror = () => reject(new Error("Network connection interrupted."));
    xhr.ontimeout = () => reject(new Error("Upload timed out after 150 seconds. Retry when the connection is ready."));
    xhr.onabort = () => reject(new Error("Upload cancelled."));
    xhr.onload = () => {
      let response: any;
      try { response = JSON.parse(xhr.responseText); } catch { response = {}; }
      if (xhr.status < 200 || xhr.status >= 300) reject(new Error(response.error || `Upload rejected (${xhr.status}).`));
      else resolve(response);
    };
    xhr.send(entry.file);
  });
  const runQueue = async (onlyKey?: string) => {
    const targets = entries.filter(item => (onlyKey ? item.key === onlyKey : true) && ["queued", "failed", "cancelled"].includes(item.status));
    if (!targets.length) return;
    const acceptAsset = callbackRef.current;
    const total = entries.reduce((sum, item) => sum + item.file.size, 0);
    if (entries.length > maxFiles || entries.length > CATALOG_LIMITS.batchFiles || total > CATALOG_LIMITS.batchBytes) {
      setEntries(current => current.map(item => targets.some(target => target.key === item.key) ? { ...item, status: "failed", error: `This batch exceeds ${Math.min(maxFiles, CATALOG_LIMITS.batchFiles)} files or 40 MB.` } : item));
      return;
    }
    cancelled.current = false;
    setRunning(true);
    for (const item of targets) {
      if (cancelled.current || !mounted.current) break;
      setEntry(item.key, { status: "uploading", progress: 0, error: undefined });
      try {
        const asset = await upload(item);
        if (!mounted.current || cancelled.current) break;
        setEntry(item.key, { status: "accepted", progress: 100, asset });
        acceptAsset(asset, item.label.trim() || item.file.name.replace(/\.[^.]+$/, ""));
      } catch (error) {
        if (!mounted.current) break;
        setEntry(item.key, { status: cancelled.current ? "cancelled" : "failed", error: error instanceof Error ? error.message : "Upload failed." });
      }
    }
    if (mounted.current && cancelled.current) setEntries(current => current.map(item => targets.some(target => target.key === item.key) && item.status === "queued" ? { ...item, status: "cancelled", error: "Cancelled before upload." } : item));
    active.current = null;
    if (mounted.current) setRunning(false);
  };
  const addFiles = (files: FileList | null) => {
    if (!files || running) return;
    const additions = Array.from(files).map(file => ({
      key: `${Date.now()}-${Math.random()}-${file.name}`, file, label: file.name.replace(/\.[^.]+$/, ""),
      status: "queued" as const, progress: 0,
      ...(!allowedMime.has(catalogUploadMime(file)) ? { status: "failed" as const, error: `Use ${mimeLabel} images only.` } : {}),
      ...(file.size > CATALOG_LIMITS.fileBytes ? { status: "failed" as const, error: "Each file must be 8 MB or smaller." } : {}),
    }));
    setEntries(current => {
      const combined = [...current, ...additions];
      if (combined.length > maxFiles || combined.length > CATALOG_LIMITS.batchFiles || combined.reduce((sum, item) => sum + item.file.size, 0) > CATALOG_LIMITS.batchBytes) {
        return combined.map(item => additions.some(addition => addition.key === item.key) ? { ...item, status: "failed" as const, error: `This batch exceeds ${Math.min(maxFiles, CATALOG_LIMITS.batchFiles)} files or 40 MB.` } : item);
      }
      return combined;
    });
  };
  const move = (index: number, delta: number) => setEntries(current => {
    const next = [...current], target = index + delta;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
  return <section className="space-y-3 rounded-2xl border border-blue-100 bg-blue-50/50 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold text-slate-900">{title}</h3><p className="text-xs text-slate-600">Up to {maxFiles} files / 40 MB per batch · 8 MB per file. Accepted formats: {mimeLabel}.</p></div>
      <label className={`inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 ${disabled || running ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}><Upload className="h-4 w-4" />Choose files<input type="file" multiple disabled={disabled || running || entries.length >= maxFiles} accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.jfif,.webp,.gif" className="sr-only" onChange={event => { addFiles(event.currentTarget.files); event.currentTarget.value = ""; }} /></label>
    </div>
    {entries.length > 0 && <div className="space-y-2">
      {entries.map((entry, index) => <div key={entry.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-blue-100 bg-white p-3">
        {entry.asset ? <img src={entry.asset.posterUrl} alt="" className="bb-art-paper h-12 w-12 rounded-lg bg-blue-50 object-contain" /> : <FileImage className="h-7 w-7 text-blue-600" />}
        <div className="min-w-0">
          <input disabled={running || entry.status === "accepted"} aria-label={`Label for ${entry.file.name}`} value={entry.label} onChange={event => setEntry(entry.key, { label: event.target.value })} className="w-full border-0 bg-transparent p-0 text-sm font-semibold focus:outline-none disabled:opacity-70" />
          <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
            <span className="truncate">{entry.file.name} · {(entry.file.size / 1024).toFixed(0)} KB</span>
            {entry.status === "uploading" && <span>{entry.progress}%</span>}
            {entry.status === "accepted" && <span className="inline-flex items-center gap-1 text-emerald-700"><Check className="h-3 w-3" />Accepted{entry.asset?.duplicate ? " · already stored" : ""}</span>}
            {entry.status === "queued" && <span>Ready to upload</span>}
            {entry.status === "failed" && <span className="inline-flex items-center gap-1 text-red-700"><CircleAlert className="h-3 w-3" />Failed: {entry.error}</span>}
            {entry.status === "cancelled" && <span>Cancelled · retry available</span>}
          </div>
          {entry.status === "uploading" && <div role="progressbar" aria-valuenow={entry.progress} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-1.5 rounded bg-blue-100"><div className="h-full rounded bg-primary transition-[width]" style={{ width: `${entry.progress}%` }} /></div>}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Move asset up" disabled={disabled || running || entries.some(item => item.status === "accepted") || index === 0} onClick={() => move(index, -1)} className="rounded p-1.5 hover:bg-blue-50 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
          <button type="button" aria-label="Move asset down" disabled={disabled || running || entries.some(item => item.status === "accepted") || index === entries.length - 1} onClick={() => move(index, 1)} className="rounded p-1.5 hover:bg-blue-50 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
          {(entry.status === "failed" || entry.status === "cancelled") && <button type="button" aria-label="Retry upload" disabled={disabled || running} onClick={() => void runQueue(entry.key)} className="rounded p-1.5 text-blue-700 hover:bg-blue-50"><RotateCcw className="h-4 w-4" /></button>}
          <button type="button" aria-label="Remove file from upload queue" disabled={disabled || running || entry.status === "accepted"} onClick={() => setEntries(current => current.filter(item => item.key !== entry.key))} className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>)}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={disabled || running || !entries.some(item => ["queued", "failed", "cancelled"].includes(item.status))} onClick={() => void runQueue()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{running ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Upload sequentially</button>
        {entries.some(item => item.status === "accepted") && !running && <button type="button" onClick={() => setEntries(current => current.filter(item => item.status !== "accepted"))} className="rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold">Clear accepted history</button>}
        {running && <button type="button" onClick={() => { cancelled.current = true; active.current?.abort(); }} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold"><X className="h-4 w-4" />Cancel remaining</button>}
      </div>
    </div>}
  </section>;
}
