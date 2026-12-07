# L8. Zabezpieczenia infrastruktury (hardening)

## Standardy konfiguracji komponentów (CIS + STIG + dobre praktyki + zalecenia producenta)

| | |
|---|---|
| **Aplikacja** | Fishing Manager |
| **Repozytorium** | https://github.com/projektfishingapplab/fishing_app |
| **Zakres** | Stack Compose / OCI VM (WAF → Varnish → nginx → backend → PostgreSQL + Redis) + CI |
| **Świadomie poza zakresem pełnego audytu** | Pełny CIS Level 2 / kompletny DISA STIG OS (lab: subset STIG-aligned) |

---

### 8.1. Źródła standardów – co oznaczają w projekcie

| Źródło | Charakter | Jak używamy |
|---|---|---|
| **CIS Benchmarks** | Publiczne checklisty (Docker, Linux, nginx, PostgreSQL…) | Kontrole z mierzalnym „pass/fail” i dowodem w konfiguracji |
| **DISA STIG** | Twarde baseline’y (SSH, patch, audit) | Subset „STIG-aligned” na VM OCI – nie pełny pakiet OpenSCAP |
| **Dobre praktyki** | OWASP, NIST (kontenery), defense in depth | Kontrole bez ID CIS/STIG, z uzasadnieniem i efektem |
| **Zalecenia producenta** | Oficjalne security / hardening guides | nginx, ModSecurity/CRS, Varnish, Postgres, Redis, Docker, Oracle/Azure |

**Zasada sprawozdania:** każda kontrola ma źródło, status, dowód (plik) i ewentualny wyjątek.

---

### 8.2. Architektura objęta hardeningiem

```
Internet
   │
   ▼
 WAF (nginx-unprivileged + ModSecurity + OWASP CRS)
   │
   ▼
 Varnish (CDN / cache /assets)
   │
   ▼
 frontend nginx (limity AntyDDoS, nagłówki, logi → Fail2ban)
   │
   ▼
 N × backend (Node, non-root) ──► PostgreSQL 16
                │
                └──► Redis 7 (Socket.IO / rate-limit)
```

Profil utwardzony (opcjonalny overlay): `docker-compose.hardened.yml`  
Checklist hosta OCI: [`infra/oci/HARDENING.md`](../infra/oci/HARDENING.md)

Uruchomienie z hardeningiem (lokalnie / lab):

```bash
export JWT_SECRET=$(openssl rand -base64 48)
docker compose -f docker-compose.yml -f docker-compose.hardened.yml up -d --build
```

Na VM Oracle (WAF + OCI ports + hardening):

```bash
sudo docker compose \
  -f docker-compose.yml \
  -f docker-compose.waf.yml \
  -f docker-compose.oci.yml \
  -f docker-compose.hardened.yml \
  --env-file /home/opc/secrets/fishing.env \
  up -d --build
```

---

### 8.3. Macierz kontroli

Status: **✔** wdrożone · **◐** częściowo · **✖** brak / plan · **⚠** wyjątek świadomy

