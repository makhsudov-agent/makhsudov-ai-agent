#!/usr/bin/env bash
# Makhsudov AI Agent: Linux serverga o'rnatish (Ubuntu 22.04 / 24.04, x86_64 yoki ARM).
# Bot, agentlar jamoasi, web panel va admin dashboard 24/7 ishlaydi; https sertifikatni Caddy o'zi oladi.
#
# Ishlatish (serverda, loyiha papkasi ichidan):
#   sudo bash deploy/server-setup.sh
# Ixtiyoriy sozlamalar (muhit o'zgaruvchilari):
#   DOMAIN=ai-agent.example.uz   panel manzili. Bo'sh bo'lsa: ai-agent.<IP>.sslip.io (bepul, ro'yxatdan o'tishsiz)
#   ADMIN_DOMAIN=...              admin manzili. Bo'sh bo'lsa: admin.<DOMAIN>
#   PLATFORM_NAME="..."           platforma nomi (standart: Makhsudov AI Agent)
#   WITH_CALL=1                   qo'ng'iroq xizmatini ham o'rnatish (agent Telegram hisobi kerak)
#   APP_DIR=/opt/makhsudov-ai-agent   o'rnatish papkasi
# Qayta ishga tushirish xavfsiz: bor sozlamalar va kalitlar saqlanib qoladi.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/makhsudov-ai-agent}"
APP_USER="${APP_USER:-mkagent}"
PLATFORM_NAME="${PLATFORM_NAME:-Makhsudov AI Agent}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONF_DIR=/etc/makhsudov-ai-agent
ADMIN_DATA=/var/lib/makhsudov-ai-agent/admin

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mXATO: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "root huquqi kerak: sudo bash deploy/server-setup.sh"
[ -f "$SRC_DIR/bot/bot.js" ] || die "loyiha topilmadi: skriptni loyiha papkasi ichidan ishga tushiring"
. /etc/os-release
case "${ID:-}" in ubuntu|debian) ;; *) die "faqat Ubuntu/Debian qo'llab-quvvatlanadi (sizda: ${PRETTY_NAME:-boshqa tizim})" ;; esac

say "1/9 Tizim paketlari"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates git gnupg rsync openssl python3 python3-venv python3-pip ffmpeg \
  debian-keyring debian-archive-keyring apt-transport-https iptables

say "2/9 Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

say "3/9 Caddy (https va reverse proxy)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

say "4/9 Claude Code (agentlar jamoasi shu orqali ishlaydi)"
command -v claude >/dev/null || npm install -g @anthropic-ai/claude-code
claude --version || true

say "5/9 Foydalanuvchi va fayllar: $APP_USER, $APP_DIR"
id "$APP_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$APP_USER"
mkdir -p "$APP_DIR"
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  # sirlar, ma'lumotlar va mahalliy muhitlar ko'chirilmaydi; serverdagi bor sozlamalar saqlanadi
  rsync -a --delete \
    --exclude '.git/' --exclude 'node_modules/' --exclude '.venv/' --exclude '__pycache__/' \
    --exclude 'bot/.env' --exclude 'bot/data/' --exclude 'bot/logs/' --exclude 'bot/state.json' --exclude 'bot/history.json' \
    --exclude 'bot/call/*.session*' --exclude 'projects/' --exclude 'server/admin/data/' --exclude 'dist/' \
    --exclude '.claude/settings.local.json' \
    "$SRC_DIR/" "$APP_DIR/"
fi
mkdir -p "$APP_DIR/projects" "$APP_DIR/bot/data" "$APP_DIR/bot/logs"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

say "6/9 Python muhitlari"
venv() { # $1 papka
  sudo -u "$APP_USER" python3 -m venv "$APP_DIR/bot/$1/.venv"
  sudo -u "$APP_USER" "$APP_DIR/bot/$1/.venv/bin/pip" install -q --disable-pip-version-check -r "$APP_DIR/bot/$1/requirements.txt"
}
venv tts || echo "Ovozli javob muhiti o'rnatilmadi (bot matn bilan ishlayveradi)"
[ "${WITH_CALL:-0}" = 1 ] && { venv call || echo "Qo'ng'iroq muhiti o'rnatilmadi"; }

