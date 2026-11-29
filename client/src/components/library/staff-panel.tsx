import { useEffect, useState } from "react";
import { Activity, Check, Copy, LoaderCircle, Shield, UserPlus, X } from "lucide-react";
import { catalogRequest } from "@/lib/managed-catalog";

type Permissions = { edit: boolean; publish: boolean; delete: boolean };
type StaffRecord = { id: string; email: string; userId?: string; permissions: Permissions; revoked: boolean; createdAt: string };
type ActivityRecord = { id: string; actorId: string; actorLabel?: string; action: string; setId: string; createdAt: string };
const defaultPermissions = { edit: true, publish: false, delete: false };
export function StaffPanel() {
  const [staff, setStaff] = useState<StaffRecord[]>([]);
  const [activity, setActivity] = useState<ActivityRecord[]>([]);
  const [email, setEmail] = useState("");
  const [permissions, setPermissions] = useState<Permissions>(defaultPermissions);
  const [invitePath, setInvitePath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = async () => {
    setError(""); setBusy(true);
    try {
      const [staffResult, activityResult] = await Promise.all([
        catalogRequest<{ staff: StaffRecord[] }>("/api/owner/library/staff"),
        catalogRequest<{ activity: ActivityRecord[] }>("/api/owner/library/activity"),
      ]);
      setStaff(staffResult.staff || []); setActivity(activityResult.activity || []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load the staff panel."); }
    finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, []);
  const savePermissions = async (record: StaffRecord, next: Permissions) => {
    setError("");
    try { await catalogRequest(`/api/owner/library/staff/${record.id}`, { method: "PUT", body: JSON.stringify({ permissions: next }) }); setStaff(current => current.map(item => item.id === record.id ? { ...item, permissions: next } : item)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update permissions."); }
  };
  const invite = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice(""); setInvitePath("");
    try {
      const result = await catalogRequest<{ invitation: StaffRecord; acceptPath: string }>("/api/owner/library/staff", { method: "POST", body: JSON.stringify({ email: email.trim(), permissions }) });
      setStaff(current => [result.invitation, ...current.filter(item => item.id !== result.invitation.id)]);
      setInvitePath(result.acceptPath); setEmail(""); setNotice("Invitation created. Share the acceptance path directly with this person.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create the invitation."); }
    finally { setBusy(false); }
  };
  const revoke = async (record: StaffRecord) => {
    if (!window.confirm(`Revoke library access for ${record.email}? This does not delete their account.`)) return;
    try { await catalogRequest(`/api/owner/library/staff/${record.id}`, { method: "DELETE" }); setStaff(current => current.map(item => item.id === record.id ? { ...item, revoked: true } : item)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not revoke access."); }
  };
  return <section className="space-y-5">
    <header className="flex items-start justify-between gap-4"><div><p className="bb-eyebrow">Founder controls</p><h2 className="bb-display mt-1 text-2xl font-bold">Staff access & activity</h2><p className="mt-1 text-sm text-muted-foreground">Grant only the permissions each colleague needs. Invites are paths to share manually; no email is sent.</p></div><button type="button" onClick={() => void load()} disabled={busy} className="rounded-lg border p-2" aria-label="Refresh staff and activity">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />}</button></header>
    <form onSubmit={invite} className="grid gap-4 rounded-2xl border border-blue-100 bg-blue-50/60 p-4 lg:grid-cols-[1fr_auto] lg:items-end">
      <label className="text-sm font-semibold">Staff email<input required type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="teacher@school.org" className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal" /></label>
      <div className="flex flex-wrap items-center gap-3">
        <PermissionChoices value={permissions} onChange={setPermissions} />
        <button disabled={busy || !email.trim()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"><UserPlus className="h-4 w-4" />Create invite</button>
      </div>
    </form>
    {invitePath && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950"><Check className="h-4 w-4" /><span>Acceptance path: <code className="font-semibold">{invitePath}</code></span><button type="button" onClick={() => { void navigator.clipboard.writeText(new URL(invitePath, window.location.origin).href).then(() => setNotice("Invitation path copied.")); }} className="ml-auto inline-flex items-center gap-1 rounded-md border border-emerald-300 px-2 py-1"><Copy className="h-3.5 w-3.5" />Copy path</button></div>}
    {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <div className="overflow-hidden rounded-2xl border border-blue-100">
      <div className="flex items-center justify-between bg-blue-50 px-4 py-3"><h3 className="font-semibold">Library staff</h3><span className="text-xs text-muted-foreground">{staff.length} records</span></div>
      {busy && !staff.length ? <div className="space-y-3 p-4"><div className="h-12 animate-pulse rounded-lg bg-muted" /><div className="h-12 animate-pulse rounded-lg bg-muted" /></div> :
        staff.length ? <div className="divide-y">{staff.map(record => <div key={record.id} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-center"><div className="min-w-0"><p className="truncate font-semibold">{record.email}</p><p className="text-xs text-muted-foreground">{record.revoked ? "Access revoked" : record.userId ? "Accepted" : "Invitation pending"} · Added {new Date(record.createdAt).toLocaleDateString()}</p></div><PermissionChoices disabled={record.revoked} value={record.permissions} onChange={next => void savePermissions(record, next)} compact />{!record.revoked && <button type="button" onClick={() => void revoke(record)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700"><X className="h-3.5 w-3.5" />Revoke</button>}</div>)}</div> :
          <div className="p-8 text-center"><Shield className="mx-auto h-7 w-7 text-primary" /><p className="mt-2 font-semibold">No library staff yet</p><p className="text-sm text-muted-foreground">Invite a colleague above to delegate set editing.</p></div>}
    </div>
    <div className="overflow-hidden rounded-2xl border border-blue-100">
      <div className="bg-blue-50 px-4 py-3"><h3 className="font-semibold">Recent library activity</h3></div>
      {activity.length ? <ul className="divide-y">{activity.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><span><strong>{item.action}</strong> · set <code>{item.setId}</code> <span className="text-muted-foreground">by {item.actorLabel || item.actorId}</span></span><time className="text-xs text-muted-foreground">{new Date(item.createdAt).toLocaleString()}</time></li>)}</ul> : <p className="p-6 text-sm text-muted-foreground">No activity has been recorded yet.</p>}
    </div>
  </section>;
}

function PermissionChoices({ value, onChange, disabled = false, compact = false }: { value: Permissions; onChange: (next: Permissions) => void; disabled?: boolean; compact?: boolean }) {
  return <div className={`flex flex-wrap gap-x-3 gap-y-1 ${compact ? "text-xs" : "text-xs"}`}>
    {(["edit", "publish", "delete"] as const).map(key => <label key={key} className="inline-flex items-center gap-1.5 capitalize"><input type="checkbox" checked={value[key]} disabled={disabled} onChange={() => onChange(toggle(value, key))} className="accent-primary" />{key}</label>)}
  </div>;
}
function toggle(value: Permissions, key: keyof Permissions): Permissions { return { ...value, [key]: !value[key] }; }
