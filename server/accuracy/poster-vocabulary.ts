import {
  Apple, Volleyball, Cat, Dog, Egg, Fish, Guitar, House, IceCreamCone,
  GlassWater, KeyRound, Leaf, Moon, Nut, Pencil, CircleHelp,
  Rabbit, Sun, TreeDeciduous, Umbrella, Watch, Sprout, Building2,
  Compass, Vote, Globe2, Flag, Scale, Crown, LibraryBig, Map,
  Waves, Users, Route, School, TrainFront, CalendarDays,
  type LucideIcon,
} from "lucide-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

type Entry = Readonly<{letter: string; word: string; icon: LucideIcon | keyof typeof drawings; meaning?: string}>;
// Small literal diagrams, not model-generated bitmaps. Every key has one meaning.
const drawings = {
  orange: '<g stroke="#9a3412" stroke-width="1"><circle cx="12" cy="14" r="8" fill="#fb923c"/><path d="M12 6V3" stroke="#78350f"/><path d="M12 5q3-6 9-3-3 5-9 3" fill="#22c55e" stroke="#15803d"/></g>',
  juice: '<g stroke="#334155" stroke-width="1"><path d="m6 7 2 15h8l2-15z" fill="#fdba74"/><path d="M5 7h14M12 17l3-15h6" fill="none" stroke="#c2410c" stroke-width="1.5"/><path d="M8 12h8l-1 8H9z" fill="#fb923c" stroke="none"/></g>',
  xylophone: '<g stroke="#334155" stroke-width="1"><path d="M3 21 21 3M5 23 23 5"/><path d="M2 6h4v15H2z" fill="#ef4444"/><path d="M6 5h4v14H6z" fill="#f59e0b"/><path d="M10 4h4v13h-4z" fill="#facc15"/><path d="M14 3h4v12h-4z" fill="#22c55e"/><path d="M18 2h4v11h-4z" fill="#3b82f6"/></g>',
  yoyo: '<g stroke="#334155" stroke-width="1.2"><path d="M12 1c-7 2 8 5 0 10" fill="none"/><ellipse cx="12" cy="16" rx="8" ry="6" fill="#fb7185"/><ellipse cx="10" cy="16" rx="6" ry="6" fill="#fda4af"/><circle cx="10" cy="16" r="2" fill="white"/></g>',
  zipper: '<g stroke="#334155" stroke-width="1"><path d="M6 1h12v22H6z" fill="#dbeafe"/><path d="M11 1h2v22h-2z" fill="#64748b"/><path d="M8 4h7M9 7h7M8 10h7M9 13h7M8 16h7M9 19h7" stroke-width="2"/><rect x="9" y="4" width="6" height="8" rx="2" fill="#fbbf24"/><rect x="11" y="6" width="2" height="3" fill="white"/></g>',
  equator: '<g fill="none" stroke="#334155" stroke-width="1"><circle cx="12" cy="12" r="10" fill="#dbeafe"/><ellipse cx="12" cy="12" rx="5" ry="10"/><path d="M3 8h18M3 16h18"/><path d="M2 12h20" stroke="#dc2626" stroke-width="2.5"/></g>',
  island: '<g stroke="#334155" stroke-width="1"><path d="M1 19q3-2 6 0t6 0t10 0M1 22q3-2 6 0t6 0t10 0" fill="none" stroke="#0284c7"/><ellipse cx="12" cy="17" rx="9" ry="3" fill="#fde68a"/><path d="M11 17 13 6" fill="none" stroke="#92400e" stroke-width="2"/><path d="M13 6Q6 0 4 8q5-3 9-2Q20 0 22 8q-6-3-9-2Q8 9 7 12q1-6 6-6" fill="#16a34a"/></g>',
  neighbourhood: '<g stroke="#334155" stroke-width="1" fill="#bfdbfe"><path d="M1 11 5 7l4 4v8H1zM8 7l5-5 5 5v12H8zM16 12l4-4 3 4v7h-7z"/><path d="M4 14h2v5H4zM12 12h3v7h-3zM19 15h2v4h-2z" fill="white"/></g>',
  queue: '<g fill="#60a5fa" stroke="#334155" stroke-width=".8"><circle cx="4" cy="6" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="20" cy="6" r="2"/><path d="M2 10h4v7H2zM10 10h4v7h-4zM18 10h4v7h-4z"/><path d="M3 17v5m2-5v5m6-5v5m2-5v5m6-5v5m2-5v5" stroke-width="1.6"/></g>',
  village: '<g stroke="#334155" stroke-width="1" fill="#fed7aa"><path d="M1 14 6 9l5 5v7H1zM13 14l5-5 5 5v7H13z"/><path d="M5 17h2v4H5zM17 17h2v4h-2z" fill="white"/><path d="M12 14V6" fill="none"/><circle cx="12" cy="5" r="4" fill="#86efac"/></g>',
  xaxis: '<g stroke="#94a3b8" stroke-width=".5"><path d="M4 1v21M9 1v21M14 1v21M19 1v21M1 4h21M1 9h21M1 14h21M1 19h21"/><path d="M4 1v19" stroke="#334155" stroke-width="1.2"/><path d="M2 19h20m-3-2 3 2-3 2" stroke="#dc2626" stroke-width="2"/></g><text x="19" y="15" font-family="DejaVu Sans" font-size="5" fill="#dc2626">x</text>',
  zone: '<g stroke="#334155" stroke-width="1"><path d="M1 1h22v22H1z" fill="#e2e8f0"/><path d="M1 1h11v11H1z" fill="#93c5fd"/><path d="M12 1h11v11H12z" fill="#fde68a"/><path d="M1 12h22v11H1z" fill="#86efac"/><path d="M3 3h7v7H3z" fill="none" stroke="#1d4ed8" stroke-width="2"/></g>',
} as const;

