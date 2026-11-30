/** Version identity for review state, not a security or ownership credential. */
export const LESSON_CONTRACT_VERSION = "lesson-contract-1";
export const CLASSROOM_THEME = Object.freeze({
  id: "brightboard-classroom-1", font: "Arial", ink: "172554",
  accent: "2563EB", background: "FFFFFF",
  instruction: "Keep one coherent classroom visual direction: consistent palette, lighting, illustration treatment and recurring characters across this lesson. Preserve selected photographic/animated style and intentional subject differences; never replace photographs with icons.",
});

// A bounded, deterministic change detector shared by previews and downloads.
// Ownership and permissions are enforced separately by the existing APIs.
export function lessonRevision(document: unknown): string {
  let first = 2166136261, second = 5381, nodes = 0;
  const add = (s: string) => { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); first = Math.imul(first ^ c, 16777619); second = Math.imul(second, 33) ^ c; } };
  function visit(value: any, depth: number) {
    if (++nodes > 20000 || depth > 24) throw new Error("This lesson is too complex to review safely.");
    if (value === null || typeof value !== "object") { add(JSON.stringify(value) ?? "undefined"); return; }
    if (Array.isArray(value)) { add("["); for (const child of value) { visit(child, depth + 1); add(","); } add("]"); return; }
    add("{");
    for (const key of Object.keys(value).sort()) {
      if (key === "accuracyReport" || key === "logoEditable") continue;
      add(JSON.stringify(key)); add(":"); visit(value[key], depth + 1); add(",");
    }
    add("}");
  }
  visit(document, 0);
  return `${(first >>> 0).toString(16)}-${(second >>> 0).toString(16)}-${nodes}`;
}

export function lessonReviewState(document: any) {
  const contract = document?.accuracyReport?.contract;
  if (!contract) return "legacy" as const;
  return contract.contentRevision === lessonRevision(document) ? "current" as const : "edited" as const;
}

export function outputImageSize(width: number, height: number, quality?: string) {
  if (![width, height].every(n => Number.isFinite(n) && n > 0 && n <= 8192))
    throw new Error("Invalid export dimensions.");
  const edge = quality === "4k" ? 3840 : quality === "hd" ? 2160 : Math.max(width, height) * 2;
  const scale = edge / Math.max(width, height);
  const output = {width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale))};
  if (Math.max(output.width, output.height) > 8192 || output.width * output.height > 16_000_000)
    throw new Error("This export exceeds the safe canvas budget. Use a smaller map or explicitly choose a supported bounded quality.");
  return output;
}