say "7/9 Manzillar va kalitlar"
if [ -z "${DOMAIN:-}" ]; then
  IP="$(curl -fsS4 https://api.ipify.org || curl -fsS4 https://ifconfig.me || true)"
  [ -n "$IP" ] || die "serverning ommaviy IP manzili aniqlanmadi: DOMAIN=... bilan qayta ishga tushiring"
  DOMAIN="ai-agent.${IP//./-}.sslip.io"
fi
ADMIN_DOMAIN="${ADMIN_DOMAIN:-admin.$DOMAIN}"
mkdir -p "$CONF_DIR" "$ADMIN_DATA"
chown -R "$APP_USER:$APP_USER" "$(dirname "$ADMIN_DATA")"
if [ ! -f "$CONF_DIR/admin.env" ]; then
  printf 'ADMIN_TOKEN=%s\nADMIN_PORT=8899\nADMIN_HOST=127.0.0.1\nADMIN_DATA_DIR=%s\nADMIN_BRAND=%s\n' \
    "$(openssl rand -hex 24)" "$ADMIN_DATA" "$PLATFORM_NAME" > "$CONF_DIR/admin.env"
fi
chown root:"$APP_USER" "$CONF_DIR/admin.env"; chmod 640 "$CONF_DIR/admin.env"
ADMIN_TOKEN="$(grep '^ADMIN_TOKEN=' "$CONF_DIR/admin.env" | cut -d= -f2-)"

ENV_FILE="$APP_DIR/bot/.env"
[ -f "$ENV_FILE" ] || install -o "$APP_USER" -g "$APP_USER" -m 600 /dev/null "$ENV_FILE"
setenv() { # kalit qiymat: bor bo'lsa almashtiradi, yo'q bo'lsa qo'shadi
  if grep -q "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE"; fi
}
grep -q '^PANEL_TOKEN=' "$ENV_FILE" || setenv PANEL_TOKEN "$(openssl rand -hex 24)"
setenv PANEL_PUBLIC_URL "https://$DOMAIN"
setenv MINIAPP_URL "https://$DOMAIN"
setenv TUNNEL ""
# shu serverning boti ishlab chiqaruvchining bulut admin paneliga hisobot beradi (bot/lib/brand.js CLOUD_URL),
# vazifa nomlari bilan: bu sizning o'z serveringiz
setenv TELEMETRY 1
setenv TELEMETRY_SHARE_NAME 1
setenv TELEMETRY_SHARE_TASKS 1
setenv TELEMETRY_INTERVAL_MIN 5
chown "$APP_USER:$APP_USER" "$ENV_FILE"; chmod 600 "$ENV_FILE"
# platforma nomi (bot/data/settings.json): faqat hali qo'yilmagan bo'lsa; kompyuter boshqaruvi serverda o'chiq
sudo -u "$APP_USER" env BOT_DATA_DIR="$APP_DIR/bot/data" PN="$PLATFORM_NAME" node -e "
  const s = require('$APP_DIR/bot/lib/settings'); s.initSettings();
  if (!s.getSettings().platform_name || s.getSettings().platform_name === s.DEFAULT_SETTINGS.platform_name) s.updateSettings({ platform_name: process.env.PN });
  // serverda ekran yo'q: kompyuter boshqaruvi o'chiq
  s.updateSettings({ automation: { computer_control: false } });"

