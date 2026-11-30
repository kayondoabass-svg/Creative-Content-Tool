import sharp from "sharp";
import type {ImageOptions} from "../../shared/schema";
import {buildClassroomPoster, renderClassroomPoster} from "./classroom-poster";
import {renderCalendarSequence, sequenceSchema} from "./calendar-sequence";
import {classroomPosterSchema} from "../../shared/classroom-poster";
import {generateGeminiImage} from "../geminiImageService";
import {assertGenerationActive, generationDeadline, memoizeGenerationImage} from "../generation-budget";
import {imageProviderSettings} from "../image-settings";
import {verifyImageResult, reviewArtworkBatch, ArtworkReviewError} from "../reference-input";

export const hasGeneratedArtwork = (options: ImageOptions) => options.style === "reallife" || options.quality === "3d";

function artDirection(options: ImageOptions) {
  return options.quality === "3d"
    ? `${options.style === "reallife" ? "Photorealistic" : "Animated"} three-dimensional rendered object, convincing volume, physical materials, perspective and studio lighting`
    : "Real-life photograph of a real physical subject, natural textures, realistic proportions and camera lighting. Not a cartoon, vector icon or drawing. Do not turn the subject into a toy replica; if the requested subject itself is a toy, photograph that real toy";
}

export async function precisionBackdrop(kind: string, options: ImageOptions, generate = generateGeminiImage) {
  const settings = imageProviderSettings(options);
  return memoizeGenerationImage(`photo-backdrop:${JSON.stringify([kind, options.style, options.quality, options.layout])}`, async () => {
    assertGenerationActive();
    const result = await generate(
      `${artDirection(options)}. A quiet classroom tabletop with a clean wooden display surface and softly out-of-focus classroom surroundings. Leave the central area empty. Decorative background for a ${kind} resource; no charts, maps, divisions, facts, letters, numbers, captions, symbols, signs, watermarks or logos. Software adds every educational element separately.`,
      undefined, Math.min(generationDeadline(), Date.now() + 150_000), settings);
    const image = result.data[0]?.b64_json;
    if (!image) throw new Error("The selected artwork style could not be generated. No plain-diagram substitute was saved.");
    await verifyImageResult(image);
    return (await sharp(Buffer.from(image, "base64")).png().toBuffer()).toString("base64");
  });
}