function entries(rows: Array<[string, Entry["icon"], string?]>): ReadonlyArray<Entry> {
  if (rows.length !== 26) throw new Error("A reviewed English alphabet must have exactly 26 entries.");
  const result = rows.map(([word, icon, meaning], i) => ({letter: String.fromCharCode(65 + i), word, icon, meaning}));
  if (new Set(result.map(e => e.word.toLowerCase())).size !== 26 || result.some(e => !e.word.toUpperCase().startsWith(e.letter)))
    throw new Error("Alphabet words must be unique and match their initial letter.");
  return Object.freeze(result.map(e => Object.freeze(e)));
}
export const everydayAlphabet = entries([
  ["Apple", Apple], ["Ball", Volleyball], ["Cat", Cat], ["Dog", Dog], ["Egg", Egg], ["Fish", Fish],
  ["Guitar", Guitar], ["House", House], ["Ice cream", IceCreamCone], ["Juice", "juice"],
  ["Key", KeyRound], ["Leaf", Leaf], ["Moon", Moon], ["Nut", Nut], ["Orange", "orange"],
  ["Pencil", Pencil], ["Question", CircleHelp], ["Rabbit", Rabbit], ["Sun", Sun],
  ["Tree", TreeDeciduous], ["Umbrella", Umbrella], ["Volleyball", Volleyball], ["Watch", Watch],
  ["Xylophone", "xylophone"], ["Yo-yo", "yoyo"], ["Zipper", "zipper"],
]);
// Editorially checked starter vocabulary, not an official national curriculum.
// Icons are instructional symbols; definitions make abstract associations explicit.
export const socialStudiesAlphabet = entries([
  ["Agriculture", Sprout, "Growing crops and raising animals."],
  ["Building", Building2, "A structure where people live or work."],
  ["Compass", Compass, "An instrument used to find direction."],
  ["Democracy", Vote, "Government in which people have a say."],
  ["Equator", "equator", "An imaginary line halfway between the poles."],
  ["Flag", Flag, "A symbol used by a country or group."],
  ["Globe", Globe2, "A spherical model of Earth."],
  ["Home", House, "A place where someone lives."],
  ["Island", "island", "Land surrounded by water."],
  ["Justice", Scale, "Fair treatment under laws and rules."],
  ["Kingdom", Crown, "A country ruled by a king or queen."],
  ["Library", LibraryBig, "A place to read or borrow books."],
  ["Map", Map, "A representation of a place or area."],
  ["Neighbourhood", "neighbourhood", "An area where people live near each other."],
  ["Ocean", Waves, "A very large body of salt water."],
  ["Population", Users, "The people living in a place."],
  ["Queue", "queue", "People waiting in a line for their turn."],
  ["Road", Route, "A route people use to travel on land."],
  ["School", School, "A place where people learn together."],
  ["Transport", TrainFront, "Moving people or goods between places."],
  ["Urban", Building2, "Relating to a town or city."],
  ["Village", "village", "A small settlement where people live."],
  ["Water", GlassWater, "A natural resource people need to live."],
  ["X-axis", "xaxis", "The horizontal axis on a coordinate grid."],
  ["Year", CalendarDays, "Twelve months in the Gregorian calendar."],
  ["Zone", "zone", "An area set apart for a purpose."],
]);

export function vocabularyIcon(entry: Entry, color: string): string {
  if (typeof entry.icon === "string")
    return `<svg width="92" height="92" viewBox="0 0 24 24">${drawings[entry.icon]}</svg>`;
  return renderToStaticMarkup(createElement(entry.icon, {width: 92, height: 92, color, strokeWidth: 1.5}));
}