| ID | Komponent | Kontrola | Źródło | Status | Dowód / działanie |
|---|---|---|---|---|---|
| H-01 | Docker / Compose | Obrazy aplikacji bez roota (`USER node` / `USER nginx`) | CIS Docker · zalecenia Docker/Node/nginxinc | ✔ | `backend/Dockerfile`, `frontend/Dockerfile`, `waf/Dockerfile` |
| H-02 | Docker / Compose | Multi-stage build, bez toolchainu w runtime | CIS Docker · dobre praktyki | ✔ | `backend/Dockerfile` (usunięty npm CLI), frontend build→nginx |
| H-03 | Docker / Compose | Healthchecki usług | dobre praktyki · zalecenia Compose | ✔ | `docker-compose.yml`, Dockerfile’e |
| H-04 | Docker / Compose | `no-new-privileges`, `cap_drop: ALL`, limity CPU/RAM | CIS Docker | ✔ | `docker-compose.hardened.yml` |
| H-05 | Docker / Compose | `read_only` rootfs + `tmpfs` (app/edge) | CIS Docker | ✔ | `docker-compose.hardened.yml` (backend, frontend, waf, varnish) |
| H-06 | Docker / Compose | Backend bez publikacji portów na host | CIS Docker · dobre praktyki | ✔ | `docker-compose.yml` – brak `ports` na `backend` |
| H-07 | Docker / Compose | Postgres niepublikowany na host w profilu hardened | CIS Docker · CIS PostgreSQL | ✔ | `docker-compose.hardened.yml` – `ports: !reset []` |
| H-08 | Docker / Compose | Mount konfiguracji tylko do odczytu (`:ro`) | CIS Docker · dobre praktyki | ✔ | VCL, ModSecurity, Fail2ban jail/filter |
| H-09 | Sieć | Tylko brzeg (Varnish lub WAF) na host; dane wewnętrzne | dobre praktyki | ◐ | Prod/OCI: WAF; lokalnie Postgres `:5433` (wyjątek DEV – zdejmowany w hardened) |
| H-10 | nginx (frontend + WAF) | `server_tokens off`, limit body | CIS nginx · zalecenia nginx | ✔ | `frontend/nginx.conf.template`, `waf/nginx.conf.template` |
| H-11 | nginx | Security headers (CSP, nosniff, frame-ancestors, COOP/COEP…) | CIS nginx · OWASP | ✔ | `frontend/nginx.conf.template` |
| H-12 | nginx | Rate/conn limits (AntyDDoS) | zalecenia nginx · dobre praktyki | ✔ | `limit_req` / `limit_conn` w frontend nginx |
| H-13 | nginx | Obraz unprivileged (brak bindu :80 jako root) | zalecenia nginxinc | ✔ | `nginxinc/nginx-unprivileged` |
| H-14 | ModSecurity / CRS | OWASP CRS v4, anomaly scoring, paranoia 1 | zalecenia OWASP CRS / ModSecurity | ✔ | `waf/crs-setup.conf`, `waf/Dockerfile` (CRS 4.8.0) |
| H-15 | ModSecurity | Inspekcja body + Reject przy przekroczeniu limitu | zalecenia ModSecurity | ✔ | `waf/modsecurity.conf` |
| H-16 | ModSecurity | Silnik blocking (`On`) w prod po tuningu FP | zalecenia CRS Tuning Guide | ◐ | Domyślnie `DetectionOnly`; OCI: `MODSEC_RULE_ENGINE=On` w `fishing.env` |
| H-17 | Varnish | Cache tylko `/assets`; API/socket pass; ukrycie Via/X-Varnish | zalecenia Varnish | ✔ | `infra/varnish/*.vcl` |
| H-18 | Fail2ban | Ban po auth flood / limit_req (łańcuch `DOCKER-USER`) | dobre praktyki IPS | ✔ | `infra/fail2ban/` |
| H-19 | Fail2ban | Podwyższone capabilities (`NET_ADMIN`/`NET_RAW`, host net) | — | ⚠ | Świadomy wyjątek least-privilege – IPS musi pisać iptables |
| H-20 | PostgreSQL | Least privilege w chmurze (`fishing_app`); migracje osobno | CIS PostgreSQL · dobre praktyki | ◐ | `backend/db/roles.js`, `release.sh`; Compose nadal superuser `postgres` (lab DEV) |
| H-21 | PostgreSQL | TLS do bazy w produkcji | CIS PostgreSQL · zalecenia PG | ◐ | App: `PG_SSL`; Compose lokalnie `disable` (sieć Dockera) |
| H-22 | PostgreSQL | Port bazy niewystawiony publicznie (prod/hardened) | CIS PostgreSQL · STIG-aligned network | ✔/◐ | Hardened: brak publish; Azure: private; lokalny compose DEV: `:5433` |
| H-23 | Redis | Brak publish na host; tylko sieć Compose | zalecenia Redis · dobre praktyki | ✔ | `docker-compose.yml` – brak `ports` na redis |
| H-24 | Redis | AUTH / ACL (`requirepass`, wyłączone FLUSH/CONFIG) | zalecenia Redis · CIS-like | ✔ | `docker-compose.hardened.yml` + `REDIS_PASSWORD` |
| H-25 | Sekrety | Poza Gitem; plik VM `600`, katalog `700` | CIS Linux · dobre praktyki | ✔ | `/home/opc/secrets/fishing.env`, `infra/oci/check-secrets.sh` |
| H-26 | Sekrety | Fail-fast bez `JWT_SECRET` (≥32) | dobre praktyki | ✔ | Compose `${JWT_SECRET:?…}`, `backend/src/config/env.js` |
| H-27 | Host OCI | SSH kluczami, bez hasła, `AllowUsers opc` | STIG-aligned · CIS Linux | ✔ | `infra/oci/hardening/sshd/99-fishing-stig.conf` + `apply-hardening.sh` |
| H-28 | Host OCI | sysctl (syncookies, rp_filter, no redirects) | STIG-aligned · CIS Linux | ✔ | `infra/oci/hardening/sysctl.d/99-fishing-hardening.conf` |
| H-29 | Host OCI | Fail2ban SSH (osobno od app) | STIG-aligned · dobre praktyki | ✔ | `infra/oci/hardening/fail2ban/jail.d/sshd.local` (gdy fail2ban na hoście) |
| H-30 | TLS brzeg | HTTPS / HSTS na brzegu | CIS nginx · dobre praktyki | ◐ | Azure: HTTPS; OCI lab: HTTP (wyjątek demo); HSTS przez env |
| H-31 | CI supply chain | Trivy HIGH/CRITICAL na api+web; WAF lokalnie (długi build CRS) | dobre praktyki · CIS software supply chain | ✔/◐ | `.github/workflows/deploy.yml`; Dependabot `docker` dla `/waf` |
| H-32 | CI supply chain | `npm audit` high, Dependabot npm/actions/docker | dobre praktyki · zalecenia GitHub | ✔ | `deploy.yml`, `.github/dependabot.yml` |
| H-33 | CI | DAST ZAP baseline jako bramka | OWASP · dobre praktyki | ✔ | `.github/workflows/dast.yml` |
| H-34 | Logging | Audit ModSecurity RelevantOnly; logi nginx pod Fail2ban | CIS · zalecenia ModSecurity | ◐ | Brak centralnego SIEM (poza zakresem labu) |

