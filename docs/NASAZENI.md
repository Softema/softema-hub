# Nasazení databázové verze

Web na **Vercelu**, databáze na **Supabase** (jen hostovaný PostgreSQL), backend (API) na **VPS v Dockeru** (varianta B interního standardu Softema). Projekt `softema-hub` na Vercelu teď běží jako databázová verze. Demo by potřebovalo samostatný projekt.

```
prohlížeč ──HTTPS──> Vercel (web, proxy.ts) ──HTTPS + tajný klíč──> VPS: Docker „api“ ──> Supabase (EU)
```

- Prohlížeč mluví jen s webem. `apps/web/proxy.ts` přeposílá `/api/*` na backend a přidá hlavičku `x-hub-proxy` s tajným klíčem `HUB_PROXY_SECRET`. Backend jiné požadavky odmítne (kromě `/api/health`), takže ho nejde volat přímo a obcházet limity přihlášení.
- Cookie přihlášení je na doméně webu. CORS není potřeba.
- Tajné hodnoty jsou jen v `deploy/.env` na serveru a v proměnných projektu na Vercelu, nikdy v Gitu.

**Stav:** prototyp v provozu. CSP, správa přihlášených zařízení a zámek účtu jsou nasazené. Chybí ověřené zálohy (Free plán Supabase zálohy nedělá), monitoring a kontrola backenďákem. Úplný stav podle interního standardu Softema je v [DEPLOY-CHECKLIST.md](DEPLOY-CHECKLIST.md). Zatím jen pro interní tým a smyšlené kontakty.

## 1. Supabase

1. Nový projekt v regionu EU (projekt `icrvwqqpbdfqkjeeumfi` je v **eu-west-1, Irsko**). Data API **vypnout**, „Automatically expose new tables“ **vypnout**, „automatic RLS“ **zapnout**.
2. Heslo databáze uložit do správce hesel.
3. **Connect → Session pooler** (IPv4, port 5432): z adresy vzít hostitele (`aws-…-eu-central-1.pooler.supabase.com`) a `project-ref`.

Migrace vytvoří schéma `hub`, role `hub_app` a `hub_auth` s RLS, rozšíření `unaccent` a `pg_trgm` ve schématu `extensions`. Do schématu `public` jde jen tabulka historie migrací Prismy. Data API je vypnuté a tabulka má RLS.

## 2. VPS (Ubuntu 24.04 s Dockerem)

```sh
sudo git clone https://github.com/Softema/softema-hub.git /opt/softema-hub
cd /opt/softema-hub/deploy
sudo cp .env.example .env && sudo chmod 600 .env
sudo nano .env                      # vyplnit podle komentářů v souboru
sudo curl -fsS -o supabase-ca.crt https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt   # certifikát Supabase pro ověřené TLS
openssl rand -hex 32                # pro BETTER_AUTH_SECRET a HUB_PROXY_SECRET (každý zvlášť), hesla rolí
sudo docker compose build
sudo docker compose run --rm --workdir /app api pnpm --filter @softema/db run deploy   # migrace + hesla rolí
sudo docker compose up -d
curl -s http://127.0.0.1:4100/api/health   # {"status":"ok"}
```

`deploy` spouští jen migrace a role. **Seed se smyšlenými účty online nikdy nespouštějte** (`db:setup`, `db:seed`). `db:setup`, `db:seed` a `db:reset` to samy odmítnou dřív, než cokoli zapíšou ([local-only.ts](../packages/db/scripts/local-only.ts)), a to při `NODE_ENV=production`, u adresy mimo tento počítač i u lokálního tunelu do databáze s rolemi Supabase nebo jiného cloudu nebo se skutečnými účty. Nepoznají tunel do vlastního serveru, který zatím žádné skutečné účty nemá.

### HTTPS pro backend

Na serveru už běží **Traefik** (síť `root_default`, certifikáty přes resolver `mytlschallenge`) pro n8n. `deploy/compose.yml` připojí backend do stejné sítě a Traefik ho vystaví na adrese `API_HOSTNAME` s certifikátem Let's Encrypt. Nastavení Traefiku ani n8n se nemění. Hostinger směruje na VPS každou subdoménu `srv1083481.hstgr.cloud`, takže dokud není vlastní doména, backend běží na **`https://hub-api.srv1083481.hstgr.cloud`**. Po koupi domény se jen změní `API_HOSTNAME`.

