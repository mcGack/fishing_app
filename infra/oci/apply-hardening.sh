#!/usr/bin/env bash
# Stosuje CIS/STIG-aligned hardening hosta OCI (sysctl, sshd, opcjonalnie fail2ban SSH).
# Uruchom na VM z sudo, z katalogu repo albo:
#   sudo bash infra/oci/apply-hardening.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
H="$ROOT/hardening"

if [ "$(id -u)" -ne 0 ]; then
  echo "Uruchom jako root: sudo bash infra/oci/apply-hardening.sh" >&2
  exit 1
fi

echo "== sysctl (CIS network) =="
install -d -m 755 /etc/sysctl.d
install -m 644 "$H/sysctl.d/99-fishing-hardening.conf" /etc/sysctl.d/99-fishing-hardening.conf
sysctl --system >/dev/null
echo "sysctl OK"

echo "== sshd (STIG-aligned) =="
SSHD_D=""
for d in /etc/ssh/sshd_config.d /etc/ssh/sshd.d; do
  if [ -d "$d" ]; then
    SSHD_D="$d"
    break
  fi
done
if [ -z "$SSHD_D" ]; then
  mkdir -p /etc/ssh/sshd_config.d
  SSHD_D=/etc/ssh/sshd_config.d
  if ! grep -qE '^\s*Include\s+/etc/ssh/sshd_config\.d/\*' /etc/ssh/sshd_config 2>/dev/null; then
    echo "Include /etc/ssh/sshd_config.d/*.conf" >> /etc/ssh/sshd_config
  fi
fi
install -m 644 "$H/sshd/00-fishing-stig.conf" "$SSHD_D/00-fishing-stig.conf"
rm -f "$SSHD_D/99-fishing-stig.conf"
if command -v sshd >/dev/null 2>&1; then
  sshd -t
fi
if systemctl is-active --quiet sshd 2>/dev/null; then
  systemctl reload sshd
elif systemctl is-active --quiet ssh 2>/dev/null; then
  systemctl reload ssh
else
  echo "sshd nie działa jako systemd – zrestartuj ręcznie po weryfikacji klucza SSH" >&2
fi
echo "sshd OK ($SSHD_D/00-fishing-stig.conf)"

echo "== fail2ban SSH (jeśli zainstalowany) =="
if command -v fail2ban-client >/dev/null 2>&1 && [ -d /etc/fail2ban/jail.d ]; then
  install -m 644 "$H/fail2ban/jail.d/sshd.local" /etc/fail2ban/jail.d/sshd-fishing.local
  systemctl enable --now fail2ban 2>/dev/null || true
  fail2ban-client reload 2>/dev/null || systemctl restart fail2ban
  echo "fail2ban sshd OK"
else
  echo "fail2ban nieobecny – pomijam (dnf/apt install fail2ban)"
fi

echo "hardening hosta zastosowany"
