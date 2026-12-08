# Hardening hosta OCI (L8) – checklist

Środowisko: Oracle Compute VM (`opc`) + Docker Compose + WAF.  
Pełnego DISA STIG nie wdrażamy – poniżej **subset STIG-aligned / CIS Linux** pod lab.

Szczegóły macierzy: [`docs/SPRAWOZDANIE_L8.md`](../../docs/SPRAWOZDANIE_L8.md).

## 1. Sieć (Security List / NSG)

| Port | Źródło | Uwagi |
|---|---|---|
| TCP 22 | Twój IP / GitHub Actions (albo wąski zakres) | SSH |
| TCP 80 | `0.0.0.0/0` (demo) | WAF / HTTP |
| TCP 443 | opcjonalnie | gdy włączysz TLS |
| **Zakaz** | Postgres `5432`, Redis `6379`, backend `5000` | tylko sieć Dockera |

## 2. SSH (STIG-aligned)

Na VM (Oracle Linux / Ubuntu – ścieżki mogą się różnić):

```bash
sudo grep -E '^(PasswordAuthentication|PermitRootLogin|PubkeyAuthentication)' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/* 2>/dev/null
```

Oczekiwane / do ustawienia:

- `PasswordAuthentication no`
- `PermitRootLogin no`
- `PubkeyAuthentication yes`
- logowanie tylko kluczem jako `opc` (lub `AllowUsers opc`)

Po zmianie: `sudo systemctl reload sshd` (lub `ssh`).

## 3. Sekrety aplikacji (CIS file permissions)

```bash
ls -ld /home/opc/secrets /home/opc/secrets/fishing.env
# drwx------  opc opc  secrets
# -rw-------  opc opc  fishing.env
```

Wzór: `infra/oci/fishing.env.example`. Deploy: `bash infra/oci/check-secrets.sh prepare …`.

**Na produkcji lab / OCI** w `fishing.env` ustaw:

```bash
MODSEC_RULE_ENGINE=On
# po HTTPS:
# HSTS_MAX_AGE=31536000
```

## 4. Patchowanie

```bash
# Oracle Linux
sudo dnf update -y
# lub Ubuntu
sudo apt update && sudo apt upgrade -y
```

Włącz automatyczne łatki bezpieczeństwa jeśli dystrybucja to wspiera (`dnf-automatic` / `unattended-upgrades`).

## 5–7. Zastosuj na VM (to jest CIS/STIG, nie checklista „na papierze”)

```bash
cd /home/opc/app
sudo bash infra/oci/apply-hardening.sh
# instaluje:
#   /etc/sysctl.d/99-fishing-hardening.conf
#   /etc/ssh/sshd_config.d/00-fishing-stig.conf
#   /etc/fail2ban/jail.d/sshd-fishing.local  (jeśli fail2ban jest na hoście)

sudo docker compose \
  -f docker-compose.yml \
  -f docker-compose.waf.yml \
  -f docker-compose.oci.yml \
  -f docker-compose.hardened.yml \
  --env-file /home/opc/secrets/fishing.env \
  up -d --build

bash infra/oci/verify-hardening.sh
```

Deploy GitHub (`deploy-oracle`) woła `apply-hardening.sh` i compose z `docker-compose.hardened.yml` (Redis AUTH, cap_drop, read_only, brak publish PG).

## 8. Backlog (po labie)

- [ ] TLS (Let’s Encrypt) przed WAF
- [ ] Rola DB `fishing_app` zamiast superusera w Compose
- [ ] Opcjonalnie: Docker Bench for Security / OpenSCAP – załącznik PDF
