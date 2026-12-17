## Kravuppfyllnad
 
| Krav | Lösning |
|---|---|
| **G** – Valfri e-handelsplattform | Shopify (utvecklingsbutik) |
| **G** – Produkter administreras i plattformens admin | 100 affischer (ish efter testning av köp) × 6 varianter, importerade via CSV, hanteras i Shopify-admin |
| **G** – Eget tema | Dawn som bas, ombyggt till videobutikstema + egen Liquid-sektion |
| **G** – Google Analytics via Google Tag Manager | GTM-container laddar GA4 (se screenshots nedan), kopplat till Consent Mode |
| **G** – Funktionalitet via API eller kod | Batch-app mot Shopify Admin GraphQL API |
| **G** – Projektet är deployat | Temat är publicerat som butikens live-tema |
| **VG** – Loggning av allt funktionen utför, på egen URL | Varje körning sparas i MongoDB och visas på `/logs` (se hur du ska testa batch funktionen lokalt längre ner)|
| **VG** – Batch-funktionalitet där admin väljer vad och hur | Pris, lager och paket – välj produkter, storlekar, ramar och typ av ändring |

## Google Analytics via Google Tag Manager

GTM (`GTM-W9BHZ895`) laddas i `theme/layout/theme.liquid` via snippets
`gtm-head.liquid` och `gtm-body.liquid`. GA4 (`G-2SB8ML293P`) laddas som
tagg i GTM med utlösaren *Initialization – All Pages*.

**Publicerad GTM-container**

![Publicerad GTM-container](docs/screenshots/gtm-published.png)

**Nätverksanrop till GA4, initierat av GTM**

![Nätverksanrop till GA4](docs/screenshots/network-collect.png)

**GA4 realtidsrapport**

![GA4 realtid – aktiva användare](docs/screenshots/ga4-realtime-1.png)
![GA4 realtid – händelser](docs/screenshots/ga4-realtime-2.png)

## Batch-funktion (VG)
 
En fristående Node/Express-app i `app/` som använder **Shopify Admin GraphQL API** (version 2026-10). Administratören väljer **vilka** produkter och varianter som ska ändras och **hur**:
 
| Åtgärd | Vad admin väljer |
|---|---|
| **Ändra pris** | Procent (±), kronor (±) eller exakt pris · vilka storlekar och ramtyper · valfri avrundning till pris som slutar på 9 |
| **Ändra lager** | Inventering (sätt saldo) eller justering (±) · vilka storlekar och ramtyper |
| **Skapa paket** | En filmserie, storlek och rabatt → skapar en ny paketprodukt med bild, beskrivning och rabatterat pris, publicerad i webbshoppen |
 
Produkterna kan filtreras på titel, serie och lagernivå. **Alla ändringar förhandsgranskas** (före → efter) innan de körs, och planen räknas alltid om på servern från färsk Shopify-data, så att klienten inte kan skicka in egna värden.
 
**Tekniska detaljer**
- **Autentisering:** appen är skapad i Shopify Dev Dashboard och hämtar access token med *client credentials grant*. Token gäller i 24 h, cachas i minnet och förnyas automatiskt.
- **Priser:** `productVariantsBulkUpdate`, ett anrop per produkt.
- **Lager:** `inventorySetQuantities` med `changeFromQuantity` (compare-and-swap) och `@idempotent`. Om lagret har ändrats sedan förhandsgranskningen avbryts ändringen i stället för att skriva över.
- **Paket:** `productCreate` + `productVariantsBulkUpdate` + `publishablePublish`.
- **Rate limiting:** vid `THROTTLED` väntar appen och försöker igen.
- **Säkerhet:** Basic Auth (`admin` + `ADMIN_PASSWORD`) skyddar hela appen.
 
![Ändra pris sidan](docs/screenshots/batch/batch-manager-bild-1.png)

![Ändra pris sidan](docs/screenshots/batch/batch-manager-bild-2.png)

![Hur det ska ändra (dropdown meny)](docs/screenshots/batch/batch-manager-bild-3.png)

![Förhandsgranskning av ändring](docs/screenshots/batch/batch-manager-bild-4.png)

![Lagersaldo ändring](docs/screenshots/batch/batch-manager-bild-5.png)

![Förhandsgranskning av lagersaldo ändring](docs/screenshots/batch/batch-manager-bild-6.png)

![Skapa paket sidan med dropdown meny](docs/screenshots/batch/batch-manager-bild-7.png)

![Storleksändring dropdown meny](docs/screenshots/batch/batch-manager-bild-8.png)

![Förhandsgranskning av paketet](docs/screenshots/batch/batch-manager-bild-9.png)
 
### Loggning (VG)
 
Varje körning sparas i MongoDB (collection `batchLogs`) med tid, åtgärd, inställningar, status, tidsåtgång och **varje enskild ändring** – produkt, variant, lagerplats, gammalt och nytt värde samt OK eller felorsak. Loggen skapas **innan** något ändras i Shopify, så även körningar som kraschar syns. Loggarna visas på **`/logs`**, där varje körning kan öppnas för detaljer (även direkt via `/logs#<logg-id>`).
 
![Alla batch körningar](docs/screenshots/batch/batch-manager-logs-bild-1.png)

![Lyckad körning](docs/screenshots/batch/batch-manager-logs-bild-2.png)

![Misslyckad körning](docs/screenshots/batch/batch-manager-logs-bild-3.png)

**Kod:** `app/src/batch.js` (planering och körning), `app/src/shopify.js`
(API-anrop), `app/src/db.js` (loggning), `app/public/` (gränssnitt).
 
### Köra appen lokalt
 
```bash
cd app
npm install
cp .env.example .env
npm run test:token
npm run dev
```

Scopes som appen behöver: `read_products, write_products, read_inventory, write_inventory, read_locations, read_publications, write_publications`.
---