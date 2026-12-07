# CI/CD + DAST na GitHubie i Oracle Cloud

Proces łączy **GitHub Actions** (CI, bramka DAST, budowa obrazów) z **OCI DevOps** (wdrożenie na staging/produkcję i drugi skan ZAP), zgodnie z architekturą Oracle: [GitHub Actions + OCI DevOps](https://docs.oracle.com/en/solutions/cicd-pipe-github-act-oci-devops/index.html) oraz [ZAP w OCI DevOps Build Pipeline](https://docs.oracle.com/en/learn/integrate-zap-oci-devops-build-pipeline/index.html).

Istniejący pipeline Azure (`.github/workflows/deploy.yml`) zostaje. Ta ścieżka jest równoległa – włącza się dopiero po ustawieniu zmiennych OCI.

## Przepływ

```
git push (master)
        │
        ▼
┌───────────────────────────────────┐
│ GitHub Actions                    │
│  1. test: npm test, audit, build  │
│  2. Trivy HIGH/CRITICAL           │
│  3. DAST: compose → ZAP baseline  │  ← bramka: WARN/FAIL ZAP = stop
└───────────────┬───────────────────┘
                │
       ┌────────┴────────┐
       ▼                 ▼
┌─────────────────┐  ┌──────────────────────────────┐
│ deploy-oracle   │  │ deploy (Azure, opcjonalnie)  │
│ SSH → VM        │  │ ACR → Container Apps         │
│ git pull        │  └──────────────────────────────┘
│ docker compose  │
│ up -d --build   │
│ smoke :80       │
└─────────────────┘
       │ (opcjonalnie, gdy OCI_TENANCY_NAMESPACE)
       ▼
┌───────────────────────────────────┐
│ GitHub Actions → OCIR + DevOps    │
│ (oci-deploy.yml – osobna ścieżka) │
└───────────────────────────────────┘
```

DAST nigdy nie celuje w produkcję. Baseline (pasywny) jest bezpieczny na współdzielonym stagingu. Full scan (`zap-full-scan.py`) tylko na izolowanym środowisku – aktywne payloady mogą pisać do bazy.

## Automatyczny deploy na VM (SSH) – to, czego używacie teraz

Po zaliczonym teście i ZAP job `deploy-oracle` łączy się z Compute (`opc@ORACLE_SSH_HOST`), robi `git pull`, `sudo bash infra/oci/apply-hardening.sh` i `sudo docker compose -f docker-compose.yml -f docker-compose.hardened.yml --env-file /home/opc/secrets/fishing.env up -d --build`, potem smoke na `http://127.0.0.1/healthz`.

Sekretów nie ma w GitHubie ani w klonie repozytorium. Aplikacja dostaje je ze środowiska kontenera. Compose wczytuje je z pliku na dysku VM.

### Jednorazowa konfiguracja

1. Na VM: klon repo w `/home/opc/app`.
2. Plik sekretów **poza** tym katalogiem: `/home/opc/secrets/fishing.env`, uprawnienia katalogu `700`, pliku `600`. Wzór: `infra/oci/fishing.env.example`. `JWT_SECRET` minimum 32 znaki (`openssl rand -base64 48`). Jeśli został stary `/home/opc/app/.env`, pierwszy deploy przeniesie go w to miejsce. Drugi plik w klonie zatrzymuje wdrożenie — po przeniesieniu skasuj kopię.
3. `git pull` z GitHuba musi działać bez hasła (publiczne repo albo deploy key w `~/.ssh` na VM).
4. OCI Security List / NSG: **TCP 22** z GitHub Actions (albo `0.0.0.0/0` na demo) oraz **TCP 80** dla przeglądarki.
5. Instancja musi być **Running** – zatrzymana VM = padnięty deploy.

**Settings → Secrets and variables → Actions**

| Secrets | Wartość |
|---|---|
| `ORACLE_SSH_PRIVATE_KEY` | cała zawartość pliku `.key` (PEM), ten sam co do `ssh -i … opc@…` |

| Variables | Wartość |
|---|---|
| `ORACLE_SSH_HOST` | `130.162.208.180` (włącza job; bez tego deploy Oracle jest pomijany) |
| `ORACLE_SSH_USER` | opcjonalnie `opc` (domyślnie `opc`) |
| `ORACLE_SSH_PORT` | opcjonalnie `22` |
| `ORACLE_APP_DIR` | opcjonalnie `/home/opc/app` |
| `ORACLE_SECRETS_FILE` | opcjonalnie; domyślnie `/home/opc/secrets/fishing.env` |

Po ustawieniu: merge do `master` → testy → DAST → (po zatwierdzeniu środowiska `production`) aktualizacja na VM → aplikacja pod `http://130.162.208.180`.

Joby `deploy-oracle` i `deploy` są przypięte do środowiska GitHub **production**. Sama nazwa nic nie blokuje. Bramka pojawia się dopiero w **Settings → Environments → production → Required reviewers**.

## Kto może pushować i mergować

`git pull` (pobranie kodu) nie wymaga zatwierdzenia — to odczyt. Zatwierdzenia wymaga **pull request** oraz wdrożenie.

W **Settings → Collaborators and teams** (albo na organizacji: zespół z dostępem do repo):

| Rola | Co może |
|---|---|
| Read | klonować i robić `git pull`, bez pusha |
| Write | pchać branche i otwierać pull requesty; nie zmienia reguł ani sekretów |
| Admin | reguły, sekrety Actions, środowiska — tylko osoby, które mają tym zarządzać |

Potem **Settings → Rules → Rulesets → New branch ruleset**, target: gałąź `master`, enforcement **Active**:

- Restrict deletions
- Block force pushes
- Require a pull request before merging, **Required approvals: 1**, włącz **Dismiss stale pull request approvals when new commits are pushed**
- Require status checks to pass: `test` i `dast` (nazwy z zakładki Checks po pierwszym PR), oraz **Require branches to be up to date before merging**

Nie dodawaj siebie do Bypass, jeśli zatwierdzenie ma obowiązywać także administratora. Przy jednej osobie w repozytorium wymagana recenzja blokuje merge (autor PR nie może zaakceptować własnych zmian) — wtedy albo dodaj drugie konto z rolą Write, albo zostaw wymagane status checki bez liczby recenzji, a recenzję włącz gdy pojawi się druga osoba.

Zmiana wchodzi na VM dopiero po merge do `master` i po kliknięciu **Review deployments** przy środowisku `production`, o ile required reviewers są ustawieni.

## Co jest w repozytorium

| Plik | Rola |
|---|---|
| `.github/workflows/dast.yml` | ZAP przeciwko `docker compose` (każdy PR/push) oraz opcjonalnie przeciwko `OCI_STAGING_URL` |
| `.github/workflows/deploy.yml` | testy + Trivy + DAST + **deploy-oracle (SSH)** + deploy Azure |
| `infra/oci/check-secrets.sh` | odrzuca sekret w klonie Gita, słaby `JWT_SECRET` i plik inny niż `600` |
| `infra/oci/fishing.env.example` | wzór pliku, który na VM ląduje w `/home/opc/secrets/fishing.env` |
| `infra/oci/HARDENING.md` | L8 – jak zastosować CIS/STIG na hoście |
| `infra/oci/apply-hardening.sh` | instaluje sysctl, sshd drop-in, jail SSH |
| `infra/oci/verify-hardening.sh` | sprawdza CapDrop / read_only / brak publish Postgres |
| `docker-compose.hardened.yml` | L8 – overlay CIS Docker + Redis AUTH |
| `docs/SPRAWOZDANIE_L8.md` | L8 – macierz CIS / STIG / producent |
| `.github/workflows/oci-deploy.yml` | push do OCIR i start pipeline DevOps (gdy `OCI_TENANCY_NAMESPACE` jest ustawione) |
| `.zap/rules.tsv` | świadomie zaakceptowane alerty ZAP (reszta blokuje) |
| `docker-compose.dast.yml` | HSTS max-age na czas skanu CI |
| `infra/oci/zap_build_spec.yaml` | etap ZAP w OCI DevOps (oficjalny wzorzec Oracle) |

## Bramka DAST w GitHub Actions (działa bez konta OCI)

Po `npm test` / Trivy runner stawia ten sam stos co lokalnie (`Varnish → nginx → backend → postgres + redis`, obok Fail2ban), czeka na `/healthz` i `/api/tournaments`, potem `zaproxy/action-baseline@v0.15.0` skanuje `http://127.0.0.1:8080`.

- `fail_action: true` – dowolny FAIL albo WARN, którego nie ma w `.zap/rules.tsv`, wywala job.
- Raporty lądują w artefaktach workflow (`zap-baseline-compose`).
- Na PR nie skanujemy stagingu OCI (żeby nie obciążać współdzielonego URL przy każdym commicie).

To jest właściwa bramka merge'a. Etap OCI jest drugim skanem już po HTTPS, na prawdziwym ingressie.

## Konfiguracja Oracle Cloud

### 1. Tenancy (jednorazowo)

1. Kompartment na aplikację (np. `fishing-app`).
2. VCN: publiczna podsieć (load balancer) + prywatna (OKE/Compute, Autonomous/PostgreSQL, Redis).
3. **OCIR** – prywatne repozytoria `fishing-api` i `fishing-web`.
4. **Artifact Registry** – na raporty ZAP.
5. Środowisko **staging** i **production** w OCI DevOps (OKE albo instance group).
6. Secrets w **OCI Vault**: `JWT_SECRET` (≥ 32 znaki), `DATABASE_URL`, hasło Redis. Nie trzymać ich w GitHubie poza danymi do OCIR/API.

### 2. Zmienne i sekrety GitHuba

**Settings → Secrets and variables → Actions**

| Secrets | Po co |
|---|---|
| `OCI_CLI_USER` | OCID użytkownika API |
| `OCI_CLI_TENANCY` | OCID tenancy |
| `OCI_CLI_FINGERPRINT` | odcisk klucza API |
| `OCI_CLI_KEY_CONTENT` | klucz prywatny PEM (albo federacja OIDC – patrz niżej) |
| `OCI_COMPARTMENT_OCID` | kompartment OCIR / DevOps |
| `OCI_AUTH_TOKEN` | token Auth do `docker login` OCIR |

| Variables | Po co |
|---|---|
| `ORACLE_SSH_HOST` | IP/host VM; **włącza** job `deploy-oracle` (SSH + compose) |
| `ORACLE_SSH_USER` / `ORACLE_APP_DIR` / `ORACLE_SSH_PORT` / `ORACLE_SECRETS_FILE` | opcjonalne (domyślnie `opc`, `/home/opc/app`, `22`, `/home/opc/secrets/fishing.env`) |
| `OCI_TENANCY_NAMESPACE` | namespace OCIR; **włącza** `oci-deploy.yml` |
| `OCI_REGION` | np. `eu-frankfurt-1` |
| `OCI_DEPLOY_PIPELINE_OCID` | pipeline DevOps (staging) |
| `OCI_STAGING_URL` | `https://…` – skan ZAP z GitHuba po wdrożeniu |

Dopóki `ORACLE_SSH_HOST` / `OCI_TENANCY_NAMESPACE` są puste, odpowiednie joby są pomijane – DAST i Azure działają dalej.

Klucz API w sekretach to baseline Oracle Actions. Bezpieczniejszy wariant (jak OIDC przy Azure): [Workload Identity Federation / token exchange GitHub → OCI](https://www.ateam-oracle.com/github-actions-oci-a-guide-to-secure-oidc-token-exchange).

### 3. Pipeline DevOps w konsoli OCI

1. Project DevOps + Artifact Registry na raport ZAP.
2. **Build pipeline** – stage ze specyfikacją `infra/oci/zap_build_spec.yaml`. Parametr `APP_URL` = URL stagingu.
3. Stage **Deliver Artifacts** – nazwa artefaktu `zap-report-html` / `zap-report-json` (zgodna ze specyfikacją).
4. **Deployment pipeline** staging: rolling na OKE/Compute z obrazem `fishing-web:$IMAGE_TAG` i `fishing-api:$IMAGE_TAG`.
5. Stage **Wait** albo **Manual Approval** po ZAP, potem deployment production.
6. GitHub po pushu do OCIR woła `oci devops deployment create` (job w `oci-deploy.yml`).

ZAP w OCI skanuje już HTTPS (certyfikat na load balancerze). HSTS i cookie `Secure` są wtedy prawdziwe, nie tylko syntetyczne jak w compose.

## Interpretacja wyników ZAP

| Ryzyko ZAP | Baseline | Pipeline |
|---|---|---|
| High | FAIL | blokuje |
| Medium | WARN | blokuje, chyba że IGNORE w `.zap/rules.tsv` |
| Low / Info | INFO | nie blokuje |

Świadomie ignorowane (`.zap/rules.tsv`): `style-src 'unsafe-inline'` (React `style={{}}`, przy `script-src 'self'`), komentarze/timestampy w bundle Vite, długi cache hashed `/assets/`. Nowe IGNORE tylko z uzasadnieniem w tej samej linijce.

## Uruchomienie lokalne (opcjonalnie)

```bash
export JWT_SECRET=$(openssl rand -base64 48)
docker compose -f docker-compose.yml -f docker-compose.dast.yml up -d --build
docker run --rm --network host -v "${PWD}:/zap/wrk/:rw" --user root \
  ghcr.io/zaproxy/zaproxy:stable \
  zap-baseline.py -t http://127.0.0.1:8080 -c .zap/rules.tsv -a -r zap-report.html
```

Na Windowsie zamiast `--network host` użyj `http://host.docker.internal:8080`.
