export function localMonthRange(now = new Date()) {
  const year = now.getFullYear(), month = now.getMonth();
  const day = (n:number) => String(n).padStart(2,"0");
  return {from:`${year}-${day(month+1)}-01`,to:`${year}-${day(month+1)}-${day(new Date(year,month+1,0).getDate())}`};
}
export function monthRange(month:string) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Choose a valid month.");
  const [y,m]=month.split("-").map(Number);
  return localMonthRange(new Date(y,m-1,1,12));
}
export function expensePeriod(from:string,to:string) {
  const valid=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  if(!valid(from)||!valid(to)||from>to)throw new Error("Choose valid dates with From on or before To.");
  const a=new Date(`${from}T00:00:00`),b=new Date(`${to}T00:00:00`);
  b.setDate(b.getDate()+1);
  return {start:a.toISOString(),end:b.toISOString()};
}
export function formatExpenseDate(value:string,automatic:boolean) {
  const date=new Date(value);
  // Date-only strings represent a calendar date, not a UTC instant to shift.
  return date.toLocaleDateString(undefined,!automatic||/^\d{4}-\d{2}-\d{2}$/.test(value)?{timeZone:"UTC"}:undefined);
}