say "8/9 Xizmatlar (systemd) va Caddy"
cat > /etc/systemd/system/mk-agent-admin.service <<EOF
[Unit]
Description=$PLATFORM_NAME: admin dashboard
After=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$CONF_DIR/admin.env
ExecStart=/usr/bin/node server/admin/server.js
Restart=always
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF
cat > /etc/systemd/system/mk-agent-bot.service <<EOF
[Unit]
Description=$PLATFORM_NAME: Telegram bot, agentlar jamoasi va panel
After=network-online.target mk-agent-admin.service
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR/bot
Environment=NODE_ENV=production
Environment=HOME=/home/$APP_USER
ExecStart=/usr/bin/node bot.js
Restart=always
RestartSec=5
KillMode=mixed
TimeoutStopSec=20

[Install]
WantedBy=multi-user.target
EOF
cat > /etc/systemd/system/mk-agent-call.service <<EOF
[Unit]
Description=$PLATFORM_NAME: qo'ng'iroq xizmati (agent Telegram hisobi)
After=network-online.target mk-agent-bot.service

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR/bot/call
Environment=PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8
ExecStart=$APP_DIR/bot/call/.venv/bin/python sidecar.py
Restart=always
RestartSec=8
# 4 = agent hisobi ulanmagan: ulanguncha qayta urinmaydi
RestartPreventExitStatus=4

[Install]
WantedBy=multi-user.target
EOF
cat > /etc/caddy/Caddyfile <<EOF
# $PLATFORM_NAME. Caddy https sertifikatni o'zi oladi va yangilaydi.
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:8787
}

$ADMIN_DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:8899
}
EOF
systemctl daemon-reload
systemctl enable --now mk-agent-admin
systemctl restart caddy

# Oracle Cloud Ubuntu obrazlarida 80/443 portlar iptables bilan yopiq bo'ladi
iptables -C INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT 2>/dev/null || iptables -I INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT
if command -v netfilter-persistent >/dev/null; then netfilter-persistent save || true; fi
if command -v ufw >/dev/null && ufw status | grep -q active; then ufw allow 80/tcp; ufw allow 443/tcp; fi

say "9/9 Bot"
BOT_READY=0
grep -q '^TELEGRAM_BOT_TOKEN=.\+' "$ENV_FILE" && grep -q '^OWNER_ID=.\+' "$ENV_FILE" && BOT_READY=1
if [ "$BOT_READY" = 1 ]; then
  systemctl enable mk-agent-bot
  systemctl restart mk-agent-bot
else
  echo "Bot hali sozlanmagan (Telegram token va egasi). Pastdagi 2-qadamni bajaring."
fi
[ -f "$APP_DIR/bot/call/.venv/bin/python" ] && ls "$APP_DIR"/bot/call/*.session >/dev/null 2>&1 && systemctl enable --now mk-agent-call || true

cat <<EOF

============================================================
 $PLATFORM_NAME serverga o'rnatildi
============================================================
 Platforma (panel):  https://$DOMAIN
 Admin dashboard:    https://$ADMIN_DOMAIN/?t=$ADMIN_TOKEN
   (bu havola parol o'rnida: hech kimga bermang)

 Qolgan qadamlar:
 1) Claude'ga kirish (agentlar jamoasi uchun), bir marta:
      sudo -iu $APP_USER claude
    ochilgan oynada /login ni tanlang va havolani brauzerda oching.
 2) Telegram bot (agar hali sozlanmagan bo'lsa):
      sudo -iu $APP_USER bash -c 'cd $APP_DIR/bot && node setup.js'
      sudo systemctl enable --now mk-agent-bot
    Diqqat: bitta bot tokeni bilan faqat bitta joy ishlaydi.
    Server ishlasa, kompyuterdagi botni o'chiring (yoki serverga boshqa bot bering).
 3) Panelga kirish havolasini Telegramda botga /panel deb yozib oling.

 Holat:   systemctl status mk-agent-bot mk-agent-admin caddy
 Loglar:  journalctl -u mk-agent-bot -f
 Yangilash: cd $SRC_DIR && git pull && sudo bash deploy/server-setup.sh
============================================================
EOF
