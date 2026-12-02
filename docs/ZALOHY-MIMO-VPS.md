# Návrh: šifrované zálohy mimo VPS

Stav k 2. 12. 2026: **návrh, zatím neimplementováno.** K dokončení chybí rozhodnutí v posledním oddílu.

## Proč

`deploy/backup.sh` dělá každou noc výpis schématu `hub` na VPS (`/var/backups/softema-hub`, 14 dní) a test obnovy z 18. 11. prošel. Zálohy ale leží na stejném serveru:

- Při ztrátě nebo kompromitaci VPS zmizí i historie záloh. Zůstanou jen aktuální data v Supabase.
- Free plán Supabase sám zálohy nedělá.
- Standard Softema („Zálohy a obnova“) chce kopii mimo provozní prostředí.

Výpis obsahuje osobní údaje kontaktů, hashe hesel a zašifrované 2FA klíče. Mimo server proto smí jen **šifrovaný**, a to už na VPS, ještě před odesláním.

## Návrh

**Nástroj: [restic](https://restic.net)** v oficiálním Docker obrazu (verzi připnout), spouštěný v `backup.sh` hned po úspěšném `pg_dump` a `pg_restore --list`.

- Šifruje na VPS (AES-256 s autentizací). Úložiště vidí jen šifrovaná data a nezná klíč.
- Deduplikuje: denní výpisy se z velké části opakují, takže přenos i objem zůstanou malé.
- Řídí uchovávání a ověřuje integritu (`restic check`).
- Podporuje SFTP i S3, takže výběr úložiště lze později změnit.

Tok dat:

```
Supabase (EU) ──pg_dump──> VPS: /var/backups/softema-hub (14 dní, jako dnes)
                                 └─restic (šifrování na VPS)──> úložiště mimo VPS (jiný poskytovatel, EU)
```

**Uchovávání** (návrh): 14 denních, 8 týdenních, 12 měsíčních záloh (`restic forget --keep-daily 14 --keep-weekly 8 --keep-monthly 12 --prune`).

**Konfigurace na serveru:** nový soubor `deploy/.env.backup` (chmod 600, jen root, nikdy v Gitu):

```sh
RESTIC_REPOSITORY=…      # adresa úložiště podle zvolené varianty (není tajná)
RESTIC_PASSWORD=…        # openssl rand -base64 48; bez něj zálohy nikdo nepřečte
# přístup k úložišti podle varianty (klíče S3 nebo SSH klíč pro SFTP)
```

Krok v `backup.sh` poběží jen tehdy, když `.env.backup` existuje. Bez něj se nic nemění. Při selhání přijde stejný e-mail jako dnes (`ALERT_EMAIL`).

**Ověřování:**
- týdně `restic check --read-data-subset=5%` z cronu,
- čtvrtletně test obnovy přímo ze vzdálené kopie: varianta `restore-check.sh`, která výpis stáhne přes restic do dočasného kontejneru bez sítě a porovná počty řádků s produkcí,
- záznam do [DEPLOY-CHECKLIST.md](DEPLOY-CHECKLIST.md), bod 10.

## Varianty úložiště (všechny v EU, jiný poskytovatel než Hostinger a Supabase)

| Varianta | Přístup | Ochrana proti smazání z napadeného VPS | Poznámka |
| --- | --- | --- | --- |
| **A. Backblaze B2, region EU Central** | S3 API | **Ano:** aplikační klíč bez práva mazat + Object Lock | Doporučená. Ověřte aktuální ceník. |
| **B. Cloudflare R2, jurisdikce EU** | S3 API | Ano: bucket lock (retenční pravidlo) | R2 je v cílovém stacku zadání (S3/R2). Ověřte aktuální ceník. |
| **C. Hetzner Storage Box** | SFTP | **Ne:** s přístupem z VPS jde zálohy i smazat | Levné, Hetzner je v cílové architektuře. Bez ochrany před mazáním. |

**Doporučení: A**, případně B, pokud se R2 bude stejně zavádět pro soubory. Klíčový rozdíl je ochrana před smazáním. Útočník, který ovládne VPS, by u varianty C mohl smazat lokální i vzdálené zálohy. U A a B má VPS jen klíč pro zápis. Mazání starých záloh (`forget --prune`) pak běží jednou měsíčně z jiného počítače s jiným klíčem, nebo ho řeší retenční pravidlo úložiště.

## Odhad práce po rozhodnutí

1. Založit úložiště a dva klíče: zápis pro VPS a správu pro údržbu. Dělá vlastník účtu.
2. Doplnit krok restic do `backup.sh`, týdenní `restic check`, variantu `restore-check.sh` a test skriptu. Asi půl dne práce v repozitáři.
3. Na VPS (jen na tvůj výslovný pokyn): `deploy/.env.backup`, `restic init`, první záloha, test obnovy ze vzdálené kopie a zápis do checklistu.

## Rozhodnutí, která chybí

1. **Úložiště:** A (B2 EU), B (R2 EU), nebo C (Storage Box). Kdo založí firemní účet a platí ho (ne osobní účet).
2. **Ochrana proti smazání:** jen zápis z VPS a údržba odjinud (doporučeno), nebo jednodušší plný přístup z VPS.
3. **Uchovávání:** potvrdit 14 / 8 / 12, nebo jinak.
4. **Kdo drží `RESTIC_PASSWORD`:** dvě osoby a firemní správce hesel. Bez hesla nejde zálohu obnovit, ani když úložiště funguje.
5. **Předání přístupu:** klíče k úložišti a `RESTIC_PASSWORD` zapíše správce přímo do `deploy/.env.backup` na serveru, ne přes chat, e-mail ani Git. Mně stačí adresa úložiště (není tajná) a potvrzení, že soubor existuje.
6. **Smlouva o zpracování osobních údajů** s poskytovatelem (DPA) a záznam v evidenci zpracování: výpis obsahuje osobní údaje kontaktů.
