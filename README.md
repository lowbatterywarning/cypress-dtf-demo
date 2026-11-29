# Revision 02 comparison demo

See the [Revision 02 review guide](work/revision-02/REVIEW.md) for the seven-product catalog, photo coverage, test commands, and separate deployment. This branch uses port 43174 for side-by-side review when launched as documented. The sections below describe the original two-shirt demo.

# Cypress DTF hosted demos

The Docker image sets `CYPRESS_STUDIO_PUBLIC_ORIGIN=https://cypress-demo.zamfara.org` for hosted mode. The proxy must preserve the public Host header. Cart requests require the exact configured HTTPS Origin and Host. The public demo settings page at `/operator` stores garment settings and fonts in each visitor’s browser. Refresh the shopper page to apply changes. Clearing site data restores defaults. Settings writes require the same HTTPS Origin and Host as cart requests. Leave this variable unset for local HTTP development. Run `node --test work/test-studio-origin.mjs` to check both modes without contacting the public site.

## Local Design Studio revision (2026-11-26)

Run `node work/test-cypress-pilot.mjs --preview` with Node 24 or later. Open [C1717](http://127.0.0.1:43171/) or [6014](http://127.0.0.1:43171/?sleeves=long). The default local entry now opens Product Selection. Both shirts start blank. Customize It opens the studio and the Product button returns to the same selections.

Add PNG/JPEG images or editable text to any supported area. The dotted boundary and corner handles appear only in the editor. Dimensions and offsets use inches. Width and height start linked. Automatic background removal targets a uniform edge-connected background and requires approval. Zoom, area selection and preview size do not change the artwork. Individual size layouts branch from the shared design. A newly ordered size without an existing layout inherits the displayed layout.

Save Design stores one editable draft per product on this browser and origin, including source artwork, approved background edits and custom fonts. Cart files are also stored locally. Each ordered size has a garment proof for each decorated area. DTF also includes transparent 300 DPI production PNGs. The order details download records variant IDs, placements, dimensions, revision, approval, quantities and discounts.

Open [C1717 operator settings](http://127.0.0.1:43171/operator) or [6014 operator settings](http://127.0.0.1:43171/operator?sleeves=long) to manage method restrictions, examples and descriptions, charges in whole cents, stock overrides, size limits, discounts and quality thresholds. Local previews can read existing server defaults. New operator edits are browser-specific. Font uploads accept TTF and OTF and apply to both shirts in the same browser. Refresh the shopper tab after editing settings.

The local server rechecks variant stock, method eligibility, geometry, file manifest, approval revision and price when adding to cart. Inventory uses fixture values. Front DTF starts at $15 for standard sizes using the supplied sample rates. Production pricing, garment calibration, external storage and Shopify cart/checkout integration still need merchant integration. Human model imagery, PDF/SVG input and machine-ready files for non-DTF methods are deferred.

Run `node work/test-cypress-studio.cjs` with Playwright available to Node. It covers the current entry point at 1440, 390 and 360 pixels. The older pilot and merchant suites below use the previous fixtures. Start the previous interactive builder with `node work/test-cypress-pilot.mjs --preview --legacy`.

## Previous merchant revision (2026-11-25)

This checkout includes the merchant revision described in `MERCHANT-REVIEW.md`, based on GitHub `main` at `8010f0d`. The revision has **not been deployed** to the hosted demo or Shopify. The live Shopify theme has not been changed.

Run the local demo with Node 24 or later:

    node work/test-cypress-pilot.mjs --preview --legacy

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
