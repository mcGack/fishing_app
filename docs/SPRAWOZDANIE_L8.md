# L8. Zabezpieczenia infrastruktury (hardening)

Standardy konfiguracji komponentów: CIS Benchmarks, DISA STIG, dobre praktyki oraz zalecenia producentów oprogramowania.

## 1. Zakres i źródła standardów

Hardeningiem objęto środowisko produkcyjne aplikacji uruchamiane na maszynie wirtualnej Oracle Cloud (Oracle Linux): kontenery Docker Compose (Varnish, frontend Nginx, backend Node.js, PostgreSQL 16, Redis 7, Fail2ban), system operacyjny hosta oraz potok CI/CD GitHub Actions.

- **CIS Benchmarks** – kontrole dla Dockera, PostgreSQL, Redis i systemu Linux (uprawnienia kontenerów, izolacja sieciowa, uwierzytelnianie usług).
- **DISA STIG** – wybrany podzbiór wymagań dla systemu operacyjnego: konfiguracja usługi SSH i parametrów sieciowych jądra.
- **Dobre praktyki** – zasada najmniejszych uprawnień, defense in depth, kontrola łańcucha dostaw oprogramowania.
- **Zalecenia producentów** – oficjalne wytyczne bezpieczeństwa Docker, PostgreSQL, Redis, Nginx (obraz nginx-unprivileged) i GitHub.

Konfiguracja utwardzająca kontenery znajduje się w pliku nakładkowym `docker-compose.hardened.yml`, a konfiguracja hosta w katalogu `infra/oci/hardening`. Oba elementy są stosowane automatycznie przy każdym wdrożeniu przez job `deploy-oracle`, bez ręcznej konfiguracji serwera.

## 2. Utwardzenie kontenerów (CIS Docker Benchmark)

- **Ograniczenie uprawnień jądra (capabilities):** wszystkie kontenery aplikacji uruchamiane są z odebranym kompletem uprawnień (`cap_drop: ALL`). Uprawnienia przywracane są wyłącznie tam, gdzie są niezbędne do startu usługi: PostgreSQL i Redis otrzymują `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID` i `SETUID` (obrazy startują jako root i przełączają się na użytkownika usługi), a Varnish `NET_BIND_SERVICE` i `IPC_LOCK` (port 80 oraz blokada pamięci podręcznej).
- **Blokada eskalacji uprawnień:** opcja `no-new-privileges` uniemożliwia procesom w kontenerze uzyskanie wyższych uprawnień, np. przez pliki z bitem SUID, nawet w przypadku przejęcia procesu.
- **System plików tylko do odczytu:** backend i kontener migracji działają z głównym systemem plików w trybie `read_only`, a pliki tymczasowe zapisywane są wyłącznie w pamięci (`tmpfs` na `/tmp`). Atakujący nie może trwale podmienić kodu aplikacji.
- **Limity zasobów:** każdy kontener ma limit pamięci i czasu procesora (`mem_limit`, `cpus`), co zapobiega wyczerpaniu zasobów całego serwera przez jedną usługę.
- **Procesy bez uprawnień administratora:** obraz backendu działa jako użytkownik `node`, a frontend na obrazie `nginx-unprivileged` jako użytkownik `nginx` na porcie 8080.
- **Izolacja sieciowa:** backend, baza danych i Redis nie publikują portów na hoście i są dostępne wyłącznie w wewnętrznej sieci Docker. Jedynym publicznym punktem wejścia HTTP jest Varnish.

## 3. Utwardzenie bazy danych i pamięci podręcznej (CIS PostgreSQL, zalecenia Redis)

- **Brak dostępu do bazy spoza serwera:** w konfiguracji produkcyjnej port PostgreSQL nie jest publikowany na hoście (`ports: !reset []`). W środowisku deweloperskim port 5433 przypięty jest wyłącznie do interfejsu lokalnego `127.0.0.1`.
- **Silne skróty haseł bazodanowych:** wymuszono algorytm `scram-sha-256` dla haseł użytkowników PostgreSQL.
- **Rozliczalność połączeń:** włączono rejestrowanie nawiązywania i zamykania połączeń (`log_connections`, `log_disconnections`).
- **Uwierzytelnianie Redis:** Redis wymaga hasła (`requirepass`) i działa w trybie `protected-mode`. Hasło przechowywane jest wyłącznie w pliku sekretów na serwerze, a w razie jego braku generuje je skrypt `check-secrets.sh`.
- **Wyłączenie niebezpiecznych komend Redis:** komendy `FLUSHALL`, `FLUSHDB` i `CONFIG` zostały wyłączone, co uniemożliwia skasowanie danych lub zmianę konfiguracji nawet po uzyskaniu dostępu do usługi.

## 4. Utwardzenie systemu operacyjnego hosta (DISA STIG, CIS Linux)

Konfiguracja hosta stosowana jest przez skrypt `infra/oci/apply-hardening.sh`, uruchamiany przez potok CI/CD przy każdym wdrożeniu. Skrypt jest idempotentny i przed przeładowaniem usługi SSH weryfikuje poprawność jej konfiguracji (`sshd -t`), co chroni przed odcięciem dostępu do serwera.

