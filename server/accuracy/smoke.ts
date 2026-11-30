import assert from "node:assert/strict";
import { calculate } from "./maths";
import { buildCalendar } from "./calendar";
import { buildMap } from "./geography";
import { checkSpelling } from "./spelling";
import { renderAccuracyItem } from "./engine";
import { buildCalendarSequence, sequenceSpecFromPrompt } from "./calendar-sequence";
import { classroomPosterFromPrompt } from "../../shared/classroom-poster";
import { buildClassroomPoster } from "./classroom-poster";
async function smoke() {
  assert.equal(calculate("0.1+0.2").answer, "3/10");
  assert.equal(buildCalendar({ kind: "calendar", year: 2028, month: 2 }).cells.filter(Boolean).length, 29);
  assert.deepEqual(buildMap({ kind: "map", countries: ["UGA"] }).names, ["Uganda"]);
  assert(checkSpelling(["teacherr"], "en-US").words.includes("teacherr"));
  assert.match((await renderAccuracyItem({ kind: "map", countries: ["VNM"] })).image, /^data:image\/png;base64,/);
  const sequence = buildCalendarSequence(sequenceSpecFromPrompt("Days of the week wheel"));
  assert.deepEqual(sequence.labels, ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
  assert.match((await renderAccuracyItem(sequence.spec)).image, /^data:image\/png;base64,/);
  const numbers = buildClassroomPoster(classroomPosterFromPrompt("i need an image about numbers from 1-20"));
  assert.deepEqual(numbers.entries.map(e => Number(e.letter)), Array.from({length: 20}, (_, i) => i + 1));
  for (const prompt of ["English alphabet chart", "Alphabet of social studies Grade 4"]) {
    const poster = buildClassroomPoster(classroomPosterFromPrompt(prompt));
    assert.equal(poster.entries.length, 26);
    assert.equal(new Set(poster.entries.map(e => e.word)).size, 26);
  }
  assert.match((await renderAccuracyItem(numbers.spec)).image, /^data:image\/png;base64,/);
  console.log("PASS: Local arithmetic, calendar, weekday, number/alphabet chart, dictionary and country-map component checks passed. Symbols are instructional; other AI artwork and curriculum facts are not universally certified. No model API called.");
}
smoke().catch(() => { console.error("FAIL: Accuracy tools or reference files failed their production check. No website should be restarted."); process.exitCode = 1; });
