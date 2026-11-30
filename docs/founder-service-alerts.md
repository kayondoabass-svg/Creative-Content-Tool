# Founder service alerts

Two founder-only email types use the existing AfroAI sender and server-controlled
`OWNER_NOTIFICATION_EMAIL` destination (or the existing founder fallback).
There is no new public endpoint, and no email is sent during a build or test.

## API credit

Google/Gemini generation requests, image requests, reference analysis and the
Google-compatible SDK clients inspect unsuccessful provider responses. Only
explicit insufficient-credit/insufficient-quota billing codes or disabled-billing
errors create an alert. A generic HTTP 429, RESOURCE_EXHAUSTED, daily/per-minute
quota, timeout or outage does not prove that paid credit has run out.

If the provider does not disclose an unambiguous billing reason, the application
cannot reliably identify an empty balance. The alert does not invent a balance.
It describes the rejected provider request, not an unverified customer charge.

## Memory

The separate systemd timer runs every minute without importing the app/database.
It reads only BrightBoard's PM2 metrics and newly appended log data. It warns at
80% of the actual PM2 memory cap and reports new Node.js heap failures, explicit
BrightBoard PM2 memory restarts, and kernel OOM kills linked to the previously
observed BrightBoard PID. An ordinary deployment/restart alone is not an OOM.

Installation establishes a baseline so old heap errors are not reported as a
fresh incident. Failures between checks that leave no readable memory indicator
cannot be certified. Whole-VPS/network failure cannot email from that same VPS.

## Private delivery state

The app and monitor share `.private/operational-alerts` in the app working
directory. This ignored folder must survive git resets and must never be served
publicly or included in backups intended for public sharing. Files are owner-only
and contain only bounded, allowlisted operational metadata; no prompts, generated
documents, credentials or customer identities.

There is at most one email per alert category in each fixed 30-minute UTC window.
Warnings and confirmed memory failures have separate categories so a warning does
not suppress a subsequent crash alert. Delivery has an atomic claim. Explicit
rejections retry up to three times with five-minute spacing. Timeouts, 5xx,
unclear acceptance and abandoned send claims become `unknown` instead of being
automatically resent. Inspect the inbox before manually retrying unknown events.
`sent` means provider acceptance, not proof of inbox delivery. Settled events are
retained seven days; ambiguous deliveries remain available for review for 30 days.

## VPS activation

After deploying the matching release:

```bash
cd /var/www/brightboardapp.com
bash scripts/install-founder-alert-monitor.sh
```

The installer requires the existing Node 22, PM2 daemon and AfroAI email key.
It creates only `brightboard-founder-alerts.service` and its timer. It does not
restart another website, change the BrightBoard app memory limit, change `.env`,
replace the database, or modify the footer or generation quality.

Read-only checks:

```bash
systemctl status brightboard-founder-alerts.timer --no-pager
journalctl -u brightboard-founder-alerts.service -n 20 --no-pager
/opt/brightboard-node22/bin/node --env-file=.env dist/founder-alert-monitor.cjs --status
```

No artificial alert emails are sent on activation. Delivery is tested with an
injected local transport; an actual inbox-delivery test requires a deliberate
real email. Never paste `.env`, PM2's full JSON or raw provider error bodies.
