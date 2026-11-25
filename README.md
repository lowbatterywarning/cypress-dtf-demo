# Cypress DTF hosted demos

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
