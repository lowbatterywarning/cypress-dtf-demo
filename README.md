# Cypress DTF hosted demos

- C1717 short sleeve at https://cypress-demo.zamfara.org/
- 6014 long sleeve at https://cypress-demo.zamfara.org/?sleeves=long

The cart is simulated. Artwork and generated files stay in the visitor’s browser for the page session. The garment proofs show placement. The production PNGs contain artwork and text at the chosen print size and 300 DPI.

## Update the demo

Keep a checkout of the private repository at `/opt/docker/cypress-dtf/source`.

    git clone https://github.com/lowbatterywarning/cypress-dtf-demo.git /opt/docker/cypress-dtf/source

Pull and build from that checkout.

    cd /opt/docker/cypress-dtf/source
    git pull --ff-only origin main
    docker build -t cypress-dtf-demo:visual-placement .

Use the current demo service in /opt/docker/cypress-dtf. Record its previous image for rollback, then switch homelab-cypress-dtf.service to the newly built image. Keep the container on its current internal proxy network and route cypress-demo.zamfara.org to cypress-dtf-demo:43171. The existing HTTPS route and query string serve both garment pages.

## Change demo prices

Edit work/cypress-local-preview/print-pricing.json before building. Rates are in whole cents. To keep a separate operator settings file across image rebuilds, mount it read-only and set CYPRESS_DEMO_PRICING_FILE to its container path. Restart the service after changing the file.

## Check the update

Open both public URLs over HTTPS. On C1717, apply the Left chest preset and switch between Medium and Large. The shirt changes size and the design keeps its dimensions. On 6014, add art on the front, back and both sleeves, then try moving sleeve art toward the cuff. With the sample rates, three shirts with all four placements total $78. Add them to the demo cart and download the original artwork, a garment proof, and a production PNG.

The print recommendations and sample illustrations are awaiting review by Cypress DTF. The hosted demo uses simulated pricing and file storage. Shopify checkout and Upload-Lift require a separate test on the unpublished theme.
