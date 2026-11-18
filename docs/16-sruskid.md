# SruSkid

An extension of the existing SruNal app catalogue, initially for Almaty.

## Interface

Keep the shell, routes, Telegram light/dark tokens, Inter typography and Material Symbols. Use the existing 4 px spacing rhythm, 16-18 px card radii and 44 px touch targets. Price-first product cards, compact store filters and no decorative animation. Design calibration: variance 3, motion 2, density 6, asset dependence 6, brand fidelity 10.

## Data

Public offers are a dated snapshot, never inventory guarantees. A refresh script imports official sources into `web/public/skid/catalog.json`; known expired offers are hidden from current results and basket totals, and available in a labelled archive. Unknown expiry is null, never invented. No end-date labels are shown. Each store's last successful verification time survives source failures. Images are cached locally as WebP. Prices, bonuses and conditional promotions have different types.

Magnum: public catalogue API with `city=almaty`. Galmart: public catalogue API with `City: 1` (2 is Astana); prices are explicitly online prices. Toimart: public product cards tied to their actual catalogue period. SMALL: the scanned PDF was read with OCR and visually verified page by page. `scripts/small_catalog_reviewed.json` binds titles, prices, dates and image crops to the source SHA-256. Changed PDFs require new OCR and price review before publishing. Install the importer dependencies with `python -m pip install -r scripts/requirements-skid.txt`.

Twelve product sections, including Treats, Drinks and Dairy, use common labels and classification keywords from `backend/internal/apps/skid/sections.json`. Product type takes priority over flavour by choosing the earliest matching keyword. Broad campaign titles without a product type stay Other. Favorites and shopping lists are stored on this device, scoped to the signed-in user. Subscriptions belong to the authenticated server account.

Run `python scripts/update_skid.py` to refresh before a build and daily using the deployment host's scheduler. Browser refresh only reads the snapshot. Compose mounts `web/public/skid` read-only into the API so atomic imports are visible without rebuilding. Apply migration `000044_skid_subscriptions`, and enable the existing Compose `notifications` profile with the existing bot username, token and delivery/identity keys. These are deployment preparations; the live server has not been changed.

## Subscriptions

Authenticated `GET /api/v1/skid/subscriptions` returns this user's sections and general bot opt-in. `PUT /api/v1/skid/subscriptions/{section}` accepts `{"enabled":true}` or `false`. Unknown sections and fields are rejected. Bot write access is requested through Telegram before enabling general notifications via the existing bot-access endpoint. Anonymous preview cannot pretend a server subscription was saved. Unsubscribing leaves other apps' notifications alone.

The API checks the published snapshot on startup and every three minutes. First use establishes a quiet baseline. New eligible offers are grouped into one encrypted outbox digest per matching user per import. Transaction locks and event keys prevent duplicate imports across API instances. Only active users with general opt-in receive deliveries. Sources must have been successfully verified within 48 hours; archive rows never enter the queue.

Subscription changes cancel pending SruSkid digests. The existing worker rechecks opt-in, subscriptions and digest expiry before delivery. SruSplit's debt and amount settings do not silence or rewrite these notifications. Digests expire within 24 hours or at the earliest known promotion end. Buttons open the selected section via `skid_sweets` (or another valid section); `skid` opens all offers.

## Price tools

Migration `000045_skid_price_tools` adds current verified prices, observed price history and per-user watches. The API records only real eligible catalogue observations, retains history for 90 days and exposes up to 120 observations from the last 30 days with the actual minimum. A newly tracked product can initially have one point; previous prices are not fabricated. Prices which disappear from a refreshed catalogue become unavailable.

Authenticated `GET /api/v1/skid/offers/{offer}/history`, `GET /api/v1/skid/watches`, `PUT /api/v1/skid/watches/{offer}` with integer minor-unit `target_price`, and `DELETE /api/v1/skid/watches/{offer}` serve the UI. Each account can watch up to 100 current priced offers. Watches are specific to an offer and retailer. The target fires once on reaching or falling below it, then re-arms after a rise above the threshold or unavailability. A newer pending alert replaces an older one for that offer. Changes and cancellation invalidate pending deliveries, and the worker rechecks the user's current target and fresh availability before sending. Browser development can save a muted watch; Telegram bot messages require explicit write access and general opt-in.

