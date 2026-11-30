import {alertStatus, alertDirectory} from "../server/service-alerts";
import {readMonitorState, runFounderAlertMonitor} from "../server/founder-alert-monitor";

if (process.argv.includes("--status")) {
  const state = readMonitorState(alertDirectory());
  console.log(JSON.stringify({monitorLastCheckedAt:state ? new Date(state.checkedAt).toISOString() : null, outbox:alertStatus()},null,2));
} else {
  void runFounderAlertMonitor().then(result => {
    console.log(JSON.stringify(result));
    if (result.memoryCheck !== "checked" || result.outbox.failed || result.outbox.unknown) process.exitCode = 1;
  }).catch(() => {console.error("[FounderAlerts] Monitor failed; private diagnostics suppressed.");process.exitCode=1;});
}
