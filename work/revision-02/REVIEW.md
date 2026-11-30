# Revision 02 merchant review

Use the product dropdown to compare seven Cypress catalog examples. Product View edits the design in inches. Model View shows the same placement on a matching human photo where one is available. Garment proofs use the selected product view. Placements without dedicated photographs show “Waiting for photo”.

| Style | Available photography | Still needed |
| --- | --- | --- |
| Comfort Colors C1717 tee | Color-specific fronts, 21 photographed backs and 26 front model views | Sleeve photos and remaining back/model photos |
| Comfort Colors 6014 long sleeve | Front, back, Watermelon front model | Dedicated sleeve/cuff photos and other matching model views |
| Gildan 18000 sweatshirt and 18500 hoodie | 38 crewneck colors and 47 hoodie colors. SanMar flat fronts and backs, and separately photographed model views | Dedicated sleeve photos and merchant-confirmed print measurements |
| Q-Tees Q800 tote | Front and back in Black, Navy and Natural | Lifestyle/model views |
| Richardson 112FP cap | Front in Black, Navy and White | Worn views and additional approved print areas |
| Augusta 6886 jersey | Front and back in 12 colorways | Worn views |

The [Cypress product references](sources.json) identify the source listings. The [photo manifest](views.json) records per-view source URLs and preview coordinates for the added images. Missing model photos disable Model View. Areas without a verified product photo are unavailable. Changing back to a supported color restores its editable placement.

The supplied placement guides show a centered 4 × 4 in short sleeve, a lengthwise 3.15 × 15.75 in long sleeve, and a 2.5 × 1.5 in cuff placement 1–2 in above the seam. The hoodie and crewneck use the long-sleeve guide provisionally. These diagrams are for reference while the matching placement photos are pending.

## Run the comparison

Use Node 24. Set `CYPRESS_PREVIEW_PORT=43174` and run `node work/test-cypress-pilot.mjs --preview`. The storefront is at `http://127.0.0.1:43174/` and operator settings are at `/operator`. Both support `?product=18000` and the other six style IDs. Settings, fonts, saved designs and cart exports belong to the visitor's browser.

For public review, build this branch as a second service, with separate ingress and the exact public HTTPS origin in `CYPRESS_STUDIO_PUBLIC_ORIGIN`. The Docker default proposes `https://cypress-rev2.zamfara.org`. Its DNS and proxy route require provisioning on the demo host. The original public demo continues to use its own image and hostname.

## Acceptance

Run `node --test work/test-studio-origin.mjs`, `node work/test-cypress-studio.cjs` and `node work/test-revision-02.cjs`. Browser tests use Playwright and Chrome. Set `CYPRESS_SAMPLE_DIR` to export a sample original, garment proof, 300 DPI production PNG and order JSON. Set `CYPRESS_SCREENSHOT_DIR` on the shirt suite for desktop and phone screenshots.

Before Shopify integration the merchant should confirm variant IDs, available sizes and inventory, garment measurements, area limits, method eligibility, prices and discount tiers. The five added styles use fixture variants. Published catalog pages were rate-limited when checking Shopify variant data. Preview calibration is provisional, including for accessory surfaces. The simulated order records approval, geometry, method, quantities and prices. Shopify checkout, durable file storage, and factory calibration require separate integration testing.

Cypress listing photo references: [tee](photos/C1717.jpg), [crewneck](photos/18000.jpg), [hoodie](photos/18500.jpg), [tote](photos/Q800.jpg), [cap](photos/112FP.jpg), [jersey](photos/6886.jpg).
