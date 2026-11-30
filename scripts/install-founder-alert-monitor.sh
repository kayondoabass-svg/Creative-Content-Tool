#!/usr/bin/env bash
# Installs ONLY BrightBoard's short-lived, independent founder-alert monitor.
set +x
set -euo pipefail
test "$(id -u)" = 0 || { echo "Run this BrightBoard-only installer as root."; exit 1; }
APP=/var/www/brightboardapp.com
NODE=/opt/brightboard-node22/bin/node
cd "$APP"
test -f .env
test -f dist/founder-alert-monitor.cjs
"$NODE" --check dist/founder-alert-monitor.cjs
"$NODE" --env-file=.env -e 'if(!process.env.AFROAI_EMAIL_API_KEY) {console.error("Existing AfroAI email delivery is not configured. No secret was printed."); process.exit(1)}'
PM2_BIN="$(command -v pm2)"
[[ "$PM2_BIN" =~ ^/[A-Za-z0-9_./-]+$ ]] || { echo "PM2 binary path needs a scoped review."; exit 1; }
command -v systemctl >/dev/null
PM2_DIR="${PM2_HOME:-/root/.pm2}"
test -S "$PM2_DIR/rpc.sock"
case "$PM2_DIR" in /root/.pm2) ;; *) echo "Unexpected PM2 home; stop for a scoped review."; exit 1 ;; esac
pm2 jlist | "$NODE" -e '
let input="";
process.stdin.on("data",chunk=>input+=chunk);
process.stdin.on("end",()=>{
  const app=JSON.parse(input).find(p=>p.name==="brightboard");
  if(!app || app.pm2_env.pm_cwd!==process.cwd() || !(Number(app.pm2_env.max_memory_restart)>0)) {
    console.error("BrightBoard working directory or memory-limit preflight failed. No private values were printed.");
    process.exit(1);
  }
});'
install -d -m 700 "$APP/.private" "$APP/.private/operational-alerts"
cat > /etc/systemd/system/brightboard-founder-alerts.service <<UNIT
[Unit]
Description=BrightBoard founder memory and API-credit alerts
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=root
WorkingDirectory=/var/www/brightboardapp.com
Environment=PM2_HOME=/root/.pm2
Environment="BRIGHTBOARD_PM2_BIN=$PM2_BIN"
Environment=PATH=/opt/brightboard-node22/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=/opt/brightboard-node22/bin/node --max-old-space-size=64 --env-file=/var/www/brightboardapp.com/.env /var/www/brightboardapp.com/dist/founder-alert-monitor.cjs
UMask=0077
TimeoutStartSec=90
MemoryMax=128M
Nice=10
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/var/www/brightboardapp.com/.private/operational-alerts /root/.pm2

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/brightboard-founder-alerts.timer <<'UNIT'
[Unit]
Description=Check BrightBoard founder alerts every minute

[Timer]
OnBootSec=1min
OnUnitActiveSec=1min
AccuracySec=5s
Unit=brightboard-founder-alerts.service

[Install]
WantedBy=timers.target
UNIT
chmod 644 /etc/systemd/system/brightboard-founder-alerts.service /etc/systemd/system/brightboard-founder-alerts.timer
systemd-analyze verify /etc/systemd/system/brightboard-founder-alerts.service /etc/systemd/system/brightboard-founder-alerts.timer
systemctl daemon-reload
systemctl enable --now brightboard-founder-alerts.timer
# Establish a fresh log baseline, then flush any confirmed new billing events.
systemctl start brightboard-founder-alerts.service
systemctl is-active brightboard-founder-alerts.timer
"$NODE" --env-file=.env dist/founder-alert-monitor.cjs --status
echo "PASS: BrightBoard-only alert timer enabled. Other websites and the app memory limit were not changed."
