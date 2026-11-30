import type {ImageOptions} from "../shared/schema";
import {generateEducationalImage} from "./educationalImageService";
import {ACCURACY_INSTRUCTIONS, renderAccuracyItem, composeAccuracyFigures, verifyAssertions} from "./accuracy/engine";
import {requiresPrecisionImage} from "./accuracy/calendar-sequence";
import {compositeExactLogo, composeImageGrid, prepareExactLogo, resolveLogoPosition} from "./exactLogoService";

type PlanRequest = {messages: {role: string; content: string}[]; response_format: {type: string}; max_tokens: number; temperature: number};
type Planner = (request: PlanRequest) => Promise<{choices: {message: {content: string}}[]}>;

/** The existing planner branch, isolated from HTTP/auth/database setup.
 * The caller supplies the SAME text provider; this is not another provider.
 */
export async function generatePlannedImage(request: {
  prompt: string; context: string; title: string; options?: ImageOptions; referenceImage?: string; intentPrompt: string;
}, planImage: Planner) {
  const {prompt, context, title, options, referenceImage, intentPrompt} = request;
  if (!referenceImage || options?.logoMode === "exact") {
    const planned = await planImage({
      messages: [{role: "system", content: `Plan the requested educational image as JSON. ${ACCURACY_INSTRUCTIONS}
Return {"accuracyItems":[...],"headline":"","caption":"","language":"en-US"}. Set language to the actual language requested, not always English. Use a supported precision item for a country map, monthly calendar or arithmetic expression.
Use at most 4 items. For an ordinary photograph or illustration return empty accuracyItems, headline and caption; do not add unsolicited text. For other labelled artwork leave accuracyItems empty and return exactly the requested headline/caption (max 120/500 characters). All requested instructional text must be typeset separately, never painted into artwork. If a requested structured teaching chart cannot be represented by these tools, explain the limitation in unsupported instead of flattening it into a caption. Do not invent names, dates or coordinates.
Do not use country maps for city, river, historical or street maps. Return {"unsupported":"reason"} for a requested precision map/calendar you cannot represent using these tools. An ambiguous calendar year/month needs clarification, not a guess.`},
      {role: "user", content: prompt}], response_format: {type: "json_object"}, max_tokens: 2000, temperature: 0.1,
    });
    const plan = JSON.parse(planned.choices[0]?.message?.content || "{}");
    if (plan.unsupported) throw new Error(`This precision resource needs clarification: ${String(plan.unsupported).slice(0, 250)}`);
    if (!Array.isArray(plan.accuracyItems) || plan.accuracyItems.length > 4) throw new Error("The precision resource could not be planned safely.");
    if (plan.accuracyItems.length) {
      const backgrounds: string[] = [], images: string[] = [];
      const exact = options?.logoMode === "exact", logo = exact ? await prepareExactLogo(referenceImage) : undefined;
      const position = resolveLogoPosition(intentPrompt, options?.logoPosition);
      // Software renderers alone own the panel edge. Keep the selected quality.
      for (let variation = 0; variation < (options?.layout === "grid" ? 4 : 1); variation++) {
        const figures = [];
        for (const item of plan.accuracyItems) figures.push(await renderAccuracyItem(item, false, options, variation));
        const image = figures.length === 1 ? figures[0].image.split(",")[1] : await composeAccuracyFigures(figures.map(f => f.image), options);
        backgrounds.push(image);
        images.push(logo ? await compositeExactLogo(image, logo, options || {}, position) : image);
      }
      return {title, description: intentPrompt, b64_json: images.length === 1 ? images[0] : await composeImageGrid(images),
        ...(images.length === 4 ? {images} : {}), options,
        accuracyItems: plan.accuracyItems, language: typeof plan.language === "string" ? plan.language : "und",
        ...(exact ? {logoSources: {backgrounds, logo: referenceImage!}} : {})};
    }
    if (requiresPrecisionImage(prompt)) throw new Error("A supported precision specification is required; no AI-painted substitute was saved.");
    const headline = typeof plan.headline === "string" ? plan.headline : "";
    const caption = typeof plan.caption === "string" ? plan.caption : "";
    verifyAssertions(`${headline}\n${caption}`);
    const artwork = await generateEducationalImage(`${prompt}\nGenerate artwork only. NO lettering, words, labels or numerals: BrightBoard adds the requested text separately.`,
      context, title, options, referenceImage, undefined, intentPrompt, undefined, {headline, caption});
    return {...artwork, renderedLabels: {headline, caption}, language: typeof plan.language === "string" ? plan.language : "und"};
  }
  return generateEducationalImage(prompt, context, title, options, referenceImage);
}
