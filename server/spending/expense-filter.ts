export function expenseBounds(query: Record<string, unknown>, now = new Date()) {
  const start = typeof query.startDate === "string" ? new Date(query.startDate) : new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
  const end = typeof query.endDate === "string" ? new Date(query.endDate) : new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1));
  // New clients send exclusive ISO timestamps. Preserve inclusive date-only
  // endDate compatibility for existing report callers.
  if (typeof query.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.endDate)) end.setUTCDate(end.getUTCDate()+1);
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || start >= end) throw new Error("Invalid expense date range.");
  // Manual expenses are calendar dates stored at UTC midnight, not generation
  // instants. Keep them on their entered day even for UTC-minus browsers.
  const from=typeof query.calendarFrom==="string"?query.calendarFrom:start.toISOString().slice(0,10);
  const to=typeof query.calendarTo==="string"?query.calendarTo:new Date(+end-1).toISOString().slice(0,10);
  const valid=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
  if(!valid(from)||!valid(to)||from>to)throw new Error("Invalid expense calendar range.");
  return {start,end,manualStart:new Date(`${from}T00:00:00Z`),manualEnd:new Date(Date.parse(`${to}T00:00:00Z`)+86400000)};
}