- **Usługa SSH:** logowanie wyłącznie kluczem publicznym (wyłączone hasła i logowanie interaktywne), zakaz logowania konta root, dostęp ograniczony do jednego użytkownika (`AllowUsers opc`), maksymalnie 4 próby uwierzytelnienia, 60 sekund na zalogowanie, rozłączanie bezczynnych sesji oraz wyłączone przekazywanie X11 i tunelowanie TCP.
- **Parametry sieciowe jądra (sysctl):** włączona ochrona przed zalewem pakietów SYN (`tcp_syncookies`), weryfikacja adresu źródłowego (`rp_filter`), odrzucanie przekierowań ICMP i pakietów z wymuszoną trasą (source routing) dla IPv4 i IPv6 oraz ignorowanie rozgłoszeniowych zapytań ICMP.
- **Sekrety poza repozytorium:** klucz podpisujący tokeny JWT oraz hasła bazy danych i Redis przechowywane są w pliku `/home/opc/secrets/fishing.env` z uprawnieniami 600, poza katalogiem aplikacji. Wdrożenie odrzuca brakujący lub zbyt krótki klucz JWT.

## 5. Bezpieczeństwo łańcucha dostaw w CI/CD

- **Skanowanie sekretów w repozytorium:** narzędzie Gitleaks (wersja 8.30.1, pobierana z weryfikacją sumy kontrolnej SHA-256) skanuje całą historię Gita przy każdym pull requeście i zmianie na gałęzi głównej. Zezwolenia dla wartości przykładowych i danych testowych zdefiniowano jawnie w `.gitleaks.toml`.
- **Audyt zależności:** `npm audit` blokuje wdrożenie przy podatnościach o poziomie HIGH i wyższym. W ramach L8 usunięto podatności typu DoS w bibliotekach `engine.io` i `ws` (wykorzystywanych przez Socket.IO) przez wymuszenie poprawionych wersji.
- **Skanowanie obrazów:** Trivy zatrzymuje potok przed wdrożeniem, jeśli obraz backendu lub frontendu zawiera podatność HIGH lub CRITICAL, dla której dostępna jest poprawka.
- **Aktualizacje:** Dependabot cyklicznie aktualizuje zależności npm, akcje GitHub oraz obrazy bazowe Docker dla backendu, frontendu i WAF.

## 6. Świadome wyjątki

- **Frontend Nginx i Varnish bez trybu tylko do odczytu:** skrypt startowy obrazu Nginx generuje konfigurację w `/etc/nginx/conf.d`, a Varnish kompiluje reguły VCL przy starcie. Tryb `read_only` uniemożliwiał uruchomienie usług, dlatego dla tych kontenerów pozostawiono pozostałe zabezpieczenia (odebrane uprawnienia, `no-new-privileges`, limity zasobów).
- **Uprawnienia Fail2ban:** kontener Fail2ban działa w sieci hosta z uprawnieniami `NET_ADMIN` i `NET_RAW`, ponieważ musi dopisywać reguły blokujące do zapory iptables.
- **Konto bazy danych:** w środowisku Docker Compose aplikacja łączy się kontem `postgres`. Rozdzielenie na konto migracyjne i ograniczone konto aplikacyjne `fishing_app` wdrożono w wariancie chmurowym Azure.
- **Brak HTTPS na maszynie OCI:** aplikacja udostępniona jest pod adresem IP bez nazwy domenowej, więc nie wystawiono certyfikatu TLS. Nagłówek HSTS i flaga `Secure` ciasteczka sesji są przygotowane do włączenia po skonfigurowaniu HTTPS.
- **WAF poza ścieżką produkcyjną:** kontener ModSecurity z regułami OWASP CRS jest dostępny jako osobny wariant konfiguracji, ale nie jest częścią wdrożenia na maszynie OCI. Fail2ban dla SSH na poziomie hosta jest skonfigurowany w skrypcie, lecz aktywuje się dopiero po zainstalowaniu pakietu fail2ban w systemie.

## 7. Weryfikacja

- **Potok CI/CD:** każde wdrożenie przechodzi testy, audyt zależności, skan Gitleaks i skan dynamiczny OWASP ZAP, a następnie job `deploy-oracle` stosuje hardening hosta, uruchamia kontenery z nakładką utwardzającą i wykonuje test działania aplikacji (smoke test).
- **Konfiguracja kontenerów:** polecenie `docker inspect` na działającym kontenerze pokazuje `CapDrop: [ALL]`, `SecurityOpt: [no-new-privileges:true]` oraz, dla backendu, `ReadonlyRootfs: true`.
- **Izolacja bazy:** polecenie `docker ps` na serwerze nie pokazuje opublikowanego portu PostgreSQL.
- **Redis:** polecenie `redis-cli ping` bez hasła zwraca błąd `NOAUTH`, a komenda `FLUSHALL` zwraca informację o nieznanej komendzie.
- **SSH:** próba logowania hasłem lub na konto root zostaje odrzucona przez serwer.