The importer includes Arzan's canonical product key and fresh same-city in-stock prices from all supported chains, including non-promotional prices, as comparison quotes. Basket comparison matches exact keys only; official products without a shared identifier remain unmatched across chains. Rows show coverage and partial totals; only complete baskets can be ranked cheapest or used to calculate savings. Manual items cannot silently become priced matches. Minimum branch prices depend on the address and exclude delivery.

Unit prices use Arzan's authoritative per-unit data or a conservative printed package quantity for direct sources. Ambiguous bundles and mixed quantities do not receive an invented normalization. The frontend shows prices per kg or litre. Budget bundles use semantic product slots within an exact minor-unit budget and respect the selected source: movie night has salty snacks and a cold drink, tea break has desserts and tea/coffee, breakfast uses suitable breakfast staples rather than arbitrary pantry items. Different chains' copies of a canonical product cannot fill multiple slots. Adding a bundle updates the shared shopping list together. No scanner or camera access is included.

## Local review

The source switch offers All, Our sources and Arzan. Our sources is selected by default and its active button has a gold highlight. Explicit `source=all` and `source=arzan` links preserve the other modes; `source=official` is also accepted. It filters offers, favorites, counts and available store choices. The selection survives section navigation. Switching source resets the selected store; the shopping list and its total always include saved items from both sources.

In `web`, run `npm ci` and `npm run dev -- --host 127.0.0.1 --port 5184`. Open `http://localhost:5184/skid-preview.html` for a development-only preview without a database or Telegram login. This entry point is not part of the production build. Production access remains `/apps/skid` inside the existing session gate; Telegram start parameter: `skid`.

Arzan is imported into the same product feed, search, sections, favorites and shopping list. There is no outbound comparison banner. The adapter uses the public website's anonymous session flow, verifies Almaty as city 1, and reads up to ten pages of its discounts endpoint (currently nine pages). It imports in-stock, non-hidden, non-age-restricted rows with a real promotion and a lower price than the regular price of that same store. A different chain's maximum price is never presented as a discount. Existing Magnum shelf prices remain distinct from MagnumGO online offers.

Each Arzan product has its own verification timestamp, online-price label and source attribution. Multiple Almaty branches are reduced to the lowest qualifying price per product and chain, explicitly labelled as a price starting from that amount. Prices can depend on the delivery address. Rows last observed more than 48 hours ago are excluded from current results and notifications. Verification-only timestamp changes never create another notification. Arzan failure preserves its last snapshot and timestamp. Only allowlisted public image CDN hosts are fetched; missing images use the normal placeholder.

SMALL campaign scans are no longer displayed as unreadable promotional thumbnails. Their purchase and reward conditions are ordinary text in the card and detail view. Non-product campaigns open Details instead of adding a generic promotion to the shopping list. The original source remains optional evidence in the detail view.

Checks: `node --test src/apps/skid/model.test.ts` from `web`; `python -m unittest discover -s scripts -p test_update_skid.py` from the project root; `npm run build` from `web`.

The reviewed SMALL issue covers 4-17 November 2026: 69 rows are archived and two inset promotions have their own later expiry. Two ambiguous cover bundles were omitted. Its index can return 403; the importer then checks the last verified PDF directly. A changed scan or failed fetch preserves the old snapshot with an unavailable-source warning, rather than making expired prices current.

## Verification

Checks include the production build, focused model/importer tests and Go subscription/notification/link tests. Set `SRUNAL_TEST_DATABASE_URL` to a disposable PostgreSQL database to exercise integration tests, which use isolated schemas and a fake Telegram sender. They cover baseline silence, category matching, deduplication, stale/expired offers, idempotent subscription, opt-out, cancellation, threshold crossings, history and safe links. No real messages are sent. Authenticated HTTP workflows and invalid request handling are checked locally.

The screenshots below predate sections and subscriptions. Current browser automation is unavailable due to a desktop runtime error, so the new layout has not been visually checked in a browser. PDF pages and extracted photo samples were inspected directly.

On Windows, stop the local Vite process before running the importer if it holds `catalog.json` open and rename fails with WinError 5, then restart Vite. Publishing stays atomic; the importer retries briefly, and the API closes its reader before doing database work. No in-place partial JSON fallback is used.

- [Mobile, light theme](screenshots/sruskid-mobile-light.jpg)
- [Wide screen, dark theme](screenshots/sruskid-desktop-dark.jpg)