---

### 8.4. Mapowanie „co skąd” – przykłady cytowań

| Kontrola | Formalne / oficjalne odniesienie (do prezentacji) |
|---|---|
| H-01…H-08 | CIS Docker Benchmark (non-root, capabilities, read-only FS, health) |
| H-10…H-13 | CIS nginx + [nginxinc/nginx-unprivileged](https://github.com/nginxinc/nginx-unprivileged) |
| H-14…H-16 | [OWASP CRS](https://coreruleset.org/) – paranoia, anomaly, DetectionOnly→On |
| H-20…H-22 | CIS PostgreSQL + dokumentacja `pg` SSL / roles |
| H-23…H-24 | Redis Security / ACL docs |
| H-25…H-29 | CIS Oracle Linux / Ubuntu + DISA STIG (SSH, permissions, network) – subset |
| H-31…H-33 | GitHub + Aqua Trivy + OWASP ZAP – praktyka pipeline’u |

---

### 8.5. Świadome wyjątki (do obrony na zajęciach)

1. **Fail2ban** wymaga `network_mode: host` oraz `NET_ADMIN`/`NET_RAW` – bez tego nie banuje w `DOCKER-USER`.
2. **ModSecurity DetectionOnly** domyślnie – CRS Tuning Guide: najpierw logi, potem `On` (mniej FP na demo).
3. **HTTP na VM OCI** – lab/demo; produkcyjny wariant Azure ma HTTPS na ingress.
4. **Compose jako `postgres` superuser** – wygodne DEV; Azure/`release.sh` używa roli `fishing_app`.
5. **Redis bez AUTH** – sieć wewnętrzna Compose; hardening AUTH w backlogu (H-24).
6. **Pełny STIG** – celowo subset (SSH, porty, sekrety, patch) zamiast setek kontroli OpenSCAP.

---

### 8.6. Weryfikacja (dowody na zajęcia)

```bash
# Użytkownik w kontenerze (oczekiwane: non-root)
docker compose exec backend id
docker compose exec frontend id
docker compose exec waf id

# Hardening flags (po uruchomieniu z docker-compose.hardened.yml)
docker inspect fishing_app-backend-1 --format '{{.HostConfig.ReadonlyRootfs}} {{.HostConfig.SecurityOpt}} {{.HostConfig.CapDrop}}'
docker inspect fishing_app-frontend-1 --format '{{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}}'

# Brak publikacji Postgres w hardened
docker compose -f docker-compose.yml -f docker-compose.hardened.yml ps

# nginx – brak wersji w Server
curl -sI http://127.0.0.1:8080 | findstr /I server

# ModSecurity (OCI z MODSEC_RULE_ENGINE=On)
docker compose logs waf --tail 50

# Sekrety na VM
ls -ld /home/opc/secrets /home/opc/secrets/fishing.env
# oczekiwane: drwx------  oraz  -rw-------
```

---

### 8.7. Co wdrożono w ramach L8 (zmiany w repo)

| Element | Opis |
|---|---|
| Ten dokument | Macierz CIS / STIG / dobre praktyki / producent |
| `infra/oci/HARDENING.md` | Checklist hosta OCI (SSH, firewall, sysctl, WAF On) |
| `docker-compose.hardened.yml` | Overlay: cap_drop, no-new-privileges, read_only, limity, ukrycie PG |
| `docker-compose.waf.yml` | Lockdown kontenera WAF (cap_drop, read_only, tmpfs) |
| Dependabot `docker` | Aktualizacje obrazów bazowych (backend/frontend/waf) |
| `fishing.env.example` | Wskazówka `MODSEC_RULE_ENGINE=On` na OCI |

---

### 8.8. Plan dalszy (po labie)

1. Redis `requirepass` + rotacja w `fishing.env`.
2. Rola `fishing_app` także w Compose (nie tylko Azure).
3. TLS na brzegu OCI (Caddy/certbot) + `HSTS_MAX_AGE=31536000`.
4. Fail2ban jail dla SSH na hoście.
5. Opcjonalnie: skan CIS-CAT / Docker Bench for Security z załącznikiem do sprawozdania.
