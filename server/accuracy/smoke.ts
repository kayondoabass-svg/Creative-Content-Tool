import assert from "node:assert/strict";
import { calculate } from "./maths";
import { buildCalendar } from "./calendar";
import { buildMap } from "./geography";
import { checkSpelling } from "./spelling";
import { renderAccuracyItem } from "./engine";
import { buildCalendarSequence, sequenceSpecFromPrompt } from "./calendar-sequence";
async function smoke() {
  assert.equal(calculate("0.1+0.2").answer, "3/10");
  assert.equal(buildCalendar({ kind: "calendar", year: 2028, month: 2 }).cells.filter(Boolean).length, 29);
  assert.deepEqual(buildMap({ kind: "map", countries: ["UGA"] }).names, ["Uganda"]);
  assert(checkSpelling(["teacherr"], "en-US").words.includes("teacherr"));
  assert.match((await renderAccuracyItem({ kind: "map", countries: ["VNM"] })).image, /^data:image\/png;base64,/);
  const sequence = buildCalendarSequence(sequenceSpecFromPrompt("Days of the week wheel"));
  assert.deepEqual(sequence.labels, ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
  assert.match((await renderAccuracyItem(sequence.spec)).image, /^data:image\/png;base64,/);
  console.log("PASS: Local calculator, month calendar, weekday renderer, dictionary and country-map checks passed. This does not certify arbitrary generated image lettering or all educational facts. No model API called.");
}
smoke().catch(() => { console.error("FAIL: Accuracy tools or reference files failed their production check. No website should be restarted."); process.exitCode = 1; });
