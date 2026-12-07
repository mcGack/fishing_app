#!/usr/bin/env bash
# Weryfikacja CIS Docker na działającym stosie (compose project name z katalogu).
#   bash infra/oci/verify-hardening.sh
set -euo pipefail

COMPOSE=(docker compose)
if [ -f docker-compose.waf.yml ] && [ -f docker-compose.oci.yml ] && [ -f docker-compose.hardened.yml ]; then
  COMPOSE+=(
    -f docker-compose.yml
    -f docker-compose.waf.yml
    -f docker-compose.oci.yml
    -f docker-compose.hardened.yml
  )
elif [ -f docker-compose.hardened.yml ]; then
  COMPOSE+=(-f docker-compose.yml -f docker-compose.hardened.yml)
fi

fail=0
check_svc() {
  local svc="$1" cid
  cid=$("${COMPOSE[@]}" ps -q "$svc" 2>/dev/null || true)
  if [ -z "$cid" ]; then
    echo "SKIP $svc (nie działa)"
    return 0
  fi
  local ro caps nnp
  ro=$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' "$cid")
  caps=$(docker inspect -f '{{json .HostConfig.CapDrop}}' "$cid")
  nnp=$(docker inspect -f '{{json .HostConfig.SecurityOpt}}' "$cid")
  echo "$svc: ReadonlyRootfs=$ro CapDrop=$caps SecurityOpt=$nnp"
  case "$svc" in
    fail2ban)
      echo "$nnp" | grep -q 'no-new-privileges' || { echo "FAIL $svc no-new-privileges"; fail=1; }
      ;;
    *)
      [ "$ro" = "true" ] || [ "$svc" = "postgres" ] || [ "$svc" = "redis" ] || {
        echo "FAIL $svc expected read_only"; fail=1
      }
      echo "$caps" | grep -q 'ALL' || { echo "FAIL $svc CapDrop ALL"; fail=1; }
      echo "$nnp" | grep -q 'no-new-privileges' || { echo "FAIL $svc no-new-privileges"; fail=1; }
      ;;
  esac
}

for s in postgres redis backend frontend varnish fail2ban; do
  check_svc "$s"
done
if "${COMPOSE[@]}" ps -q waf >/dev/null 2>&1 && [ -n "$("${COMPOSE[@]}" ps -q waf 2>/dev/null || true)" ]; then
  check_svc waf
fi

# Postgres nie powinien wisieć na 0.0.0.0:5433
if docker ps --format '{{.Ports}}' | grep -q '0.0.0.0:5433'; then
  echo "FAIL Postgres opublikowany na :5433"
  fail=1
else
  echo "OK Postgres bez publish :5433"
fi

if [ "$fail" -ne 0 ]; then
  echo "verify-hardening FAILED"
  exit 1
fi
echo "verify-hardening OK"
