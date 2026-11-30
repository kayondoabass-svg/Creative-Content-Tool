import fs from "node:fs";
import path from "node:path";
// @ts-ignore d3-geo is bundled into the production server.
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { z } from "zod";
export const mapSchema = z.object({ kind: z.literal("map"), countries: z.array(z.string().regex(/^[A-Z]{3}$/)).min(1).max(12)
  .refine(ids => new Set(ids).size === ids.length, "Country identities must be unique.") }).strict();
let dataset: any;
export function countries() {
  return dataset ||= JSON.parse(fs.readFileSync(path.resolve("server/accuracy/data/countries.geojson"), "utf8"));
}
export const escapeXml = (s: string) => s.replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]!));
export function projectCountryLabel(properties: any, projection: (point: [number, number]) => number[] | null) {
  const lon = properties.LABEL_X, lat = properties.LABEL_Y;
  if (typeof lon !== "number" || typeof lat !== "number" || !Number.isFinite(lon) || !Number.isFinite(lat) ||
      Math.abs(lon) > 180 || Math.abs(lat) > 90) throw new Error("The geographic source has missing or invalid label coordinates.");
  const point = projection([lon, lat]);
  if (!point || !point.every(Number.isFinite) || point[0] < 0 || point[0] > 1000 || point[1] < 0 || point[1] > 560)
    throw new Error("The geographic label could not be projected onto this map.");
  return point;
}
export function buildMap(raw: unknown, variation = 0) {
  const spec = mapSchema.parse(raw);
  const data = countries();
  const code = (f: any) => f.properties.ISO_A3_EH !== "-99" ? f.properties.ISO_A3_EH : f.properties.ADM0_A3;
  const selected = [...new Set(spec.countries)].map(id => {
    const found = data.features.find((f: any) => code(f) === id);
    if (!found) throw new Error(`Country ${id} is not represented in the installed 1:110m map. Do not invent a boundary.`);
    return found;
  });
  const projection = geoNaturalEarth1().fitExtent([[20, 55], [730, 540]], data);
  const draw = geoPath(projection);
  const colors = ["#0f766e", "#1d4ed8", "#7e22ce", "#be123c"];
  const shapes = data.features.map((f: any) => `<path d="${draw(f) || ""}" fill="${selected.includes(f) ? colors[variation % 4] : "#e2e8f0"}" stroke="#64748b" stroke-width=".5"/>`).join("");
  const labels = selected.map((f: any, i: number) => {
    const p = projectCountryLabel(f.properties, projection);
    const y = 75 + i * 38;
    const name = f.properties.NAME_EN || f.properties.NAME;
    return `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#b91c1c"/><path d="M${p[0]},${p[1]} L745,${y - 4}" stroke="#b91c1c" stroke-width=".6" fill="none"/><text x="750" y="${y}" font-size="12" fill="#0f172a">${escapeXml(`${i + 1}. ${name}`)}</text>`;
  }).join("");
  return { svgBody: shapes + labels, names: selected.map((f: any) => f.properties.NAME_EN || f.properties.NAME),
    source: "Natural Earth, 1:110m admin-0, public domain; generalized present-day boundaries, including disputed areas. Not for navigation or definitive sovereignty claims." };
}
