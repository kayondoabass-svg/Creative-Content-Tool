import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { FlashcardSet, FlashcardSnapshot } from "@shared/managed-flashcards";

type FlashcardItem = { id: string; label: string; media?: { imageUrl: string; posterUrl: string; animated: boolean } };
export function FlashcardView({ set, snapshot, layout = 4, orientation = "landscape", style = "cartoon" }: {
  set?: FlashcardSet; snapshot?: FlashcardSnapshot; layout?: 1 | 2 | 4; orientation?: "portrait" | "landscape"; style?: "cartoon" | "photo";
}) {
  const [reducedMotion, setReducedMotion] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [paused, setPaused] = useState(reducedMotion);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { setReducedMotion(media.matches); setPaused(media.matches); };
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const chosenStyle: "cartoon" | "photo" = snapshot ? snapshot.style : style;
  const cards: FlashcardItem[] = snapshot
    ? snapshot.words.map(word => ({ id: word.id, label: word.word, media: word.imageUrl ? { imageUrl: word.imageUrl, posterUrl: word.posterUrl || word.imageUrl, animated: word.animated } : undefined }))
    : (set?.cards || []).map(card => ({ id: card.id, label: card.label, media: card.variants[chosenStyle] }));
  const columns = layout === 1 ? "grid-cols-1" : layout === 2 ? "grid-cols-1 sm:grid-cols-2" : orientation === "portrait" ? "grid-cols-2" : "grid-cols-2 md:grid-cols-4";
  return <div className={`grid ${columns} gap-4`}>
    {cards.map((card, index) => <FlashcardCard key={`${card.id}-${index}`} card={card} style={chosenStyle} orientation={orientation} paused={paused} reducedMotion={reducedMotion} onTogglePaused={() => setPaused(value => !value)} />)}
  </div>;
}

function FlashcardCard({ card, style, orientation, paused, reducedMotion, onTogglePaused }: {
  card: FlashcardItem; style: "cartoon" | "photo"; orientation: "portrait" | "landscape"; paused: boolean; reducedMotion: boolean; onTogglePaused: () => void;
}) {
  const [failedSource, setFailedSource] = useState("");
  const media = card.media;
  const src = media ? media.animated && paused ? media.posterUrl : media.imageUrl : "";
  useEffect(() => { setFailedSource(""); }, [src]);
  return <article className="relative flex min-h-60 flex-col overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-sm" style={{ aspectRatio: orientation === "portrait" ? "3 / 4" : "4 / 3" }}>
    <div className="relative min-h-0 flex-1 bg-blue-50">
      {media && failedSource !== src ? <img src={src} onError={() => setFailedSource(src)} alt={card.label} className="absolute inset-0 h-full w-full object-contain p-4" /> :
        <div role="status" className="absolute inset-0 grid place-items-center px-5 text-center text-sm text-slate-600">{media ? `The ${style} illustration could not be loaded.` : `No ${style} artwork for this card.`}</div>}
      {media?.animated && <button type="button" onClick={onTogglePaused} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-blue-900 shadow" aria-label={paused ? "Play animation" : "Pause animation"}>{paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}{paused ? "Play" : "Pause"}{reducedMotion && paused ? " · reduced motion" : ""}</button>}
    </div>
    <div className="border-t border-blue-100 px-3 py-3 text-center"><h3 className="font-bold capitalize text-slate-800">{card.label}</h3></div>
  </article>;
}
