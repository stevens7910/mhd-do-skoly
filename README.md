# MHD Do školy – Čimický háj ↔ Odra

Jednoduchá a přehledná mobilní webová aplikace (PWA) pro každodenní cestu autobusem mezi zastávkami **Čimický háj** a **Odra** v Praze 8 (přímé linky **177**, **200** a noční **905**).

## Co aplikace umí
- **Aktuální čas z telefonu** – průběžný odpočet do odjezdu nejbližšího autobusu.
- **Automatické rozpoznání směru podle GPS** – porovná vzdálenost k zastávkám *Čimický háj* a *Odra* a sama vybere **Do školy** nebo **Domů ze školy** (směr lze kdykoli přepnout jedním klepnutím).
- **Živá data z PID (Golemio API)** – zobrazuje reálné odjezdy včetně zpoždění, nízkopodlažnosti a klimatizace.
- **Vestavěný záložní jízdní řád** – funguje okamžitě i bez API klíče nebo bez signálu.
- **Funguje jako aplikace na ploše mobilu (PWA)** – po přidání na plochu se otevírá na celou obrazovku bez adresního řádku.

## Jak zapnout živé odjezdy a zpoždění (zdarma)
1. Otevři [api.golemio.cz/api-keys](https://api.golemio.cz/api-keys/) a zdarma se zaregistruj.
2. Vytvoř nový API klíč a zkopíruj ho.
3. V aplikaci klepni na ikonu **⚙️** vpravo nahoře, vlož klíč a klikni na **Uložit**.

## Jak dostat aplikaci do dceřina telefonu
Pro fungování GPS a instalaci na plochu (PWA) musí aplikace běžet na **HTTPS** (např. zdarma na **Vercel**, **Netlify Drop** nebo **GitHub Pages**):
- **Nejrychlejší cesta (1 minuta):** přetáhni celou složku `mhd-do-skoly` na [app.netlify.com/drop](https://app.netlify.com/drop) – dostaneš okamžitě HTTPS odkaz.
- **Na Androidu (Chrome):** otevři odkaz → menu `⋮` → **Přidat na plochu** / **Nainstalovat aplikaci**.
- **Na iPhonu (Safari):** otevři odkaz → tlačítko **Sdílet** → **Přidat na plochu**.

## Lokální spuštění na počítači
```bash
npx serve ./mhd-do-skoly
```
nebo s Pythonem:
```bash
python -m http.server 8080 --directory ./mhd-do-skoly
```
Pak otevři `http://localhost:8080`.
