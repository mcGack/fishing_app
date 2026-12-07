# Fishing Manager

Aplikacja webowa do obsługi zawodów wędkarskich. Organizator tworzy zawody i otwiera zapisy, wędkarze zapisują się i automatycznie dostają sektor oraz numer stanowiska, sędziowie w trakcie zawodów rejestrują połowy, a system na bieżąco liczy ranking. Każde zawody mają własny czat działający w czasie rzeczywistym.

Projekt powstał w ramach laboratorium **Bezpieczeństwo serwerów i aplikacji Web** (PWr).

## Stos technologiczny

| Warstwa | Technologia |
|---|---|
| Frontend | React 18, Vite 5, socket.io-client |
| Backend | Node.js 22, Express 4, Socket.IO 4 |
| Uwierzytelnianie | JWT 15 min (HS256) + refresh token w cookie HttpOnly, bcrypt (cost 12) |
| Zabezpieczenia HTTP | helmet, express-rate-limit (+ Redis store), CORS z listy, limit body 16 kB, captcha (svg-captcha) na logowaniu |
| Brzeg | Varnish Cache (CDN), nginx `limit_req`/`limit_conn` (AntyDDoS), Fail2ban (IPS, łańcuch `DOCKER-USER`) |
| Baza danych | PostgreSQL 16 (sterownik `pg`), migracje `node-pg-migrate` |
| Skalowanie czatu | Redis 7 + `@socket.io/redis-adapter` |
| Konteneryzacja | Docker (obrazy bez roota), Docker Compose, nginx-unprivileged |
| Testy | `node:test` (jednostkowe), skrypty e2e |
| Chmura (propozycja) | Azure Container Apps, PostgreSQL Flexible Server, Managed Redis, Key Vault – [`infra/azure/`](infra/azure/README.md) |