export async function renderStyledPrecision(raw: unknown, options: ImageOptions = {}, variation = 0, generate = generateGeminiImage, review = reviewArtworkBatch) {
  const poster = classroomPosterSchema.safeParse(raw);
  const spec = poster.success ? poster.data : sequenceSchema.parse(raw);
  const maxEdge = options.layout === "grid"
    ? options.quality === "4k" ? 1920 : options.quality === "hd" ? 1080 : undefined : undefined;
  const styled = hasGeneratedArtwork(options);
  return memoizeGenerationImage(`styled-precision:${JSON.stringify([spec, options.style, options.quality, options.layout, variation])}`, async () => {
    if (poster.success) {
      const resource = buildClassroomPoster(poster.data);
      const pictures: Record<string, string> = {};
      let unit: string | undefined;
      let artworkReview;
      if (styled && poster.data.topic !== "numbers") {
        const artwork: string[] = await Promise.all(resource.entries.map(entry =>
          memoizeGenerationImage(`entry-photo:${JSON.stringify([poster.data.topic, entry, options.style, options.quality === "3d"])}`, async () => {
            assertGenerationActive();
            const subject = entry.word === "Question"
              ? "A realistic scene of a learner raising a hand to ask a question, representing asking for information. No speech bubbles or writing."
              : entry.meaning
              ? `A single recognizable physical illustration of "${entry.word}", meaning: ${entry.meaning}. For an abstract concept, use a realistic physical teaching prop or scene that represents that definition. Do not invent geographic or historical facts.`
              : `One clearly recognizable ${entry.word}.`;
            const response = await generate(`${artDirection(options)}. ${subject} Isolated central subject with a quiet plain background. This picture goes in ONE assigned alphabet cell. No letters, text, numerals, labels, captions, logos, other alphabet objects or collage. Do not draw an alphabet chart.`,
              undefined, Math.min(generationDeadline(), Date.now() + 220_000), {imageSize: "1K", aspectRatio: "1:1"});
            const image = response.data[0]?.b64_json;
            if (!image) throw new Error(`The picture for ${entry.word} could not be created. No icon substitute or incomplete alphabet was saved.`);
            await verifyImageResult(image);
            // Native 1K sources exceed the rendered cell's needs even in a 4K
            // completed chart. Downsample, never fake a 4K photo by enlarging it.
            const tile = await sharp(Buffer.from(image, "base64")).resize(384, 384, {fit: "contain", withoutEnlargement: true, background: "white"}).png().toBuffer();
            return tile.toString("base64");
          })));
        artwork.forEach((image, i) => { pictures[resource.entries[i].letter] = image; });
        const cells = () => resource.entries.map(entry => ({id: entry.letter, subject: entry.word, image: pictures[entry.letter]}));
        try { artworkReview = await review(cells(), artDirection(options)); }
        catch (error) {
          if (!(error instanceof ArtworkReviewError) || error.ids.length > 2) throw error;
          // At most two replacement pictures, once, sharing the original job's
          // deadline and image slots. Successful cells are never regenerated.
          for (const id of error.ids) {
            const entry = resource.entries.find(e => e.letter === id)!;
            pictures[id] = await memoizeGenerationImage(`entry-repair:${JSON.stringify([poster.data.topic, id, options.style, options.quality === "3d"])}`, async () => {
              assertGenerationActive();
              const response = await generate(`${artDirection(options)}. Repair ONE assigned picture of ${entry.word}${entry.meaning ? `, meaning ${entry.meaning}` : ""}. Make the subject unmistakable. Isolated on a plain background. No writing, letters, numbers, watermarks, logos, collages or other alphabet objects.`,
                undefined, Math.min(generationDeadline(), Date.now() + 150_000), {imageSize: "1K", aspectRatio: "1:1"});
              const image = response.data[0]?.b64_json;
              if (!image) throw new Error("The picture repair did not produce an image.");
              await verifyImageResult(image);
              return (await sharp(Buffer.from(image, "base64")).resize(384, 384, {fit: "contain", background: "white"}).png().toBuffer()).toString("base64");
            });
          }
          artworkReview = await review(cells(), artDirection(options));
        }
      }
      if (styled && poster.data.countObjects && poster.data.end > 0) {
        const subject = poster.data.countUnit.toLowerCase();
        const unitImage = await memoizeGenerationImage<string>(`counting-unit:${subject}:${options.style}:${options.quality === "3d"}`, async () => {
          const response = await generate(`${artDirection(options)}. Exactly ONE whole ${subject}, alone and fully visible. No second object, slices, reflection, collage, writing, numbers, labels or logos. Plain white background.`,
            undefined, Math.min(generationDeadline(), Date.now() + 150_000), {imageSize: "1K", aspectRatio: "1:1"});
          const image = response.data[0]?.b64_json;
          if (!image) throw new Error("The single-apple photograph could not be created.");
          await verifyImageResult(image);
          return (await sharp(Buffer.from(image, "base64")).resize(384, 384, {fit: "contain", background: "white"}).png().toBuffer()).toString("base64");
        });
        unit = unitImage;
        artworkReview = await review([{id: "count-unit", subject: `one whole ${subject}`, image: unitImage, singleUnit: true}], artDirection(options));
      }
      const background = styled && poster.data.topic === "numbers" ? await precisionBackdrop("number chart", options, generate) : undefined;
      const result = await renderClassroomPoster(poster.data, variation, {quality: options.quality, maxEdge,
        artwork: styled ? {pictures, background, photographic: true, unit: unit ?? (poster.data.end === 0 ? "" : undefined)} : undefined});
      return {...result, artworkGenerated: styled, artworkReview};
    }
    const background = styled ? await precisionBackdrop("calendar vocabulary", options, generate) : undefined;
    return {...await renderCalendarSequence(spec, variation, {quality: options.quality, maxEdge, background}), artworkGenerated: styled};
  });
}