## 3. Vercel (nový projekt, demo zůstává)

1. **Add New → Project**, stejný repozitář `Softema/softema-hub`.
2. **Root Directory:** `apps/web`. Nastavení buildu vezme z `apps/web/vercel.json`, Node 24 z `engines`.
3. **Environment Variables** (Production):

| Proměnná | Hodnota |
| --- | --- |
| `NEXT_PUBLIC_APP_MODE` | `live` |
| `API_INTERNAL_URL` | `https://hub-api.srv1083481.hstgr.cloud` |
| `HUB_PROXY_SECRET` | stejná hodnota jako v `deploy/.env` |

4. Po prvním nasazení zapsat adresu webu (`https://<projekt>.vercel.app`) do `WEB_ORIGIN` v `deploy/.env` a backend restartovat: `sudo docker compose up -d`.

## 4. První účet

Registrace je vypnutá, účty vznikají jen pozvánkou. První správkyně:

```sh
cd /opt/softema-hub/deploy
sudo docker compose run --rm --workdir /app -e BOOTSTRAP_EMAIL=jmeno@firma.cz api pnpm --filter @softema/db run bootstrap
```

Vypíše jednorázový odkaz `…/pozvanka#…`. Otevřete ho, zvolte jméno a heslo a zapněte dvoufázové ověření. Pak příkaz spusťte **znovu**, aby se z účtu stal správce agentury. Další lidi už zvete v aplikaci (Tým → Pozvat člena).

## 5. E-maily (Resend)

`MAIL_PROVIDER=resend`, `RESEND_API_KEY` a `MAIL_FROM` v `deploy/.env`. **Bez ověřené domény Resend doručí jen na e-mail svého účtu** (odesílatel `onboarding@resend.dev`). Pozvánky a obnova hesla pro ostatní tedy čekají na doménu. Pak se v Resend přidá doména a DNS záznamy a `MAIL_FROM` se změní na adresu z ní.

## 6. Aktualizace

```sh
cd /opt/softema-hub && sudo git pull
cd deploy && sudo docker compose build
sudo docker compose run --rm --workdir /app api pnpm --filter @softema/db run deploy
sudo docker compose up -d
```

Web na Vercelu se nasadí sám po pushi na `main`.

## 7. Zálohy

Free plán Supabase zálohy nedělá, proto je dělá server. `deploy/backup.sh` jednou denně uloží výpis schématu `hub` (`pg_dump`, formát custom) do `/var/backups/softema-hub` (jen root). Záloha tak leží mimo Supabase, kde jsou data. Uchovává 14 dní (`BACKUP_KEEP_DAYS`) a každý výpis ověří přes `pg_restore --list`. Když záloha selže, přijde e-mail na `ALERT_EMAIL` z `deploy/.env` (přes Resend).

```sh
echo '30 2 * * * root /opt/softema-hub/deploy/backup.sh >> /var/log/softema-hub-backup.log 2>&1' | sudo tee /etc/cron.d/softema-hub-backup
sudo /opt/softema-hub/deploy/backup.sh          # první záloha hned
sudo /opt/softema-hub/deploy/restore-check.sh   # test obnovy: dočasný PostgreSQL bez sítě, počty řádků proti produkci
```

**Obnova do Supabase** (jen po rozhodnutí, přepíše data): `pg_restore --clean --if-exists --schema=hub -d "$DATABASE_OWNER_URL" <soubor>`. Role `hub_app`/`hub_auth` a rozšíření ve schématu `extensions` výpis neobsahuje. Vytvoří je migrace (`pnpm --filter @softema/db run deploy`).

Výpis obsahuje hashe hesel a zašifrované 2FA klíče. Kopie mimo server proto jen šifrovaně.

## 8. Monitoring

`.github/workflows/monitor.yml` každých 15 minut zkontroluje:
- web → API → databázi (`/api/health`, který při nedostupné databázi vrátí 503),
- bezpečnostní hlavičky přihlašovací stránky,
- že backend mimo web odmítá požadavky,
- platnost certifikátů aspoň 14 dní.

Selhání pošle GitHub e-mailem tomu, kdo naposledy změnil plán (`cron`) v tomto souboru. Doručení e-mailů z Actions se nastavuje v GitHubu: Settings → Notifications → Actions. Ruční spuštění: Actions → Monitor Softema Hub → Run workflow. GitHub plán pozastaví po 60 dnech bez commitu, pak ho stačí znovu zapnout.
