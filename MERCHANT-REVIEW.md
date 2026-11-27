# Merchant revision review

## November 26 Design Studio revision

The current local builder follows the two-screen final revision and the merchant’s Add Text request. The current route starts with a blank garment. Images and text can be mixed in each print area. C1717 and 6014 have chest positions, and 6014 retains its two independent cuffs. Neither model has a pocket. The new regression suite verifies the product-to-studio handoff, touch editing, independent exports, transparency, discounts, approval gating, saved designs and font retention. See README for the local operator URLs and integration boundaries. The November 25 notes below describe the earlier builder.

Baseline: `8010f0d6bd54f59397b81c4d24868e1efbfb6ee3`, confirmed against private GitHub HEAD on 2026-11-25. Read README and implementation before editing. Source requirements: the three-page Cypress DTF revision PDF and supplied product-builder image. Document instructions are product requirements, not authorization to publish or change Shopify.

| Merchant requirement | Baseline implementation | Revision scope |
| --- | --- | --- |
| Live artwork on main image, including after color changes | Artwork only rendered in Preview and Edit dialog; color change requires review | Inline demo canvas, automatic placement and color updates |
| Main-page print sizes with preserved proportions | Proportional dimensions and placement presets in dialog | Move controls inline; add Small, Medium, Large, Extra Large choices |
| Method buttons below main image | Method dropdown; DTF, embroidery, puff, sublimation; no glitter | Visible buttons, Glitter proof workflow; sublimation only when configured for an eligible product |
| Automatic combined-size bulk discounts | No discount calculation | Editable sample tiers, subtotal, percentage, savings and discounted total; same calculation for simulated cart |
| Mouse and touch drag; retain sliders | Pointer drag and sliders already implemented in dialog | Reuse on main canvas and verify both pointer types |
| Apply to all sizes and individual size edits | One layout adapted to selected sizes; no explicit checkbox or individual layouts | Shared default plus independent per-size compositions and exports |
| Front, Back, Left Sleeve, Right Sleeve below image; auto switch on upload | Separate upload sections; view switch inside dialog | Main-page view buttons and upload-driven view switching; retain pocket and independent cuffs |
| Mockup disclaimer | Sample illustration note only | Add the merchant's exact customer-facing disclaimer |

## Existing demo capabilities to preserve

Color and quantity selection; original artwork; simulated cart; artwork and text layers; garment-boundary checks; independent sleeve/cuff placement; transparent 300 DPI DTF PNGs; original and garment-proof downloads for other methods; configurable sample methods, prices and recommendations. Browser-session files are not durable orders.

## Follow-up review fixes

The local follow-up review corrected canvas aspect-ratio drag targeting, asynchronous upload/session switching, configured-currency formatting, and the Artwork navigation anchor. The merchant browser suite now finds visible artwork pixels independently of the editor's pointer formula, tests both models at 1440/390/360px, delays uploads and mockup responses, verifies replacement/removal and upload-during-save retries, and checks EUR summary/cart consistency. Both browser suites pass after these fixes.

## Automatic samples follow-up

Both models show a Front sample initially and initialize each other supported print area on first visit. User-selected behavior: automatic samples are preview-only, and the cart requires at least one explicit artwork upload or **Use this sample** selection. Promotion preserves the edited composition, including per-size layouts. Browsing and editing previews creates no print charges or production/proof exports; their URLs are excluded from order properties. Explicit removal is respected until manual sample selection or page reload. Slow automatic samples cannot steal the selected view or overwrite an explicit upload. The added sample regressions run inside the merchant browser suite on desktop and mobile.

## Pending Shopify integration

No live theme writes or deployment are part of this revision. Real product and inventory mapping, Upload-Lift event/storage integration, durable original/proof/production URLs, actual cart and checkout price enforcement, Shopify discount rules/admin settings, fulfillment/order metadata, and unpublished-theme end-to-end tests remain pending. Method compatibility, calibrated garment areas, final rates/tiers and non-DTF production formats require merchant confirmation. The demo settings panel is not Shopify admin.
