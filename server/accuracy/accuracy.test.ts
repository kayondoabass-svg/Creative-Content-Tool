import test from "node:test";
import assert from "node:assert/strict";
import { calculate } from "./maths";
import { buildCalendar, dateOnly } from "./calendar";
import { buildMap } from "./geography";
import { checkSpelling } from "./spelling";
import { applyAccuracy, renderAccuracyItem, verifyAssertions, composeAccuracyFigures } from "./engine";
import { overlayCaption } from "./labels";
import { worksheetPages } from "../worksheet-export";

test("exact arithmetic, precedence, decimals, fractions and bounded powers", () => {
  for (const [expression, expected] of [["0.1 + 0.2", "3/10"], ["(7 + 3) * 8", "80"], ["1/3+1/6", "1/2"], ["-2^2", "-4"], ["2^-3", "1/8"], ["56÷7", "8"]]) {
    assert.equal(calculate(expression).answer, expected);
  }
  for (const expression of ["1/0", "0^0", "9^999", "process.exit()", "2**3", "1e9", "(".repeat(30) + "1" + ")".repeat(30), "9".repeat(200)]) assert.throws(() => calculate(expression));
});
test("Gregorian leap years, real dates, week starts and full calendar rows", () => {
  const cal = buildCalendar({ kind: "calendar", year: 2028, month: 2, weekStartsOn: 1 });
  assert.equal(cal.cells.filter(Boolean).length, 29);
  assert.equal(cal.cells.length % 7, 0);
  assert.equal(cal.weekdays[0], "Mon");
  assert.throws(() => dateOnly("2026-02-29"));
  assert.throws(() => buildCalendar({ kind: "calendar", year: 2026, month: 2, events: [{ day: 30, label: "No" }] }));
  assert.equal(dateOnly("2028-02-29").getUTCDay(), 2);
});
test("maps use local boundaries, validated codes and stored place names", () => {
  const map = buildMap({ kind: "map", countries: ["UGA", "VNM"] });
  assert.deepEqual(map.names, ["Uganda", "Vietnam"]);
  assert.match(map.svgBody, /<path/);
  assert.throws(() => buildMap({ kind: "map", countries: ["ZZZ"] }));
  assert.throws(() => buildMap({ kind: "map", countries: ["UGA"], labels: [{ lon: 999, name: "invented" }] }));
});
test("US English warnings do not auto-correct names or certify other locales", () => {
  const checked = checkSpelling(["The teacherr visited Hà Nội and Kampala."], "en-US", ["Kampala"]);
  assert(checked.words.includes("teacherr"));
  assert(!checked.words.includes("Hà"));
  assert(!checked.words.includes("Kampala"));
  assert.equal(checkSpelling(["colour"], "en-GB").supported, false);
  assert.equal(checkSpelling(["Xin chào"], "vi").supported, false);
});
test("false examples survive; supported incorrect assertions and keys block", async () => {
  assert.throws(() => verifyAssertions("7 × 8 = 54"));
  assert.throws(() => verifyAssertions("Monday, 2028-02-29"));
  verifyAssertions("Tuesday, 2028-02-29");
  await applyAccuracy({ title: "Quiz", statements: [{ text: "2+2=5", answer: false }], language: "en-US" });
  await assert.rejects(() => applyAccuracy({ title: "Quiz", statements: [{ text: "2+2=5", answer: true }] }));
  await assert.rejects(() => applyAccuracy({ title: "Quiz", questions: [{ question: "What is 7 × 8?", options: ["A) 54", "B) 56"], answer: "A" }] }));
  await applyAccuracy({ title: "Quiz", questions: [{ question: "What is 7 × 8?", options: ["A) 54", "B) 56"], answer: "B" }] });
});
test("precision figures persist in slides and worksheet export", async () => {
  const doc = await applyAccuracy({ title: "World", language: "en-US", slides: [{ title: "Uganda", content: ["Find Uganda."], accuracyItems: [{ kind: "map", countries: ["UGA"] }] }] });
  assert.match(doc.slides[0].image, /^data:image\/png;base64,/);
  assert.equal(doc.slides[0].images[0], doc.slides[0].image);
  assert.equal(doc.slides.length, 1);
  const worksheet = await applyAccuracy({ title: "Dates", layout: "writing", prompts: [{ text: "Describe February." }], accuracyItems: [{ kind: "calendar", year: 2028, month: 2 }] });
  assert.equal(worksheet.accuracyFigures.length, 1);
  assert(worksheetPages(worksheet).some(p => p.includes(worksheet.accuracyFigures[0].image)));
  const figure = await renderAccuracyItem({ kind: "math", expression: "24*3" });
  assert.deepEqual(figure.lines, ["24*3 = 72"]);
  const pupil = await renderAccuracyItem({ kind: "math", expression: "24*3" }, true);
  assert.deepEqual(pupil.lines, ["24*3 = ________"]);
  assert.equal(pupil.computedAnswer, "72");
  assert((await composeAccuracyFigures([figure.image, pupil.image])).length > 100);
  const labels = await overlayCaption(figure.image.split(",")[1], "Teacher's <lesson>", "No executable SVG is accepted.");
  assert(labels.length > 100);
});
test("oversized precision plans cannot allocate unlimited rendering work", async () => {
  await assert.rejects(() => applyAccuracy({ title: "Too many", accuracyItems: Array(5).fill({ kind: "math", expression: "1+1" }) }));
});
