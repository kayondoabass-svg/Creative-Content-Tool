import { z } from "zod";
export const calendarSchema = z.object({
  kind: z.literal("calendar"),
  year: z.number().int().min(1600).max(2400),
  month: z.number().int().min(1).max(12),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]).default(1),
  locale: z.string().max(35).default("en-GB"),
  events: z.array(z.object({ day: z.number().int().min(1).max(31), label: z.string().trim().min(1).max(80) })).max(12).default([]),
}).strict();
export function dateOnly(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Use an unambiguous YYYY-MM-DD date.");
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1600 || year > 2400) throw new Error("Supported Gregorian years are 1600–2400.");
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.toISOString().slice(0, 10) !== value) throw new Error("That date does not exist.");
  return date;
}
export function buildCalendar(raw: unknown) {
  const spec = calendarSchema.parse(raw);
  const first = dateOnly(`${spec.year}-${String(spec.month).padStart(2, "0")}-01`);
  const days = new Date(Date.UTC(spec.year, spec.month, 0)).getUTCDate();
  if (spec.events.some(e => e.day > days)) throw new Error("An event falls outside this month.");
  const blanks = (first.getUTCDay() - spec.weekStartsOn + 7) % 7;
  const length = Math.ceil((blanks + days) / 7) * 7;
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(spec.locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 7 + (i + spec.weekStartsOn) % 7))));
  return { ...spec, title: new Intl.DateTimeFormat(spec.locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(first), weekdays,
    cells: Array.from({ length }, (_, i) => i < blanks || i >= blanks + days ? null : i - blanks + 1),
    convention: "Gregorian calendar; date-only values computed in UTC (not a claim about the teacher's timezone or holidays)." };
}
