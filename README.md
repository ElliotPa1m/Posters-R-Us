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

Fristående Node/Express-app i `app/` som använder Shopify Admin GraphQL API.
Administratören väljer **vilka** produkter/varianter som ska ändras och **hur**:

- **Ändra pris** – ±%, ±kr eller exakt pris, per storlek/ram, valfri avrundning till 9
- **Ändra lager** – inventering (sätt saldo) eller justering (±), per lagerplats
- **Skapa paket** – samlar en filmserie till en rabatterad paketprodukt

Alla ändringar förhandsgranskas (före → efter) innan de körs.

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

Varje körning sparas i MongoDB med tid, åtgärd, inställningar, status och
varje enskild ändring (gammalt/nytt värde, OK/fel). Loggarna visas på `/logs`.
Loggen skapas innan något ändras, så även misslyckade körningar syns.

![Alla batch körningar](docs/screenshots/batch/batch-manager-logs-bild-1.png)

![Lyckad körning](docs/screenshots/batch/batch-manager-logs-bild-2.png)

![Misslyckad körning](docs/screenshots/batch/batch-manager-logs-bild-3.png)

**Kod:** `app/src/batch.js` (planering och körning), `app/src/shopify.js`
(API-anrop), `app/src/db.js` (loggning), `app/public/` (gränssnitt).