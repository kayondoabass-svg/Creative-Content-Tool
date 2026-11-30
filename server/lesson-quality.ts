import sharp from "sharp";
import {createHash} from "node:crypto";
import {CLASSROOM_THEME, LESSON_CONTRACT_VERSION, lessonRevision} from "../shared/lesson-quality";
import {buildClassroomPoster} from "./accuracy/classroom-poster";
import {buildCalendarSequence} from "./accuracy/calendar-sequence";
import type {ImageOptions} from "../shared/schema";

/** Additive finalization of the existing accuracy report, not a second engine. */
export async function finalizeLessonQuality(document: any, type: string, selection: ImageOptions = {}) {
  const assets: {id: string; mime: string; width: number; height: number}[] = [];
  const seen = new Set<string>();
  let nodes = 0, figures = 0;
  const checked: string[] = ["document structure"];
  async function walk(value: any, path = "result", depth = 0): Promise<void> {
    if (++nodes > 20000 || depth > 24) throw new Error("The lesson exceeds the safe quality-check budget.");
    if (typeof value === "string") {
      const encoded = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(value);
      const raw = path === "result.b64_json" || /^result\.images\.\d+$/.test(path) ? value.replace(/^data:image\/[^;]+;base64,/, "") : encoded?.[2];
      if (!raw) return;
      if (raw.length > 48_000_000) throw new Error("A generated asset exceeds the safe compressed size.");
      const id = createHash("sha256").update(raw).digest("hex");
      if (seen.has(id)) return;
      seen.add(id);
      if (seen.size > 100) throw new Error("Use fewer illustrations in one lesson.");
      const metadata = await sharp(Buffer.from(raw, "base64"), {limitInputPixels: 40_000_000}).metadata();
      if (!metadata.width || !metadata.height || !["png","jpeg","webp"].includes(metadata.format || "") || (metadata.pages || 1) > 1)
        throw new Error("A generated image is not a supported single-frame asset.");
      if (encoded && encoded[1] !== metadata.format) throw new Error("The image file encoding does not match its declared type.");
      assets.push({id, mime: `image/${metadata.format}`, width: metadata.width, height: metadata.height});
      return;
    }
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { for (const [i, child] of value.entries()) await walk(child, `${path}.${i}`, depth + 1); return; }
    if (value.kind === "poster" && typeof value.image === "string") {
      if (!value.spec || !Array.isArray(value.entries)) throw new Error("A rendered poster is missing its checked specification or entries.");
      const expected = buildClassroomPoster(value.spec).entries;
      if (JSON.stringify(value.entries) !== JSON.stringify(expected)) throw new Error("The poster's labels, coverage or word associations changed after rendering.");
      figures++; checked.push("poster coverage, order and canonical words");
    }
    if (value.kind === "sequence" && typeof value.image === "string") {
      if (!value.spec || !Array.isArray(value.lines)) throw new Error("Calendar vocabulary is missing its checked specification or labels.");
      const expected = buildCalendarSequence(value.spec).labels;
      if (JSON.stringify(value.lines) !== JSON.stringify(expected)) throw new Error("The calendar vocabulary no longer matches its checked sequence.");
      figures++; checked.push("calendar vocabulary order");
    }
    for (const [key, child] of Object.entries(value)) {
      if (key === "accuracyReport" || key === "logoSources") continue;
      await walk(child, `${path}.${key}`, depth + 1);
    }
  }
  await walk(document);
  if (type === "image" && !assets.length) throw new Error("The image result has no downloadable checked file.");
  document.visualTheme = CLASSROOM_THEME;
  const report = document.accuracyReport || {};
  report.contract = {
    version: LESSON_CONTRACT_VERSION, tool: type, language: document.language || "und",
    selection: {...selection}, themeId: CLASSROOM_THEME.id, assets,
    deterministicChecks: [...new Set(checked)], checkedFigures: figures,
    visualReview: document.artworkReview || {status: "needs-review", scope: "No general-purpose visual/factual certification. Review generated subjects, lettering and teaching context."},
    remainingReview: ["Curriculum facts, word-problem interpretation, generated artwork and local phonics/accent context require teacher review."],
    ...(type === "storyboard" ? {videoOutput: {width: 1280, height: 720, kind: "slideshow"}} : {}),
    contentRevision: lessonRevision(document),
  };
  document.accuracyReport = report;
  return document;
}
