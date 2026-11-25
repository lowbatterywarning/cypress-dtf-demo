# Cypress DTF hosted demos

## Local merchant revision (2026-11-25)

This checkout includes the merchant revision described in `MERCHANT-REVIEW.md`, based on GitHub `main` at `8010f0d`. The revision has **not been deployed** to the hosted demo or Shopify. The live Shopify theme has not been changed.

Run the local demo with Node 24 or later:

    node work/test-cypress-pilot.mjs --preview

Open `http://127.0.0.1:43171/` for C1717 and `http://127.0.0.1:43171/?sleeves=long` for 6014. Set `CYPRESS_PREVIEW_PORT` to use a different port.

Completed in the demo:

- Uploads appear automatically on the main garment canvas, with automatic placement and live color, size, slider and mouse/touch drag updates.
- Front, Back, Left Sleeve, Right Sleeve, Pocket and applicable cuff views sit below the preview. Front artwork offers full-front, left-chest and right-chest positions. Print size controls preserve artwork proportions.
- Both garments start with a Front sample. Every other supported area gets an editable sample on its first visit. Automatic samples are **preview-only**: viewing, dragging, resizing, positioning or adding text does not add print charges. **Use this sample** includes the edited design without resetting its layout; uploading artwork includes that area automatically. At least one supported print area must be explicitly included before adding shirts to the simulated cart.
- Samples and uploads retain their edits across views, colors, sizes and methods. Removing artwork keeps that area empty until **Use sample** or a page reload. Reset placement retains its preview/order status. Front position presets share the Front artwork. Automatic samples that finish loading late do not switch the current view or replace an explicit upload or sample selection.
- DTF, Puff, Glitter and Embroidery use visible method buttons. These cotton sample garments do not offer sublimation by default; it remains configurable for eligible products. DTF exports a transparent 300 DPI production PNG. Other methods export original artwork and garment proofs for review.
- Apply to All Sizes shares a composition by default. Uncheck it and choose a preview size to edit independent layouts. Add to cart prepares each selected size's files automatically.
- Bulk discounts combine selected size quantities, update in both directions, and show subtotal, rate, savings and discounted total. The simulated cart uses the same combined quantity. The supplied 0/5/10/15/20 percent tiers are **sample settings**. Demo settings lets an operator edit tier starting quantities and rates in the current browser tab; shared defaults are in `work/cypress-local-preview/print-pricing.json` under `bulkDiscounts`.
- Desktop uses two columns. Mobile stacks the same controls with touch targets and quantity controls sized for narrow screens. The mockup variation notice is visible below the estimate.

Pending Shopify integration:

- Real variants, inventory, durable Upload-Lift original/proof/production links, and order/fulfillment metadata.
- Shopify-enforced prices and discounts, merchant admin settings, real cart/checkout behavior and unpublished-theme end-to-end validation. The demo settings panel is not Shopify admin.
- Merchant confirmation of method compatibility, final prices and discount tiers, calibrated print areas and non-DTF production formats.

Browser checks (headless Chrome; no Shopify credentials or theme writes):

    node work/test-cypress-pilot.mjs
    node work/test-cypress-merchant.cjs

The merchant checks also require Playwright available in `node_modules` or `NODE_PATH`. Both suites use an isolated Chrome profile; set `CYPRESS_CHROME_PATH` for a different Chrome installation in the merchant suite. Set `CYPRESS_SCREENSHOT_DIR` to choose its screenshot destination. Verified at 1440px desktop, 768/1024px tablet, and 360/390px mobile, including touch dragging, discount boundaries, local file replacement, independent size exports, and proof-only methods.

The merchant suite also runs `work/cypress-review-checks.cjs`: it locates solid artwork pixels to test visible mouse/touch hit targets, delays upload and preview responses to check session switching, tests replacement/removal and cart retry behavior, checks the Artwork anchor, and verifies an isolated EUR pricing configuration. The canvas preserves its bitmap aspect ratio, and successful uploads activate a matching inline session while retaining other sides' drafts. `currency` in the pricing file controls the summary, breakdown and simulated cart; omitted inline currency defaults to USD.

`work/cypress-sample-checks.cjs` exercises every supported sample area on both models at desktop and mobile widths, method/color changes, saved edits, preview-only cart blocking, promotion with independent size layouts, included-only pricing and exports, removal/reset/reload, and late sample-generation races. Preview artwork URLs and cached generated files are stripped from order properties unless that print area is explicitly included.

## Existing hosted demo URLs

- C1717 short sleeve at https://cypress-demo.zamfara.org/
- 6014 long sleeve at https://cypress-demo.zamfara.org/?sleeves=long

The cart is simulated. Artwork and generated files stay in the visitor’s browser for the page session. Each customized shirt uses one print method. DTF exports a transparent 300 DPI production PNG. Embroidery, puff, and sublimation provide the original artwork and garment proofs for review while production formats are being confirmed.

## Update the demo

Keep a checkout of the private repository at `/opt/docker/cypress-dtf/source`.

    git clone https://github.com/lowbatterywarning/cypress-dtf-demo.git /opt/docker/cypress-dtf/source

Pull and build from that checkout.

    cd /opt/docker/cypress-dtf/source
    git pull --ff-only origin main
    docker build -t cypress-dtf-demo:visual-placement .

Use the current demo service in /opt/docker/cypress-dtf. Record its previous image for rollback, then switch homelab-cypress-dtf.service to the newly built image. Keep the container on its current internal proxy network and route cypress-demo.zamfara.org to cypress-dtf-demo:43171. The existing HTTPS route and query string serve both garment pages.

## Configure the demo

The **Demo settings** button below the product title opens controls for method availability, prices in dollars, and recommended sizes. Changes apply to the current garment and stay in the same browser tab through reloads. **Restore defaults** returns to the configuration supplied by the server. Update the settings file below to change shared defaults for everyone.

Edit `work/cypress-local-preview/print-pricing.json` before building. The `methods` entries define sample size presets and file output. Each model's `garments.<model>.methods` map lists the methods it offers and can override a method's `designSizes`, `placements`, `rates`, or `output`. Placement IDs are `front`, `back`, `pocket`, `left-sleeve`, `right-sleeve`, `left-cuff`, and `right-cuff`. Use `short-sleeve` and `long-sleeve` for sleeve size recommendations.

Rates are in whole cents. Set `rates.garmentCents` and price each placement under `rates.placements`. To price the shirt and front together, set `rates.frontWithGarmentCents`. The default DTF rates also accept the original top-level `frontWithGarmentCents`, `backCents`, and `sleeveCents` settings. Missing rates show **Price to confirm**. To keep an operator settings file across builds, mount it read-only and set `CYPRESS_DEMO_PRICING_FILE` to its container path. Restart the service after changing the file.

## Check the update

Open both public URLs over HTTPS. On C1717, select DTF, add artwork to both Front and Pocket, and switch the garment preview size. On 6014, open each cuff close-up and drag the design to the edge of the ribbing. Check the original, proof, and production PNG downloads for each side. Switch to Embroidery and review the designs before adding them again. Check that the cart shows the method and the original and proof downloads. With the sample rates, three DTF shirts with front, back and both sleeves total $78.

The method availability, print recommendations, and sample illustrations await review by Cypress DTF. Shopify checkout and Upload-Lift require a separate test on the unpublished theme.
