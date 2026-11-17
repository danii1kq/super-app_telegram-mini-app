# SruSkid

An extension of the existing SruNal app catalogue, initially for Almaty.

## Interface

Keep the shell, routes, Telegram light/dark tokens, Inter typography and Material Symbols. Use the existing 4 px spacing rhythm, 16-18 px card radii and 44 px touch targets. Price-first product cards, compact store filters and no decorative animation. Design calibration: variance 3, motion 2, density 6, asset dependence 6, brand fidelity 10.

## Data

Public offers are a dated snapshot, never inventory guarantees. A refresh script imports official sources into `web/public/skid/catalog.json`; the app filters expired offers in the Almaty timezone. It preserves each store's last successful update when a source fails. Imported images are stored locally. Prices, bonuses and conditional promotions have different types.

Magnum: public catalogue API with `city=almaty`. Galmart: public catalogue API with `City: 1` (2 is Astana); prices are explicitly online prices. SMALL: official PDF catalogue, currently a scan with no text layer, so no unverified product prices are extracted. Toimart: official catalogues and public product cards, tied to their actual catalogue period.

Favorites and shopping lists are stored on this device, scoped to the signed-in SruNal user. They are not shared or synced across devices. Basket comparisons and notifications are outside this first release.

Run `python scripts/update_skid.py` to refresh before a build. Run daily using your scheduler when deploying; the app itself never claims a refresh happened just because it fetched the snapshot. No new server service or database migration is needed.

## Local review

In `web`, run `npm ci` and `npm run dev -- --host 127.0.0.1 --port 5184`. Open `http://localhost:5184/skid-preview.html` for a development-only preview without a database or Telegram login. This entry point is not part of the production build. Production access remains `/apps/skid` inside the existing session gate; Telegram start parameter: `skid`.

Arzan is linked as an external comparison service. No Arzan data, API credentials or private integration are copied into SruSkid.

Checks: `node --test src/apps/skid/model.test.ts` from `web`; `python -m unittest discover -s scripts -p test_update_skid.py` from the project root; `npm run build` from `web`.

The committed snapshot is a reviewable first dataset. A production rollout needs a scheduled importer; browser refresh reads the last snapshot and does not run the importer. SMALL can reject server requests with 403, in which case the previous PDF link and its real verification time are retained, with a source-update warning.

## Verification

Production build and eight focused tests passed. Browser checks covered searching for milk, filtering prices up to 300 KZT, Galmart promotion conditions, the SMALL PDF entry, favorites, adding a manual item, quantities, marking purchases and persistence across reload. No console errors or horizontal overflow at 390 px and 1024 px. The development entry was confirmed absent from the production output.

- [Mobile, light theme](screenshots/sruskid-mobile-light.jpg)
- [Wide screen, dark theme](screenshots/sruskid-desktop-dark.jpg)
