import {useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {Card, CardContent, CardHeader, CardTitle, CardDescription} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {ownerReportRefreshOptions} from "@/lib/owner-reporting";

type Attempt = {
  id:string; jobId?:string; contentId?:number; contentType?:string; projectId?:string;
  startedAt:string; stage:string; model:string; actualModel?:string; status:string; httpStatus?:number;
  responseId?:string; width?:number; height?:number; imageSize?:string;
  usage?:{input:number;output:number;thinking:number;cached:number;imageOutput:number};
  pricing?:{nanoUsd:string|null;reason?:string;rateVersion:string;source:string;basis:string};
};
type Report = {
  start:string;end:string;requests:number;unpriced:number;calculatedUsd:string;attempts:Attempt[];truncated:boolean;
  health:{enabled:boolean;missedWrites:number};coverage:string;project:{project_id:string;configured_at:string}|null;
  imports:Array<{id:string;superseded:boolean;imported_at:string;record:any;comparison:any}>;
  jobs:Record<string,{requests:number;unpriced:number;nanos:string}>;
};
function useSpending(start?:string,end?:string) {
  const params=new URLSearchParams();if(start)params.set("start",start);if(end)params.set("end",end);
  return useQuery<Report>({queryKey:["/api/owner/spending",{start,end}],...ownerReportRefreshOptions,
    queryFn:async()=>{const r=await fetch(`/api/owner/spending?${params}`,{credentials:"include"});if(!r.ok)throw new Error("Spending unavailable");return r.json();}});
}
export function usd(nano:string|bigint) {
  const n=BigInt(nano), a=n<0n?-n:n;
  const whole=a/1000000000n, fraction=(a%1000000000n).toString().padStart(9,"0").replace(/0+$/,"");
  return `${n<0n?"-":""}$${whole}.${fraction.padEnd(2,"0")}`;
}
function expenseMeta(metadata?:string|null) {try{return JSON.parse(metadata||"{}");}catch{return {};}}
export function ExpenseCost({expense, fallback,start,end}:{expense:{metadata?:string|null;isAutomatic:boolean;category:string};fallback:string;start?:string;end?:string}) {
  const {data}=useSpending(start,end);
  const meta=expenseMeta(expense.metadata);
  if(meta.costBasis!=="usage-ledger") return <div className="text-right"><strong>{fallback}</strong>
    {expense.isAutomatic && ["gemini","openai"].includes(expense.category) && <p className="text-xs text-muted-foreground">Legacy estimate</p>}</div>;
  const job=data?.jobs?.[meta.jobId];
  const priced=job?job.requests-job.unpriced:0;
  return <div className="text-right"><strong>{priced?usd(job!.nanos):"Usage unavailable"}</strong>
    <p className="max-w-48 text-xs text-muted-foreground">{priced?`${priced}/${job!.requests} requests priced · calculated, not billed`:"See request ledger; no fixed cost guessed"}</p></div>;
}
export function OwnerSpending({start,end}:{start?:string;end?:string}) {
  const {data,isLoading,error}=useSpending(start,end), client=useQueryClient();
  const [csv,setCsv]=useState(""),[preview,setPreview]=useState<any>(null),[replace,setReplace]=useState(false);
  const [columns,setColumns]=useState<string[]>([]),[mapping,setMapping]=useState<Record<string,string>>({}),[constants,setConstants]=useState<Record<string,string>>({});
  const fields="project_id,service,sku,period_start,period_end,currency,gross_cost,credits,report_status".split(",");
  const [project,setProject]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  async function post(path:string,body:unknown) {
    const r=await fetch(`/api/owner/spending/${path}`,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const v=await r.json();if(!r.ok)throw new Error(v.error||"Request failed");return v;
  }
  async function act(fn:()=>Promise<void>) {setBusy(true);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"Request failed");}finally{setBusy(false);}}
  function downloadLedger() {
    if(!data)return;
    const text=JSON.stringify({...data,notice:"Calculated costs and imported billing are separate, not additive."},null,2);
    const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="brightboard-spending-evidence.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <Card data-testid="owner-spending">
    <CardHeader><CardTitle>API usage &amp; provider billing</CardTitle><CardDescription>Recorded usage priced at standard paid USD rates—not an invoice. Older fixed estimates remain below.</CardDescription></CardHeader>
    <CardContent className="space-y-5">
      {isLoading && <p>Loading recorded spending…</p>}
      {error && <p role="alert" className="text-destructive">Spending data unavailable. No zero-cost assumption was made.</p>}
      {data && <>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded border p-3"><p className="text-sm">Calculated from reported usage</p><strong className="break-all text-xl">{data.requests>0&&data.requests===data.unpriced?"Unavailable":usd(decimalNano(data.calculatedUsd))}</strong><p className="text-xs text-muted-foreground">{data.requests===0?"No recorded requests yet":`${data.requests-data.unpriced}/${data.requests} requests priced · known subtotal only`}</p></div>
          <div className="rounded border p-3"><p className="text-sm">Usage unavailable / unpriced</p><strong className="text-xl">{data.unpriced}</strong><p className="text-xs text-muted-foreground">Excluded from calculated subtotal—not assumed free.</p></div>
          <div className="rounded border p-3"><p className="text-sm">Provider-reported billing</p><strong>{data.imports.some(b=>!b.superseded)?"See imported periods below":"Not imported"}</strong><p className="text-xs text-muted-foreground">Separate evidence; never added to the same calculated usage.</p></div>
        </div>
        <p className="text-xs text-muted-foreground">Usage window: {new Date(data.start).toLocaleString()} – {new Date(data.end).toLocaleString()}. {data.coverage} Rates checked 1 December 2026; unknown rates remain unpriced.</p>
        {(!data.health.enabled || data.health.missedWrites>0) && <p role="alert" className="text-destructive">Recording gap detected: {data.health.missedWrites} writes failed in this process. This is not a complete spending total.</p>}
        <details><summary className="cursor-pointer font-medium">Request details, including failed or interrupted work</summary>
          <Button className="my-2" variant="outline" size="sm" onClick={downloadLedger}>Download spending evidence</Button>
          {data.truncated && <p>Showing the latest 500 requests. Subtotal includes all requests in this window.</p>}
          <div className="max-h-96 space-y-2 overflow-y-auto">
            {data.attempts.map(a=><div key={a.id} className="rounded border p-3 text-sm">
              <p className="font-medium">{a.contentType||"Auxiliary request"} · {a.stage} · {a.pricing?.nanoUsd!=null?usd(a.pricing.nanoUsd):"Usage unavailable / unpriced"}</p>
              <p className="break-all">{a.model}{a.actualModel&&a.actualModel!==a.model?` → ${a.actualModel}`:""} · {a.status}{a.httpStatus?` · HTTP ${a.httpStatus}`:""}</p>
              <p>{new Date(a.startedAt).toLocaleString()} · {a.width&&a.height?`${a.width} × ${a.height} actual pixels`:"Actual image dimensions not recorded"}{a.imageSize?` · requested ${a.imageSize}`:""}</p>
              {a.usage&&<p>Input {a.usage.input} · Output {a.usage.output} · Thinking {a.usage.thinking} · Cached input {a.usage.cached} · Image output tokens {a.usage.imageOutput}</p>}
              <p className="break-all text-xs text-muted-foreground">Job: {a.jobId||"not linked"} · Creation: {a.contentId||"not saved/linked"} · Project: {a.projectId||"not attributed"} · Response: {a.responseId||"not provided"}</p>
              <p className="text-xs text-muted-foreground">{a.pricing?.reason||a.pricing?.basis||"No complete provider usage received."} {a.pricing&&<a className="underline" href={a.pricing.source} target="_blank" rel="noreferrer">{a.pricing.rateVersion}</a>}</p>
            </div>)}
          </div>
        </details>
        <details><summary className="cursor-pointer font-medium">Configure project attribution</summary>
          <p className="my-2 text-sm">Current: {data.project?.project_id||"not configured"}. Enter the Google project owning BrightBoard’s API key—not the key itself. Applies only to new requests; older requests are never guessed.</p>
          <Label htmlFor="usage-project">Google project ID</Label><Input id="usage-project" value={project} onChange={e=>setProject(e.target.value)} maxLength={63}/>
          <Button className="mt-2" disabled={busy||!project} onClick={()=>act(async()=>{await post("project",{projectId:project});await client.invalidateQueries({queryKey:["/api/owner/spending"]});setMessage("Project attribution saved for future requests.");})}>Save project attribution</Button>
        </details>
        <details><summary className="cursor-pointer font-medium">Import Google billing evidence</summary>
          <p className="my-2 text-sm">Use the documented normalized CSV format from your Google billing export. One project, service, currency and UTC period per report; one aggregated row per SKU. Credits are signed (discounts negative). Dates use an exclusive period end. Import amounts as supplied by Google, not calculated lesson prices.</p>
          <a className="text-sm underline" href="/api/owner/spending/billing-template">Download CSV column template</a>
          <p className="my-2 break-words text-xs">Columns: project_id, service, sku, period_start, period_end, currency, gross_cost, credits, report_status. Service: Generative Language API. Status: preliminary or final. No invoice attachment or credential required.</p>
          <Input aria-label="Google billing CSV" type="file" accept=".csv,text/csv" onChange={e=>{const f=e.target.files?.[0];void act(async()=>{setPreview(null);setCsv("");setColumns([]);if(!f)return;if(f.size>256000)throw new Error("Maximum CSV size is 256 KB.");const text=await f.text();const v=await post("billing/columns",{csv:text});setColumns(v.columns);setMapping(Object.fromEntries(fields.map(k=>[k,v.columns.includes(k)?k:""])));setConstants({});setCsv(text);});}}/>
          {columns.length>0&&<div className="my-3 grid gap-2 sm:grid-cols-2">
            <p className="text-sm sm:col-span-2">Map your export columns, or enter a constant value for this entire report. Period dates are UTC and period_end is exclusive. Preview carefully before confirming.</p>
            {fields.map(field=><div key={field} className="rounded border p-2">
              <Label htmlFor={`billing-map-${field}`}>{field.replaceAll("_"," ")}</Label>
              <select id={`billing-map-${field}`} className="mt-1 w-full rounded border bg-background p-2 text-sm" value={mapping[field]||""} onChange={e=>{setPreview(null);setMapping({...mapping,[field]:e.target.value});}}>
                <option value="">Use a constant value</option>{columns.map(c=><option key={c} value={c}>{c}</option>)}
              </select>
              {!mapping[field]&&<Input className="mt-1" aria-label={`Constant ${field}`} value={constants[field]||""} maxLength={160} onChange={e=>{setPreview(null);setConstants({...constants,[field]:e.target.value});}}/>}
            </div>)}
          </div>}
          <Button className="mt-2" variant="outline" disabled={busy||!csv} onClick={()=>act(async()=>setPreview(await post("billing/preview",{csv,mapping,constants})))}>Preview report</Button>
          {preview&&<div className="my-3 space-y-2 rounded border p-3 text-sm">
            <p>{preview.project} · {preview.start} – {preview.end} UTC · {preview.reportStatus}</p>
            <p>Gross {preview.gross} {preview.currency} · Credits {preview.credits} · Net {preview.net} {preview.currency}</p>
            <label className="flex items-center gap-2"><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/>Replace an existing report for this exact period; retain its audit history.</label>
            <Button disabled={busy} onClick={()=>act(async()=>{await post("billing/confirm",{csv,mapping,constants,digest:preview.digest,confirmed:true,replace});setPreview(null);setCsv("");setColumns([]);await client.invalidateQueries({queryKey:["/api/owner/spending"]});setMessage("Provider billing report imported separately from calculated costs.");})}>Confirm billing import</Button>
          </div>}
        </details>
        {data.imports.map(b=><div key={b.id} className={`rounded border p-3 text-sm ${b.superseded?"opacity-60":""}`}>
          <strong>Provider-reported billing · {b.record.reportStatus}{b.superseded?" · Superseded (excluded) ":""}</strong>
          <p>{b.record.project} · {b.record.start} – {b.record.end} UTC · {b.record.service}</p>
          <p>Gross {b.record.gross} {b.record.currency} · Credits {b.record.credits} · Net {b.record.net} {b.record.currency}</p>
          <p className="text-xs">Imported {new Date(b.imported_at).toLocaleString()}. {b.record.reportStatus==="final"?"Owner-labelled final source report; not independently verified against an invoice.":"Preliminary Google report, subject to adjustments."}</p>
          {b.comparison?<><p>Recorded usage calculation: {b.comparison.calculatedUsd} USD · Difference: {b.comparison.differenceUsd} USD · {b.comparison.unpriced} unpriced requests</p><p className="text-xs text-muted-foreground">{b.comparison.note}</p></>:!b.superseded&&<p className="text-xs text-muted-foreground">No comparable attributed USD requests. No conversion or per-lesson allocation invented.</p>}
        </div>)}
      </>}
      {message&&<p role="status" className="text-sm">{message}</p>}
    </CardContent>
  </Card>;
}
function decimalNano(s:string):bigint {
  const [w,f=""]=s.split(".");return BigInt(w)*1000000000n+BigInt(f.padEnd(9,"0"));
}
