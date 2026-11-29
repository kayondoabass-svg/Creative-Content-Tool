import fs from "node:fs";
import path from "node:path";
// @ts-ignore d3-geo is bundled into the production server.
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { z } from "zod";
export const mapSchema = z.object({ kind: z.literal("map"), countries: z.array(z.string().regex(/^[A-Z]{3}$/)).min(1).max(12) }).strict();
let dataset: any;
export function countries() {
  return dataset ||= JSON.parse(fs.readFileSync(path.resolve("server/accuracy/data/countries.geojson"), "utf8"));
}
export const escapeXml = (s: string) => s.replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]!));
export function buildMap(raw: unknown) {
  const spec = mapSchema.parse(raw);
  const data = countries();
  const code = (f: any) => f.properties.ISO_A3_EH !== "-99" ? f.properties.ISO_A3_EH : f.properties.ADM0_A3;
  const selected = [...new Set(spec.countries)].map(id => {
    const found = data.features.find((f: any) => code(f) === id);
    if (!found) throw new Error(`Country ${id} is not represented in the installed 1:110m map. Do not invent a boundary.`);
    return found;
  });
  const projection = geoNaturalEarth1().fitExtent([[20, 55], [980, 540]], data);
  const draw = geoPath(projection);
  const shapes = data.features.map((f: any) => `<path d="${draw(f) || ""}" fill="${selected.includes(f) ? "#0f766e" : "#e2e8f0"}" stroke="#64748b" stroke-width=".5"/>`).join("");
  const labels = selected.map((f: any) => {
    const p = projection([f.properties.LABEL_X, f.properties.LABEL_Y]);
    return p ? `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#b91c1c"/><text x="${p[0] + 5}" y="${p[1]}" font-size="14" paint-order="stroke" stroke="white" stroke-width="3" fill="#0f172a">${escapeXml(f.properties.NAME_EN || f.properties.NAME)}</text>` : "";
  }).join("");
  return { svgBody: shapes + labels, names: selected.map((f: any) => f.properties.NAME_EN || f.properties.NAME),
    source: "Natural Earth, 1:110m admin-0, public domain; generalized present-day boundaries, including disputed areas. Not for navigation or definitive sovereignty claims." };
}
