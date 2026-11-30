import {withBrightBoardBranding} from "./emailBranding";
import {deliverOwnerAlert} from "./owner-alerts";
import {serviceAlertEmail, type ServiceAlert} from "./service-alerts";

export class AlertDeliveryError extends Error {
  constructor(public disposition: "retry" | "unknown", public safeReason: string) {super(safeReason);}
}
export async function sendServiceAlert(event: ServiceAlert, request: typeof fetch = fetch, getKey: () => string | undefined = () => process.env.AFROAI_EMAIL_API_KEY) {
  const key = getKey();
  if (!key) throw new AlertDeliveryError("retry", "Email delivery is not configured");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    await deliverOwnerAlert(serviceAlertEmail(event), async (to, subject, html, text) => {
      const response = await request("https://afroaigroup.com/api/email-api/send", {
        method:"POST", redirect:"error", signal:controller.signal,
        headers:{"Content-Type":"application/json", Authorization:`Bearer ${key}`},
        body:JSON.stringify({from:process.env.AFROAI_EMAIL_FROM || "BrightBoard <noreply@brightboardapp.com>",
          to, subject, html:withBrightBoardBranding(html), text}),
      });
      if (!response.ok) {
        // A 5xx may happen after acceptance: automatic retries could duplicate
        // the email. Known explicit 4xx rejections can be retried safely.
        throw new AlertDeliveryError(response.status >= 500 ? "unknown" : "retry", `Email provider HTTP ${response.status}`);
      }
      const data = await response.json().catch(() => null);
      if (!data || data.success !== true) {
        throw new AlertDeliveryError(data?.success === false ? "retry" : "unknown", "Email provider did not clearly confirm acceptance");
      }
      return {success:true};
    });
  } catch (error) {
    if (error instanceof AlertDeliveryError) throw error;
    throw new AlertDeliveryError("unknown", "Email delivery timed out or was interrupted; check the founder inbox before retrying");
  } finally {clearTimeout(timeout);}
}
