# Nasazení API na VPS: změny od 2. 12. 2026

Postup pro správce serveru. **Spouštět jen na výslovný pokyn.** Web na Vercelu se nasazuje sám po pushi na `main`. Tento postup se týká jen API v Dockeru na VPS. Obecný návod je v [NASAZENI.md](NASAZENI.md).

## Co se nasazuje

Na VPS běží API ve verzi **před** commitem `1f9ea4a`. Zvenku se to pozná tak, že `https://softema-hub.vercel.app/api/auth/get-session` vrací 200. Nové API vrací 404.

| Commit | Změna | Dopad |
| --- | --- | --- |
| `6311079` | závislosti: `effect`, `minimatch` | jen obraz |
| `1f9ea4a` | Better-Auth: přes HTTP jen 10 cest, které web volá, token session jen v cookie | chování API |
| `dd76763` | seed a reset jen nad lokální databází | jen skripty, na serveru se nespouštějí |
| `3f5256f` | vlastník databáze mimo běžící API, služba `ops` | `compose.yml`, zálohy |
| `644c157` | zakládání klientských prostorů, **migrace `0005`** (jen nová funkce, tabulky se nemění) | nové API, migrace |
| `f367b8c` | stránkování časové osy: neplatný kurzor vrací 422 | chování API |

**Cíl nasazení:** commit `f367b8c1b3262bcba7e80ef24b0faef0868b715a` (`f367b8c`) ze `main`, CI zelené 2. 12. 2026. Pozdější commit nasazujte, jen pokud má zelené CI a tento postup ho zahrnuje.

**Kompatibilita:**
- Web na Vercelu funguje se starým i novým API. Bez nového API jen nenabízí zakládání prostorů.
- Migrace `0005` jen přidává funkci, takže staré API s ní funguje dál. Při návratu ji není potřeba vracet.

## 0. Před nasazením

```sh
cd /opt/softema-hub
sudo git rev-parse HEAD | sudo tee /root/softema-hub-pred-nasazenim   # commit, na který se lze vrátit
sudo docker image ls | grep softema-hub                               # stávající obraz (staré compose: softema-hub-api:latest)
sudo docker image tag softema-hub-api:latest softema-hub-api:pred-nasazenim
sudo /opt/softema-hub/deploy/backup.sh                                # čerstvá záloha; zapsat název souboru z výpisu
sudo docker compose -f deploy/compose.yml ps                          # api: Up (healthy)
```

## 1. Kód a obraz

```sh
cd /opt/softema-hub
sudo git fetch origin
sudo git checkout --detach f367b8c
cd deploy
sudo docker compose build
```

## 2. Vlastník databáze mimo API (doporučeno ve stejném okně)

Postupujte podle [NASAZENI.md](NASAZENI.md), oddíl 9, „Přepnutí serveru“, krok 1: přesunout `DATABASE_OWNER_URL` a hesla rolí do `deploy/.env.owner`. Krok lze odložit. Nové `compose.yml` dá API vlastníka prázdného i se starým `.env`.

## 3. Migrace

```sh
sudo docker compose run --rm ops pnpm --filter @softema/db run deploy
```

Očekávaný výstup: použitá migrace `0005_create_workspace` a „Role jsou připravené (hub_app beze změny, hub_auth beze změny)“. API až do kroku 4 běží ve staré verzi a migrace mu nevadí.

## 4. Spuštění nového API

```sh
sudo docker compose up -d
sudo docker compose ps                                  # api: Up (healthy) do 30 s
sudo docker compose logs --tail 50 api                  # „Nest application successfully started“, žádné ERROR
```

## 5. Ověření

Na serveru:

```sh
curl -s http://127.0.0.1:4100/api/health                                         # {"status":"ok"}
sudo docker compose exec api sh -c 'test -z "$DATABASE_OWNER_URL" && echo "API bez vlastníka: OK"'
```

Zvenku (z libovolného počítače):

```sh
W=https://softema-hub.vercel.app
curl -s -o /dev/null -w "%{http_code}\n" $W/api/auth/get-session                 # 404 = běží nové API
curl -s $W/api/health                                                            # {"status":"ok"}
```

V GitHubu: Actions → Monitor Softema Hub → Run workflow. Musí projít.

V prohlížeči:
1. Přihlásit se jako správce agentury s 2FA. Kontakty a tým se načtou.
2. Otevřít přepínač prostorů. Je tam položka „Nový klientský prostor“. **Testovací prostor v produkci nezakládejte:** smazat ho v aplikaci zatím nejde. Založte až skutečného klienta, nebo jen dialog otevřete a zavřete.
3. Otevřít kontakt s historií delší než 50 událostí (pokud existuje). Tlačítko „Načíst starší události“ načte další stránku.
4. Přihlásit se jako člen bez správcovské role. Položka „Nový klientský prostor“ tam není.

Zálohy (pokud se v kroku 2 přepínalo):

```sh
sudo /opt/softema-hub/deploy/backup.sh          # bez řádku VAROVÁNÍ
```

## 6. Návrat při chybě

**Migrace v kroku 3 selhala:** API pořád běží ve staré verzi, nic dalšího se nezměnilo.
1. Zjistit příčinu z výpisu.
2. Pokud funkce vznikla jen zčásti, odstranit ji a označit migraci jako vrácenou:
   ```sh
   sudo docker compose run --rm ops sh -c 'cd packages/db && node -e "
     const pg=require(\"pg\"); const c=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL});
     c.connect().then(()=>c.query(\"drop function if exists hub.create_workspace(uuid, text)\")).then(()=>c.end())"'
   sudo docker compose run --rm ops sh -c 'cd packages/db && pnpm exec prisma migrate resolve --rolled-back 0005_create_workspace'
   ```
3. Vrátit kód: `cd /opt/softema-hub && sudo git checkout --detach $(sudo cat /root/softema-hub-pred-nasazenim)`.

**Nové API po kroku 4 nenaběhne nebo se chová špatně:**

```sh
cd /opt/softema-hub
sudo git checkout --detach $(sudo cat /root/softema-hub-pred-nasazenim)
cd deploy
# Pokud se v kroku 2 přepínalo: staré compose i staré zálohy čtou vlastníka jen z .env.
sudo sh -c 'cat .env.owner >> .env' && sudo rm .env.owner
sudo docker image tag softema-hub-api:pred-nasazenim softema-hub-api:latest
sudo docker compose up -d --no-build
curl -s http://127.0.0.1:4100/api/health
```

- Migrace `0005` může zůstat, staré API ji nepoužívá.
- Web na Vercelu se starým API funguje, jen nenabízí zakládání prostorů.
- Prostory založené mezi nasazením a návratem zůstanou v databázi a správci agentury je dál uvidí.

**Obnova dat ze zálohy** jen při poškození dat a po rozhodnutí, protože přepíše data. Postup je v [NASAZENI.md](NASAZENI.md), oddíl 7.

## Po nasazení

- V [DEPLOY-CHECKLIST.md](DEPLOY-CHECKLIST.md) zapsat datum nasazení a výsledek ověření.
- Smazat starý obraz: `sudo docker image rm softema-hub-api:pred-nasazenim`, nejdřív po týdnu bez problémů.
