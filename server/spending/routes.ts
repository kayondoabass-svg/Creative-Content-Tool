import {json, type Express, type RequestHandler} from "express";
import type {Pool} from "pg";
import {SpendingStore} from "./store";
import {configureUsageStore, usageHealth} from "./observer";
import {BILLING_HEADER, billingRows, parseBillingCsv} from "./billing";

export async function registerSpending(app: Express, owner: RequestHandler, pool: Pool) {
  const store = new SpendingStore(pool);
  let ready = false;
  try {await store.initialize(); configureUsageStore(store); ready = true;}
  catch {console.error("[Spending] Ledger initialization failed. Reports will explicitly show unavailable.");}
  const requireReady: RequestHandler = (_req,res,next) => ready ? next() : void res.status(503).json({error:"Spending ledger unavailable. No exact cost can be reported."});
  app.get("/api/owner/spending", owner, requireReady, async (req,res) => {
    try {
      const end = typeof req.query.end === "string" ? new Date(req.query.end) : new Date();
      const start = typeof req.query.start === "string" ? new Date(req.query.start) : new Date(end.getTime()-30*86400000);
      if (!Number.isFinite(+start) || !Number.isFinite(+end) || start >= end || +end- +start > 3660*86400000) {
        res.status(400).json({error:"Choose a valid interval of up to ten years."}); return;
      }
      res.json({...await store.report(start.toISOString(),end.toISOString()),health:usageHealth()});
    } catch {res.status(503).json({error:"Spending data unavailable. No zero-cost assumption was made."});}
  });
  app.get("/api/owner/spending/billing-template", owner, (_req,res) => {
    res.type("text/csv").attachment("google-billing-template.csv").send(`${BILLING_HEADER}\n`);
  });
  app.post("/api/owner/spending/project", owner, requireReady, async (req,res) => {
    try {await store.setProject(req.body?.projectId); res.json({ok:true});}
    catch {res.status(400).json({error:"Could not configure project attribution. Use a valid Google project ID."});}
  });
  const billingJson=json({limit:"300kb"});
  app.post("/api/owner/spending/billing/columns",owner,requireReady,billingJson,(req,res)=>{
    try{res.json({columns:billingRows(req.body?.csv)[0]});}
    catch(e){res.status(400).json({error:e instanceof Error?e.message:"Invalid CSV."});}
  });
  for (const preview of [true,false]) {
    app.post(`/api/owner/spending/billing/${preview ? "preview" : "confirm"}`, owner, requireReady, billingJson, async (req,res) => {
      try {
        const bill = parseBillingCsv(req.body?.csv,{mapping:req.body?.mapping,constants:req.body?.constants});
        if (!preview) {
          if (req.body?.digest !== bill.digest || req.body?.confirmed !== true) throw new Error("Preview and explicitly confirm this report first.");
          await store.importBill(bill, req.body?.replace === true);
        }
        res.json(preview ? bill : {ok:true});
      } catch (e) {res.status(400).json({error:e instanceof Error ? e.message : "Billing import failed."});}
    });
  }
  return store;
}
