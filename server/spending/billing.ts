import {createHash} from "node:crypto";
import {decimalToNano, nanoToDecimal} from "./pricing";

export const BILLING_HEADER = "project_id,service,sku,period_start,period_end,currency,gross_cost,credits,report_status";
// Explicit normalized export format. Not an arbitrary invoice/CSV parser.
export function billingRows(csv: unknown) {
  if (typeof csv !== "string" || Buffer.byteLength(csv) > 256_000) throw new Error("Upload a CSV smaller than 256 KB.");
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (c === '"') {
      if (quoted && csv[i + 1] === '"') {field += '"'; i++;}
      else if (!quoted && field) throw new Error("Invalid CSV quoting.");
      else quoted = !quoted;
    } else if (c === "," && !quoted) {row.push(field); field = "";}
    else if (c === "\n" && !quoted) {row.push(field.replace(/\r$/, "")); if (row.some(Boolean)) rows.push(row); row = []; field = "";}
    else field += c;
  }
  if (quoted) throw new Error("Unclosed CSV quote.");
  row.push(field.replace(/\r$/, "")); if (row.some(Boolean)) rows.push(row);
  if (!rows.length) throw new Error("The CSV is empty.");
  rows[0][0]=rows[0][0].replace(/^\uFEFF/,"");
  if (new Set(rows[0]).size!==rows[0].length || rows[0].some(h=>!h||h.length>160)) throw new Error("CSV column headers must be unique, nonempty and at most 160 characters.");
  return rows;
}
export function parseBillingCsv(csv: unknown, options?: {mapping?:Record<string,string>;constants?:Record<string,string>}) {
  const all=billingRows(csv), headers=all.shift()!, fields=BILLING_HEADER.split(",");
  let rows=all;
  if(options?.mapping || options?.constants) {
    rows=rows.map(row=>fields.map(field=>{
      const column=options.mapping?.[field];
      if(column && headers.includes(column))return row[headers.indexOf(column)]??"";
      const value=options.constants?.[field];
      if(typeof value!=="string"||value.length>160)throw new Error(`Map a column or provide a value for ${field}.`);
      return value;
    }));
  } else if(headers.join(",")!==BILLING_HEADER) throw new Error(`Required columns: ${BILLING_HEADER}. Use column mapping for other export formats.`);
  if (!rows.length || rows.length > 500) throw new Error("Provide 1–500 billing rows.");
  const normalized = rows.map(c => {
    if (c.length !== 9) throw new Error("Every row must have nine columns.");
    const [project, service, sku, start, end, currency, gross, credits, reportStatus] = c.map(s => s.trim());
    if (!/^[a-z][a-z0-9-]{4,62}$/.test(project) || !service || !sku || service.length > 100 || sku.length > 160)
      throw new Error("A valid project, service and SKU are required.");
    if (!/^Generative Language API$/i.test(service)) throw new Error("Only Generative Language API billing rows are supported.");
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Use a three-letter currency code.");
    if (![start, end].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d) || start >= end)
      throw new Error("Use valid UTC dates with an exclusive period_end after period_start.");
    if (!["preliminary", "final"].includes(reportStatus)) throw new Error("report_status must be preliminary or final.");
    const g = decimalToNano(gross), credit = decimalToNano(credits);
    return {project, service: "Generative Language API", sku, start, end, currency, gross: nanoToDecimal(g), credits: nanoToDecimal(credit), net: nanoToDecimal(g + credit), reportStatus};
  }).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const first = normalized[0];
  if (normalized.some(r => ["project", "service", "start", "end", "currency", "reportStatus"].some(k => (r as any)[k] !== (first as any)[k])))
    throw new Error("One import must cover one project, service, currency, period and report status.");
  if (new Set(normalized.map(r => r.sku)).size !== normalized.length) throw new Error("Aggregate duplicate SKU rows before import.");
  return {
    ...first, rows: normalized,
    gross: nanoToDecimal(normalized.reduce((n,r) => n + decimalToNano(r.gross), 0n)),
    credits: nanoToDecimal(normalized.reduce((n,r) => n + decimalToNano(r.credits), 0n)),
    net: nanoToDecimal(normalized.reduce((n,r) => n + decimalToNano(r.net), 0n)),
    digest: createHash("sha256").update(JSON.stringify(normalized)).digest("hex"),
  };
}
