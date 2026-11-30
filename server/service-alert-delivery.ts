import {readdirSync, renameSync, statSync, unlinkSync} from "node:fs";
import path from "node:path";
import {AlertDeliveryError, sendServiceAlert} from "./service-alert-mail";
import {alertDirectory, prepareAlertDirectory, readAlertRecord, writeAlertRecord, type ServiceAlert} from "./service-alerts";

export async function flushServiceAlerts(directory = alertDirectory(), send: (event: ServiceAlert) => Promise<void> = sendServiceAlert, now = Date.now()) {
  prepareAlertDirectory(directory);
  const counts = {sent:0, retry:0, unknown:0, failed:0};
  // Leftover claims are ambiguous after a monitor crash, never silently re-send.
  for (const name of readdirSync(directory)) {
    if (/^[a-f0-9]{64}\.sending$/.test(name) && now - statSync(path.join(directory,name)).mtimeMs > 120000) {
      try {renameSync(path.join(directory,name),path.join(directory,name.replace(".sending",".unknown")));} catch {}
    }
  }
  for (const name of readdirSync(directory).filter(n => /^[a-f0-9]{64}\.pending$/.test(n)).slice(0, 4)) {
    const source = path.join(directory, name);
    let record;
    try {record = readAlertRecord(source);}
    catch {try {renameSync(source,source.replace(".pending",".failed"));} catch {} counts.failed++; continue;}
    if ((record.retryAt || 0) > now) continue;
    const claimed = source.replace(".pending", ".sending");
    try {renameSync(source,claimed);} catch {continue;}
    record.attempts++;
    writeAlertRecord(claimed, record);
    try {
      await send(record.event);
      renameSync(claimed, source.replace(".pending",".sent"));
      counts.sent++;
    } catch (error) {
      const retry = error instanceof AlertDeliveryError && error.disposition === "retry";
      record.lastError = error instanceof AlertDeliveryError ? error.safeReason : "Ambiguous email delivery";
      if (retry && record.attempts < 3) {
        record.retryAt = now + 5 * 60000;
        writeAlertRecord(claimed, record);
        renameSync(claimed, source); counts.retry++;
      } else {
        writeAlertRecord(claimed, record);
        renameSync(claimed, source.replace(".pending", retry ? ".failed" : ".unknown"));
        if (retry) counts.failed++; else counts.unknown++;
      }
    }
  }
  // Bounded private state retention. Keep uncertain deliveries for manual
  // review; prune only settled markers/events older than seven days.
  for (const name of readdirSync(directory)) {
    const age = now - statSync(path.join(directory,name)).mtimeMs;
    if ((/^[a-f0-9]{64}\.(seen|sent|failed)$/.test(name) && age > 7 * 86400000) ||
        (/^[a-f0-9]{64}\.unknown$/.test(name) && age > 30 * 86400000)) {
      try {unlinkSync(path.join(directory,name));} catch {}
    }
  }
  return counts;
}
