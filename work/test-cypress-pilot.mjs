import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdtemp, readdir } from 'node:fs/promises';
import { reviseCatalogs } from './revision-02/catalog.mjs';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { crc32 } from 'node:zlib';
import { studioApi, isLocalOperator } from './cypress-local-preview/studio/server.mjs';

const work = path.dirname(fileURLToPath(import.meta.url));
const preview = process.argv.includes('--preview');
const theme = path.join(work, 'cypress-theme-pilot');
const previewDir = path.join(work, 'cypress-local-preview');
const demoSettings = JSON.parse(await readFile(path.join(previewDir, 'print-pricing.json'), 'utf8'));
const pricing = process.env.CYPRESS_DEMO_PRICING_FILE ? {
  ...demoSettings, ...JSON.parse(await readFile(process.env.CYPRESS_DEMO_PRICING_FILE, 'utf8'))
} : demoSettings;
if (!Array.isArray(pricing.bulkDiscounts) || !pricing.bulkDiscounts.length ||
    pricing.bulkDiscounts[0].min !== 1 || pricing.bulkDiscounts[0].percent !== 0 ||
    pricing.bulkDiscounts.some((tier, index, tiers) => !Number.isSafeInteger(tier.min) || tier.min < 1 ||
      !Number.isFinite(tier.percent) || tier.percent < 0 || tier.percent > 100 ||
      (index && tier.min <= tiers[index - 1].min))) {
  throw new Error('Configure increasing whole bulk quantities starting at 1 / 0%, and percentages from 0 to 100.');
}
if (!/^[A-Z]{3}$/.test(pricing.currency) ||
    ![pricing.frontWithGarmentCents, pricing.backCents, pricing.sleeveCents]
      .every((value) => Number.isSafeInteger(value) && value >= 0)) {
  throw new Error('Configure a currency and nonnegative prices in whole cents in print-pricing.json.');
}
const read = (file) => readFile(path.join(theme, file), 'utf8');
const snippet = await read('snippets/cypress-artwork-editor.liquid');
const gridSnippet = await read('snippets/size-qty-grid.liquid');
const grid = gridSnippet.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const gridStyles = gridSnippet.match(/{% style %}([\s\S]*?){% endstyle %}/)[1];
const sideMarkup = snippet.match(/{%- for side in artwork_sides -%}([\s\S]*?){%- endfor -%}/)[1];
const labels = {
  front: 'Front', back: 'Back', 'left-sleeve': 'Left sleeve', 'right-sleeve': 'Right sleeve',
  pocket: 'Pocket', 'left-cuff': 'Left cuff', 'right-cuff': 'Right cuff'
};
const sleeveFields = { 'left-sleeve': 'fixture-left-sleeve', 'right-sleeve': 'fixture-right-sleeve' };
const cuffFields = { 'left-cuff': 'fixture-left-cuff', 'right-cuff': 'fixture-right-cuff' };
const sleeveImage = (style, side, color) => `/sleeves/${style}/${side}/${encodeURIComponent(color)}.svg`;
const cuffImage = (side, color) => `/cuffs/${side}/${encodeURIComponent(color)}.svg`;
const longSleeveFrame = [0, 0, 380, 700];
const shortSleeveFrame = [0, 0, 360, 440];
// The cuff crop and printable outline use the long-sleeve drawing's coordinates.
const cuffFrame = [68, 498, 220, 178];
const longSleevePhotoWidthIn = 12.6;
const cuffOutline = [[106, 576], [248, 576], [244, 631], [229, 641], [118, 642], [106, 634]];
const cuffPath = 'M99 568 Q177 576 256 565 L250 635 Q249 646 231 648 Q177 655 117 649 Q99 647 99 636Z';
const mockup = (image) => ({ image, chestFraction: .40, lengthFraction: .74, centerX: .5, collarY: .22 });
const printArea = (widthIn, heightIn) => ({ widthIn, heightIn, dpi: 300, leftIn: -widthIn / 2, topIn: 3 });
const photoDirectory = path.join(work, 'c1717-preview-photos');
const photos = JSON.parse(await readFile(path.join(photoDirectory, 'preview-index.json'), 'utf8'));
const c6014PhotoDirectory = path.join(work, 'c6014-preview-photos');
const c6014 = JSON.parse(await readFile(path.join(c6014PhotoDirectory, 'catalog.json'), 'utf8'));
const c6014TorsoPhotos = JSON.parse(await readFile(path.join(c6014PhotoDirectory, 'torso-sources.json'), 'utf8'));
const c6014Sizes = [...new Set(c6014.variants.map(({ o }) => o[1]))];
const c6014Measurements = {
  Small: { chestIn: 18.25, lengthIn: 26.625 },
  Medium: { chestIn: 20.25, lengthIn: 28 },
  Large: { chestIn: 22, lengthIn: 29.375 },
  'X large': { chestIn: 24, lengthIn: 30.75 }
};
const c6014Torso = new Map();
for (const { name, view, photo, chestFraction, lengthFraction, centerX, collarY } of c6014TorsoPhotos) {
  if (!c6014Torso.has(name)) c6014Torso.set(name, {});
  c6014Torso.get(name)[view] = { image: `/photos/6014/torso/${photo}`, chestFraction, lengthFraction, centerX, collarY };
}
const colorName = (color) => color === 'Midnighth' ? 'Midnight' : color;
const previewColors = Object.fromEntries(photos.map(({ Color, File, portrait, chestFraction }) => [Color, {
  front: {
    image: `/photos/${File}`,
    // Chest spans are measured per photo. Collar and body-length landmarks are approximate.
    chestFraction,
    lengthFraction: portrait ? .77 : .86,
    centerX: .5,
    collarY: portrait ? .17 : .13
  },
  back: mockup(Color === 'Ivory' ? '/ivory-back.svg' : '/pepper-back.svg')
}]));
const config = {
  colorOption: 1,
  sizes: {
    Medium: { chestIn: 20.25, lengthIn: 28, sleevePreviewScale: .92, front: printArea(10, 12), back: printArea(10, 12) },
    Large: { chestIn: 22, lengthIn: 29.375, sleevePreviewScale: 1, front: printArea(11, 13), back: printArea(10, 12) }
  },
  fields: { front: 'clekewli2l4f', back: 'clftfjgteeyd' },
  colors: {
    Pepper: { front: mockup('/pepper-front.svg'), back: mockup('/pepper-back.svg') },
    Ivory: { front: mockup('/ivory-front.svg'), back: mockup('/ivory-back.svg') },
    Midnighth: previewColors.Midnighth
  }
};
const c6014Config = {
  colorOption: 1,
  sizes: Object.fromEntries(c6014Sizes.map((size) => [size, {
    ...c6014Measurements[size],
    sleevePreviewScale: c6014Measurements[size].chestIn / c6014Measurements['X large'].chestIn,
    front: printArea(10, 12),
    back: printArea(10, 12)
  }])),
  fields: config.fields,
  colors: Object.fromEntries(c6014.colors.map(({ name }) => [name, c6014Torso.get(name)]))
};
function sleeveConfig(style, garment) {
  const fields = { ...garment.fields, ...sleeveFields };
  const colors = Object.fromEntries(Object.entries(garment.colors).map(([color, mockups]) => {
    const sleeves = Object.fromEntries(Object.keys(sleeveFields).map((side) => [side, {
      image: sleeveImage(style, side, color),
      centerX: side === 'left-sleeve' ? .47 : .53,
      hemY: style === 'short' ? .84 : .91,
      printWidthFraction: style === 'short' ? .47 : .25,
      hemOffsetIn: style === 'short' ? .5 : .95
    }]));
    return [color, { ...mockups, ...sleeves }];
  }));
  return { ...garment, sleeveStyle: style, fields, colors };
}

// Sample outlines follow the usable fabric. Replace these with photo-specific measurements for production.
function torsoFabric({ centerX: x, collarY, chestFraction, lengthFraction }) {
  const top = collarY + .016;
  const bottom = Math.min(.945, collarY + lengthFraction - .065);
  const half = chestFraction / 2 - .021;
  return [[x - half + .06, top], [x + half - .06, top],
    [x + half, top + .14], [x + half * .94, bottom - .025], [x + half * .80, bottom],
    [x - half * .80, bottom], [x - half * .94, bottom - .025], [x - half, top + .14]];
}

function sleeveFabric(style, side) {
  const long = style === 'long';
  const points = long ? [[128, 98], [196, 102], [228, 151], [247, 560], [113, 560], [111, 178], [115, 127]] :
    [[110, 100], [209, 100], [245, 145], [257, 344], [226, 353], [91, 354], [83, 186], [90, 137]];
  return fabricInFrame(points, long ? longSleeveFrame : shortSleeveFrame, side);
}

function fabricInFrame(points, [left, top, width, height], side) {
  const normalized = points.map(([x, y]) => [(x - left) / width, (y - top) / height]);
  return side.startsWith('right-') ? normalized.map(([x, y]) => [1 - x, y]).reverse() : normalized;
}

function garmentMethods(settings, model) {
  const dtfRates = {
    frontWithGarmentCents: settings.frontWithGarmentCents,
    placements: { back: settings.backCents, 'left-sleeve': settings.sleeveCents, 'right-sleeve': settings.sleeveCents }
  };
  return Object.fromEntries(Object.entries(settings.garments[model].methods).map(([id, overrides]) => {
    const method = settings.methods[id];
    if (!method || !['png-300', 'proof'].includes(method.output)) {
      throw new Error(`Configure an output for ${model} ${id} in print-pricing.json.`);
    }
    const rates = { ...(id === 'dtf' ? dtfRates : {}), ...method.rates, ...overrides.rates,
      placements: {
        ...(id === 'dtf' ? dtfRates.placements : {}), ...method.rates?.placements, ...overrides.rates?.placements
      }
    };
    return [id, { ...method, ...overrides, rates, designSizes: { ...method.designSizes, ...overrides.designSizes } }];
  }));
}

function visualConfig(garment, style, settings) {
  const model = style === 'long' ? '6014' : 'C1717';
  const fields = { ...garment.fields, pocket: 'fixture-pocket' };
  if (style === 'long') Object.assign(fields, cuffFields);
  const colors = Object.fromEntries(Object.entries(garment.colors).map(([color, views]) => [color,
    Object.fromEntries(Object.entries(views).map(([side, view]) => {
      if (side.endsWith('-sleeve')) return [side, {
        image: view.image,
        photoWidthIn: style === 'long' ? longSleevePhotoWidthIn : 10.25,
        fabric: sleeveFabric(style, side)
      }];
      const backIllustration = style === 'short' && side === 'back';
      const photo = backIllustration ? {
        ...view, image: `/short-back/${encodeURIComponent(color)}.svg`, collarY: .19, lengthFraction: .74
      } : view;
      return [side, { ...photo, fabric: torsoFabric(photo) }];
    }))]));
  if (style === 'long') {
    for (const [color, views] of Object.entries(colors)) {
      for (const side of Object.keys(cuffFields)) {
        views[side] = {
          image: cuffImage(side, color),
          photoWidthIn: longSleevePhotoWidthIn * cuffFrame[2] / longSleeveFrame[2],
          fabric: fabricInFrame(cuffOutline, cuffFrame, side)
        };
      }
    }
  }
  return { ...garment, fields, colors, model, placementMode: 'visual', inline: preview, currency: settings.currency,
    bulkDiscounts: settings.bulkDiscounts, methods: garmentMethods(settings, model) };
}

function renderEditor(config, storefront) {
  const actionMarkup = Object.entries(config.fields).map(([side, id]) => sideMarkup
    .replace(/{%- if config.fields\[side\] == blank -%}[\s\S]*?{%- endif -%}/, '')
    .replace(/{%- assign side_name .*?-%}/, '')
    .replace(/{%- if side != 'front' and side != 'back' -%}[\s\S]*?{%- endif -%}/,
      side === 'front' || side === 'back' ? '' : `<div data-cypress-original-upload="${side}"${side.endsWith('-sleeve')
        ? ` data-cypress-sleeve-upload="${side}"` : ''}>${uploadBox(side, id, storefront)}</div>`)
    .replace('<div data-artwork-placement="{{ side }}">', (markup) =>
      markup + (side === 'front' || side === 'back' ? uploadBox(side, id, storefront) : ''))
    .replaceAll('{{ side }}', side)
    .replaceAll('{{ side_name }}', labels[side].toLowerCase())).join('');
  return snippet.slice(snippet.indexOf('<cypress-artwork-editor>'))
    .replace(/{{ config .*? }}/, () => JSON.stringify(config))
    .replace(/\s*{%- assign artwork_sides [\s\S]*?{%- endfor -%}/, () => actionMarkup)
    .replace('<p data-artwork-print-area></p>', (markup) => config.sleeveStyle === 'long' && !config.placementMode
      ? `${markup}<p>Mockups show approximate placement.</p>` : markup)
    .replaceAll('{{ form_id }}', 'product-form');
}
const c1717Sizes = ['Medium', 'Large', '3XL'];
const shortVariants = (colors, visual) => Object.keys(colors).flatMap((color, i) => c1717Sizes.map((size, j) => ({
  id: (i + 1) * 100 + j, o: [color, size], p: visual ? (size === '3XL' ? 2450 : 1975) : 1800, a: true
})));
const c1717Swatches = [
  ['Pepper', '#545456'], ['Moss', '#777b6a'], ['Graphite', '#49454b'], ['Bay', '#b9c3b6'], ['Ivory', '#eee7da'],
  ['Yam', '#be7453'], ['Blue Jean', '#64738a'], ['Black', '#252525'], ['White', '#f1f0f4'], ['Crunchberry', '#e87b90'],
  ['Blossom', '#f7d6e5'], ['Berry', '#875d70'], ['Midnighth', '#405164'], ['ChalkyMint', '#a1deda'], ['Espresso', '#7d6458'],
  ['Violet', '#9687c2'], ['Watermelon', '#f1747e'], ['Orchid', '#e0cde0'], ['Flo Blue', '#708bd0'], ['Butter', '#f7eac3'],
  ['Island Green', '#01c0a1'], ['Burnt Orange', '#ea7f45'], ['Neon Pink', '#ff7db5'], ['Light green', '#598271'],
  ['Granite', '#a0a1a5'], ['Crimson', '#bb5a65'], ['Mystic Blue', '#5b7cc5'], ['Chambray', '#ccdfea']
];
const c1717Colors = c1717Swatches.filter(([name]) => previewColors[name]).map(([name, hex]) => ({
  name, hex, src: previewColors[name].front.image
}));
const c6014Colors = c6014.colors.map(({ name, hex, photo }) => ({
  name, hex, src: name === 'Watermelon' || !photo ? c6014Torso.get(name).front.image : `/photos/6014/${photo}`
}));
const previewHeader = `<header class="preview-header">
  <div class="preview-header-inner">
    <img src="/preview/logo.png" alt="Cypress DTF" width="208" height="42">
    <nav aria-label="Product preview"><a href="#colors">Colors</a><a href="#sizes">Size &amp; quantity</a><a href="#artwork">Artwork</a></nav>
    <span class="preview-mode">Cypress DTF Demo</span>
  </div>
</header>`;
const gallery = (colors, selected) => `<div class="preview-gallery">
  <div class="preview-gallery-thumbs" role="group" aria-label="Shirt colors">
    ${colors.map(({ name, src }) => `<button type="button" class="preview-thumb" data-photo-color="${name}" title="${colorName(name)}" aria-label="Show ${colorName(name)}" aria-pressed="${name === selected.name}">
      <img src="${src}" alt="" width="72" height="72" loading="lazy" decoding="async">
    </button>`).join('')}
  </div>
  <figure class="preview-photo">
    <img id="preview-garment" src="${selected.src}" alt="${colorName(selected.name)} garment photo" width="930" height="930">
    <figcaption><span id="preview-photo-color">${colorName(selected.name)}</span><span>Front view</span></figcaption>
  </figure>
</div>`;
const uploadBox = (side, id, storefront) => {
  const label = labels[side];
  const name = label.toLowerCase();
  return `<div class="cl-upload--wrapper fixture-upload" id="${id}" data-fixture-upload="${side}">
    <div class="preview-upload-info"><strong>${side === 'pocket' ? 'Pocket / left chest' : label} artwork</strong>
      ${storefront ? '<small data-upload-filename aria-live="polite">PNG or JPEG</small>' : ''}
    </div>
    ${storefront ? `<div class="preview-upload-controls">
      <button type="button" class="btn btn--secondary" data-sample="${side}" aria-label="Use sample artwork for the ${name}">Use sample</button>
      <label class="btn btn--secondary preview-file">Choose file<input type="file" aria-label="Choose ${name} artwork file" accept="image/png,image/jpeg" data-local-upload="${side}"></label>
      <button type="button" class="btn btn--secondary" data-remove-upload="${side}" aria-label="Remove ${name} artwork" hidden>Remove</button>
    </div>` : ''}
    <input type="hidden" name="properties[${label} upload]">
  </div>`;
};
function fixture(style, visual = preview, settings = pricing) {
  const long = style === 'long';
  const storefront = visual || long;
  const short = visual ? { ...config, colors: previewColors, sizes: {
    Medium: { ...config.sizes.Medium, sleevePreviewScale: .87 },
    Large: { ...config.sizes.Large, sleevePreviewScale: .94 },
    '3XL': { chestIn: 27.75, lengthIn: 32.5, sleevePreviewScale: 1 }
  } } : config;
  const garment = style ? sleeveConfig(style, long ? c6014Config : short) : short;
  const activeConfig = visual ? visualConfig(garment, style, settings) : garment;
  const title = long ? c6014.title : 'Customize Comfort Colors Blank Adult Heavyweight T-Shirt C1717';
  const sizes = long ? c6014Sizes : c1717Sizes;
  const variants = long ? c6014.variants : shortVariants(short.colors, visual);
  const colors = long ? c6014Colors : c1717Colors;
  const selected = long ? colors[0] : colors.find(({ name }) => name === 'Pepper');
  const fromPrice = long ? new Intl.NumberFormat('en-US', { style: 'currency', currency: c6014.currency })
    .format(Math.min(...variants.map(({ p }) => p)) / 100) : '$19.75';
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${storefront ? '<meta name="robots" content="noindex, nofollow">' : ''}
<title>${storefront ? `${title} | Cypress DTF Preview` : 'Cypress DTF editor fixture'}</title>
<link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="/editor.css">
${storefront ? '<link rel="stylesheet" href="/preview/preview.css"><link rel="stylesheet" href="/preview/merchant-builder.css">' : `
<style>
:root{--colorBtnPrimary:#0a214b;--colorBtnPrimaryText:white;--colorTextBody:#0a214b;--colorBorder:#d6dce6;--colorBody:white;--typeBasePrimary:Arial;--typeHeaderPrimary:Arial;--typeBaseSize:16px;--typeHeaderSize:30px}
body{margin:24px;font:16px Arial;color:#0a214b} .fixture{max-width:640px;margin:auto}
.fixture-upload{border:1px dashed #7da4ad;padding:18px;margin:12px 0}
</style>`}
${storefront ? `<style>${gridStyles}</style>` : ''}
<body${storefront ? ' class="cypress-local-preview"' : ''}>
${storefront ? previewHeader : ''}
<main class="product-single__meta fixture">
${storefront ? `${gallery(colors, selected)}<section class="preview-product">
  <h1>${title}</h1>
  ${visual ? '<div class="preview-settings-hint"><p>Adjust sample methods, sizes and prices for this demo.</p><button type="button" class="btn btn--secondary" data-demo-settings-open>Demo settings</button></div>' : ''}
  ${visual ? '' : `<p class="preview-price">From ${fromPrice}</p>`}
  <p class="preview-print-note"><a class="text-link" href="${long ? '/' : '/?sleeves=long'}">${long ? 'Preview C1717 short sleeves' : 'Preview 6014 long sleeves'}</a></p>
  <fieldset class="variant-input-wrap preview-colors" id="colors" data-index="option1">
    <legend>Color <span id="preview-selected-color">${colorName(selected.name)}</span></legend>
    <div class="preview-swatches">${colors.map(({ name, hex }) => `<label class="preview-swatch">
      <input type="radio" name="color" value="${name}"${name === selected.name ? ' checked' : ''}>
      <span class="preview-swatch-label"><span class="preview-swatch-dot" style="--swatch:${hex}" aria-hidden="true"></span>${colorName(name)}</span>
    </label>`).join('')}</div>
  </fieldset>` :
`<h1>Comfort Colors C1717</h1>
<fieldset class="variant-input-wrap" data-index="option1"><legend>Color</legend>
<label><input type="radio" name="color" value="Pepper" checked>Pepper</label>
<label><input type="radio" name="color" value="Ivory">Ivory</label>
<label><input type="radio" name="color" value="Midnighth">Midnight</label></fieldset>`}
<size-qty-grid${storefront ? ' class="sqg" id="sizes" data-size-name="Size"' : ''} hidden data-form-id="product-form" data-size-index="1">
${storefront ? `<div class="sqg__head"><span class="sqg__title">Size &amp; quantity</span><span class="sqg__hint">Enter a quantity for each size you need</span></div>
<div class="sqg__grid" role="group" aria-label="Quantity per size">${sizes.map((size, index) => `
  <div class="sqg__cell" data-size="${size}">
    <label class="sqg__size" for="qty-${index}">${size}</label><span class="sqg__price" data-sqg-price${visual ? ' hidden' : ''}></span>
    <div class="preview-qty-controls">
      <button type="button" class="sqg__btn" data-sqg-dec aria-label="Decrease ${size} quantity">&minus;</button>
      <input class="sqg__qty" id="qty-${index}" data-sqg-qty type="number" min="0" step="1" inputmode="numeric" placeholder="0" aria-label="${size} quantity">
      <button type="button" class="sqg__btn" data-sqg-inc aria-label="Increase ${size} quantity">+</button>
    </div>
  </div>`).join('')}</div>` : sizes.map((size) => `<label class="sqg__cell" data-size="${size}">${size}<span data-sqg-price></span><input data-sqg-qty type="number"></label>`).join('')}
<div class="sqg__summary" data-sqg-summary${visual ? ' hidden' : ' aria-live="polite"'}></div><p class="sqg__error" data-sqg-error role="alert" hidden></p>
<script type="application/json" data-sqg-variants>${JSON.stringify(variants)}</script>
</size-qty-grid>
<form action="/cart/add" id="product-form">
${storefront ? `<label class="preview-personalization">Add your personalization <span>(optional)</span><textarea rows="2" name="properties[Notes]" placeholder="Leave any notes about your design"></textarea></label>
<div class="preview-artwork" id="artwork">` : '<label>Personalization<input name="properties[Notes]" value="Keep this note"></label>'}
<script src="/editor.js"></script>
${renderEditor(activeConfig, storefront)}
${storefront ? `</div>${visual
  ? `<p class="preview-print-note">Demo methods, sizes and prices are sample settings. ${long ? 'Sleeve views use sample illustrations.' : 'Back and sleeve views use sample illustrations.'}</p>
<div class="preview-estimate" data-demo-estimate aria-live="polite">
  <div><strong data-demo-estimate-title>Demo estimate</strong><strong data-demo-unit-price></strong></div>
  <p data-demo-breakdown></p>
  <p data-demo-subtotal></p>
</div>`
  : long ? '' : '<p class="preview-print-note">Sample print placement and back and sleeve mockups.</p>'}` : ''}
<button type="submit" class="btn" data-add-to-cart><span data-add-to-cart-text>Add to cart</span></button>
</form>
${storefront ? '<section class="preview-cart" aria-live="polite" hidden></section></section>' : ''}
</main>
<script>${grid}</script>
<script src="${storefront ? '/fixture-preview.js' : '/fixture.js'}"></script>
${visual ? '<script src="/preview/merchant-builder.js"></script><script src="/preview/demo-settings.js"></script>' : ''}
</body>
</html>`;
}

const simulated = `
const uploads = {};
const posts = [];
let fail = '';
let art;
const generatedLabels = ${JSON.stringify(Object.fromEntries(Object.entries(labels).flatMap(([side, label]) => [
  [`${side}-proof`, `_${label} garment proof`], [`${side}-print`, `_${label} production PNG`]
])))};
const createImage = (type = 'image/png', width = 120, height = 80, inset = 0) => new Promise((resolve) => {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e55928';
  ctx.fillRect(inset, inset, width - inset * 2, height - inset * 2);
  canvas.toBlob((blob) => resolve(URL.createObjectURL(blob)), type);
});
const emit = (target, name, detail) => target.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
const uploadFor = (side) => document.querySelector('[data-fixture-upload=' + side + ']');
const announce = (side, type = 'added', variant, url = art, previewOnly = false) => {
  const wrapper = uploadFor(side);
  if (!variant) wrapper.querySelector('input[type="hidden"]').value = type === 'added' ? url : '';
  emit(wrapper, 'upload:' + type, { url, meta: { variant, previewOnly } });
};
for (const field of document.querySelectorAll('[data-cypress-artwork-upload]')) {
  const role = field.dataset.cypressArtworkUpload;
  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = 'properties[' + generatedLabels[role] + ']';
  field.append(input);
  emit(field, 'upload:ready', {
    async uploadFile(file) {
      if (fail === role) { fail = ''; throw new Error('Fixture failure'); }
      (uploads[role] ||= []).push(file);
      const url = 'https://files.example.test/' + file.name;
      input.value = url;
      return { url };
    }
  });
}
const realFetch = window.fetch;
window.fetch = (url, options) => {
  if (url === '/cart/add.js') {
    const { items } = JSON.parse(options.body);
    posts.push(items);
    return Promise.resolve(Response.json({ items }));
  }
  return realFetch(url, options);
};
createImage().then((url) => { art = url; document.body.dataset.fixtureReady = 'true'; });
const set = (selector, value) => {
  const input = document.querySelector(selector);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const click = (selector) => document.querySelector(selector).click();
const shown = (selector) => !document.querySelector(selector).hidden;
const openSide = (side) => click('[data-artwork-side=' + side + '] [data-artwork-open]');
const getPng = async (role, index = -1) => Array.from(new Uint8Array(await uploads[role].at(index).arrayBuffer()));
const pixel = async (role, x, y, index = -1) => {
  const bitmap = await createImageBitmap(uploads[role].at(index));
  const canvas = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, x, y, 1, 1, 0, 0, 1, 1);
  bitmap.close();
  return Array.from(ctx.getImageData(0, 0, 1, 1).data);
};
`;
const previewControls = `
const displayColor = ${colorName};
const placementLabels = ${JSON.stringify(labels)};
const money = (cents) => new Intl.NumberFormat('en-US', { style: 'currency', currency: ${JSON.stringify(pricing.currency)} }).format(cents / 100);
const estimateBox = document.querySelector('[data-demo-estimate]');
const demoEditor = document.querySelector('cypress-artwork-editor');
const methodSelect = demoEditor.querySelector('[data-artwork-method]');
const validRate = (value) => Number.isSafeInteger(value) && value >= 0;
function estimate(properties, quantity) {
  const method = [...methodSelect.options].find((option) => option.text === properties?.['Print method']);
  const rates = demoEditor.config?.methods?.[method?.value]?.rates;
  if (!rates) return null;
  const decorated = Object.entries(placementLabels).filter(([, label]) => properties[label + ' upload']);
  if (!decorated.length) return null;
  const bundledFront = properties['Front upload'] && validRate(rates.frontWithGarmentCents);
  const charges = [[bundledFront ? 'Shirt with front print' : 'Shirt',
    bundledFront ? rates.frontWithGarmentCents : rates.garmentCents]];
  for (const [side, label] of decorated) {
    if (side !== 'front' || !bundledFront) charges.push([label, rates.placements[side]]);
  }
  if (charges.some(([, cents]) => !validRate(cents))) return null;
  const unit = charges.reduce((sum, [, cents]) => sum + cents, 0);
  return { unit, total: unit * quantity, charges };
}
function refreshEstimate() {
  if (!estimateBox) return;
  const grid = document.querySelector('size-qty-grid');
  const quantity = grid.lines.reduce((sum, line) => sum + line.quantity, 0);
  const entries = Object.fromEntries(new FormData(grid.form));
  const method = methodSelect.selectedOptions[0]?.text;
  const properties = { 'Print method': method };
  for (const [side, label] of Object.entries(placementLabels)) {
    if (demoEditor.supportsPlacement(side) && !demoEditor.state[side].previewOnly) properties[label + ' upload'] = entries['properties[' + label + ' upload]'];
  }
  const quote = estimate(properties, quantity);
  estimateBox.querySelector('[data-demo-estimate-title]').textContent = method ? method + ' demo estimate' : 'Demo estimate';
  const needsArtwork = demoEditor.inline && !Object.keys(placementLabels).some(side => demoEditor.hasOrderArtwork(side));
  estimateBox.querySelector('[data-demo-unit-price]').textContent = needsArtwork ? 'Choose artwork to see total' : quote ? money(quote.unit) + ' per shirt' : 'Price to confirm';
  estimateBox.querySelector('[data-demo-breakdown]').textContent = quote
    ? quote.charges.map(([label, cents], i) => label + ' ' + (i ? '+' : '') + money(cents)).join(' · ') : '';
  estimateBox.querySelector('[data-demo-subtotal]').textContent = quote && quantity
    ? quantity + (quantity === 1 ? ' shirt · ' : ' shirts · ') + money(quote.total) : '';
}
const thumbnailStrip = document.querySelector('.preview-gallery-thumbs');
const thumbnails = [...thumbnailStrip.querySelectorAll('[data-photo-color]')];
function revealThumbnail(thumbnail) {
  const strip = thumbnailStrip.getBoundingClientRect();
  const thumb = thumbnail.getBoundingClientRect();
  const scrollOffset = (start, end, min, max) => start < min ? start - min : Math.max(0, end - max);
  // Scroll the strip without moving the page away from the color swatches.
  const left = scrollOffset(thumb.left, thumb.right, strip.left + 4, strip.left + thumbnailStrip.clientWidth - 4);
  const top = scrollOffset(thumb.top, thumb.bottom, strip.top + 4, strip.top + thumbnailStrip.clientHeight - 4);
  if (left || top) thumbnailStrip.scrollBy({ left, top });
}
const sampleDesign = (side) => new Promise((resolve) => {
  const canvas = document.createElement('canvas');
  canvas.width = 900; canvas.height = 440;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f2bc77';
  ctx.textAlign = 'center';
  ctx.font = 'bold 148px Arial';
  ctx.fillText('CYPRESS', 450, 207);
  ctx.font = 'bold 78px Arial';
  ctx.fillText(({ front: 'PRINT CLUB', back: 'TEXAS', 'left-sleeve': 'LEFT', 'right-sleeve': 'RIGHT',
    pocket: 'POCKET', 'left-cuff': 'LEFT CUFF', 'right-cuff': 'RIGHT CUFF' })[side], 450, 313);
  canvas.toBlob((blob) => resolve(URL.createObjectURL(blob)));
});
const originalNames = new Map();
const sampleRequests = new Map();
const initializedSamples = new Set();
function setUpload(side, url, filename, status, previewOnly = false) {
  sampleRequests.delete(side);
  initializedSamples.add(side);
  const wrapper = uploadFor(side);
  originalNames.set(url, filename);
  announce(side, 'added', undefined, url, previewOnly);
  wrapper.querySelector('[data-upload-filename]').textContent = status;
  wrapper.querySelector('[data-remove-upload]').hidden = false;
}
async function addSample(side, previewOnly = false) {
  if (!previewOnly && demoEditor.inline && demoEditor.state[side]?.previewOnly && demoEditor.state[side].url) {
    sampleRequests.delete(side);
    uploadFor(side).querySelector('[data-upload-filename]').textContent = 'Sample artwork included';
    demoEditor.includePreviewSample(side);
    refreshEstimate();
    return;
  }
  initializedSamples.add(side);
  const request = Symbol();
  sampleRequests.set(side, request);
  const url = await sampleDesign(side);
  if (sampleRequests.get(side) !== request) {
    URL.revokeObjectURL(url);
    return;
  }
  if (previewOnly && !demoEditor.supportsPlacement(side)) {
    sampleRequests.delete(side);
    initializedSamples.delete(side);
    URL.revokeObjectURL(url);
    return;
  }
  uploadFor(side).querySelector('[data-local-upload]').value = '';
  setUpload(side, url, side + '-sample.png', previewOnly ? 'Sample preview · Not included' : 'Sample artwork included', previewOnly);
}
function ensureSample(side) {
  if (!demoEditor.inline || !side || !demoEditor.supportsPlacement(side) ||
      initializedSamples.has(side) || demoEditor.state[side].url) return;
  addSample(side, true);
}
demoEditor.addEventListener('cypress:refresh', () => {
  ensureSample(demoEditor.activeSide || 'front');
  refreshEstimate();
});
for (const type of ['upload:added', 'upload:removed']) document.addEventListener(type, event => {
  const side = event.target.closest?.('[data-fixture-upload]')?.dataset.fixtureUpload;
  if (!side || event.detail?.meta?.variant === 'thumbnail') return;
  if (type === 'upload:removed' && demoEditor.state?.[side]?.url !== event.detail?.url) return;
  initializedSamples.add(side);
  sampleRequests.delete(side);
});
document.addEventListener('click', (event) => {
  const color = event.target.closest('[data-photo-color]')?.dataset.photoColor;
  if (color) document.querySelector('input[name="color"][value="' + CSS.escape(color) + '"]').click();
  const side = event.target.closest('[data-sample]')?.dataset.sample;
  if (side) addSample(side);
  const remove = event.target.closest('[data-remove-upload]');
  if (remove) {
    const side = remove.dataset.removeUpload;
    const wrapper = uploadFor(side);
    sampleRequests.delete(side);
    initializedSamples.add(side);
    announce(side, 'removed', undefined, wrapper.querySelector('input[type="hidden"]').value);
    wrapper.querySelector('[data-local-upload]').value = '';
    wrapper.querySelector('[data-upload-filename]').textContent = 'PNG or JPEG';
    remove.hidden = true;
    wrapper.querySelector('[data-sample]').focus();
  }
  if (event.target.closest('[data-sqg-inc], [data-sqg-dec]')) refreshEstimate();
});
document.addEventListener('change', (event) => {
  if (event.target === methodSelect) refreshEstimate();
  if (event.target.name === 'color') {
    const photo = document.getElementById('preview-garment');
    const color = event.target.value;
    const thumbnail = thumbnails.find((button) => button.dataset.photoColor === color);
    photo.src = thumbnail.querySelector('img').src;
    photo.alt = displayColor(color) + ' garment photo';
    document.getElementById('preview-selected-color').textContent = displayColor(color);
    const colorCaption = document.getElementById('preview-photo-color');
    if (colorCaption) colorCaption.textContent = displayColor(color);
    thumbnails.forEach((button) => {
      const selected = button.dataset.photoColor === color;
      button.setAttribute('aria-pressed', String(selected));
      if (selected) revealThumbnail(button);
    });
    setTimeout(refreshEstimate, 0);
  }
  const side = event.target.dataset.localUpload;
  const file = event.target.files?.[0];
  if (side && file && ['image/png', 'image/jpeg'].includes(file.type)) {
    setUpload(side, URL.createObjectURL(file), file.name, file.name);
  } else if (side && file) {
    event.target.value = '';
    event.target.closest('.fixture-upload').querySelector('[data-upload-filename]').textContent = 'Choose a PNG or JPEG to preview.';
  }
});
document.addEventListener('input', (event) => {
  if (event.target.matches('[data-sqg-qty]')) refreshEstimate();
});
document.addEventListener('upload:added', refreshEstimate);
document.addEventListener('upload:removed', refreshEstimate);
document.addEventListener('ajaxProduct:added', () => {
  const cart = document.querySelector('.preview-cart');
  const items = posts.at(-1);
  cart.hidden = false;
  cart.replaceChildren();
  const caption = document.createElement('p');
  caption.textContent = 'Preview cart · ' + items.reduce((sum, item) => sum + item.quantity, 0) + ' item(s)';
  cart.append(caption);
  const quotes = items.map(({ properties, quantity }) => estimate(properties, quantity));
  const cartQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = quotes.every(Boolean) ? quotes.reduce((sum, quote) => sum + quote.total, 0) : null;
  const cartDiscount = window.cypressBulkQuote?.(cartSubtotal, cartQuantity);
  if (estimateBox) {
    const total = document.createElement('p');
    total.dataset.demoCartTotal = '';
    total.textContent = quotes.every(Boolean)
      ? items[0].properties['Print method'] + (window.cypressBulkQuote ? ' demo total · ' : ' demo subtotal · ') + money(cartDiscount?.total ?? cartSubtotal) + (cartDiscount?.percent ? ' · ' + cartDiscount.percent + '% bulk discount (' + money(cartDiscount.savings) + ' saved)' : '')
      : 'Price to confirm';
    cart.append(total);
    const displayedMethod = items[0].properties?.['Print method'];
    const method = [...methodSelect.options].find((option) => option.text === displayedMethod);
    if (demoEditor.config?.methods?.[method?.value]?.output === 'proof') {
      const review = document.createElement('p');
      review.textContent = 'Production format to confirm. Original artwork and proofs are available for review.';
      cart.append(review);
    }
  }
  const addDownload = (url, name, label) => {
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.textContent = 'Download ' + label;
    cart.append(link);
  };
  const variants = JSON.parse(document.querySelector('[data-sqg-variants]').textContent);
  for (const item of items) {
    const variant = variants.find(({ id }) => id === item.id);
    const title = document.createElement('strong');
    title.textContent = displayColor(variant.o[0]) + ' · ' + variant.o[1] + ' × ' + item.quantity;
    const method = item.properties?.['Print method'];
    if (method) title.textContent += ' · ' + method;
    cart.append(title);
    if (estimateBox) {
      for (const label of Object.values(placementLabels)) {
        const url = item.properties?.[label + ' upload'];
        if (originalNames.has(url)) addDownload(url, originalNames.get(url), label + ' original artwork');
      }
    }
    for (const [role, label] of Object.entries(generatedLabels)) {
      const url = item.properties?.[label];
      const file = uploads[role]?.find((file) => url?.endsWith('/' + file.name));
      if (!file) continue;
      addDownload(URL.createObjectURL(file), file.name, label.slice(1));
    }
  }
  refreshEstimate();
});
document.addEventListener('DOMContentLoaded', () => {
  refreshEstimate();
  if (demoEditor.inline) ensureSample(demoEditor.activeSide || 'front');
  else if (new URLSearchParams(location.search).get('sleeves') !== 'long' && demoEditor.supportsPlacement('front')) {
    addSample('front');
  }
}, { once: true });
`;
function shirt(file, color = file.includes('ivory') ? '#e6dec5' : '#474b51') {
  const neck = file.includes('back') ? 'M176 66 Q220 90 264 66' : 'M176 66 Q220 143 264 66';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="440" viewBox="0 0 440 440">
  <rect width="440" height="440" fill="#f4f5f6"/>
  <path d="M165 61 L115 78 L52 147 L102 192 L135 165 L132 386 L308 386 L305 165 L338 192 L388 147 L325 78 L275 61 Q220 85 165 61Z" fill="${color}" stroke="#292c30" stroke-width="2"/>
  <path d="${neck}" fill="none" stroke="#292c30" stroke-width="5" opacity=".6"/>
  <path d="M139 374 H301 M71 146 L107 178 M369 146 L333 178" fill="none" stroke="#292c30" stroke-width="2" opacity=".5"/>
  </svg>`;
}
function sleeve(style, side, fill, crop) {
  const long = style === 'long';
  const fullFrame = long ? longSleeveFrame : shortSleeveFrame;
  const [, , width, height] = fullFrame;
  const [left, top, viewWidth, viewHeight] = crop ?? fullFrame;
  const mirrored = side.startsWith('right-');
  const viewLeft = mirrored ? width - left - viewWidth : left;
  const body = long
    ? 'M99 109 Q129 50 202 53 L254 84 Q307 105 315 178 L334 554 Q260 575 203 552 L105 562Z'
    : 'M68 107 Q106 54 192 52 L250 81 Q300 100 312 169 L327 416 Q213 434 106 411Z';
  const arm = long
    ? 'M123 91 Q166 68 205 100 Q242 127 243 185 L256 565 Q177 576 99 568 L105 179 Q99 127 123 91Z'
    : 'M104 96 Q154 62 211 95 Q251 119 256 179 L268 350 Q221 376 83 369 L77 192 Q73 130 104 96Z';
  const mirror = mirrored ? `translate(${width} 0) scale(-1 1)` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${viewWidth}" height="${viewHeight}" viewBox="${viewLeft} ${top} ${viewWidth} ${viewHeight}">
  ${long ? `<defs>
    <pattern id="cuff-ribbing" width="5" height="5" patternUnits="userSpaceOnUse">
      <path d="M1 0V5" stroke="#202631" stroke-opacity=".20"/>
      <path d="M3 0V5" stroke="#fff" stroke-opacity=".12"/>
    </pattern>
  </defs>` : ''}
  <rect width="${width}" height="${height}" fill="#fff"/>
  <g transform="${mirror}" stroke="#202631" stroke-opacity=".38" stroke-width="2">
    <path d="${body}" fill="${fill}"/>
    <path d="${body}" fill="#161e30" opacity=".09" stroke="none"/>
    <path d="${arm}" fill="${fill}"/>
    ${long ? `<path d="${cuffPath}" fill="${fill}"/>
    <path d="${cuffPath}" fill="url(#cuff-ribbing)" stroke="none"/>
    <path d="M104 636 Q176 648 244 634" fill="none"/>` :
      '<path d="M84 351 Q188 357 265 335" fill="none"/>'}
  </g>
  </svg>`;
}
const sleeveRoutes = new Map([
  ['short', c1717Colors],
  ['long', c6014Colors]
].flatMap(([style, colors]) => Object.keys(sleeveFields).flatMap((side) =>
  colors.map(({ name, hex }) => [sleeveImage(style, side, name), ['image/svg+xml', sleeve(style, side, hex)]])))
  .concat(Object.keys(cuffFields).flatMap((side) => c6014Colors.map(({ name, hex }) =>
    [cuffImage(side, name), ['image/svg+xml', sleeve('long', side, hex, cuffFrame)]]))));
const shortBackRoutes = new Map(c1717Colors.map(({ name, hex }) =>
  [`/short-back/${encodeURIComponent(name)}.svg`, ['image/svg+xml', shirt('back', hex)]]));
const routes = {
  '/': ['text/html', fixture(preview ? 'short' : null)],
  '/?sleeves=short': ['text/html', fixture('short')],
  '/?sleeves=long': ['text/html', fixture('long')],
  '/fixture.js': ['text/javascript', simulated],
  '/fixture-preview.js': ['text/javascript', simulated + previewControls],
  '/editor.js': ['text/javascript', await read('assets/cypress-artwork-editor.js')],
  '/editor.css': ['text/css', await read('assets/cypress-artwork-editor.css')],
  '/theme.css': ['text/css', await read('assets/theme.css')]
};
if (!preview) {
  routes['/?sleeves=short&visual=1'] = ['text/html', fixture('short', true)];
  routes['/?sleeves=long&visual=1'] = ['text/html', fixture('long', true)];
  const limitedSettings = {
    ...demoSettings,
    garments: { ...demoSettings.garments, '6014': {
      methods: {
        dtf: {},
        embroidery: {
          placements: ['front', 'pocket'],
          rates: { garmentCents: 1800, placements: { front: 700, pocket: 300 } }
        }
      }
    } }
  };
  routes['/?sleeves=long&visual=1&compatibility=1'] = ['text/html', fixture('long', true, limitedSettings)];
}
routes['/preview/whisper.ttf'] = ['font/ttf', await readFile(path.join(theme, 'assets/Whisper-Regular.ttf'))];
for (const [file, type] of Object.entries({
  'preview.css': 'text/css', 'logo.png': 'image/png',
  'demo-settings.js': 'text/javascript', 'merchant-builder.js': 'text/javascript', 'merchant-builder.css': 'text/css',
  'CourierPrime-Regular.ttf':'font/ttf', 'CrimsonText-Regular.ttf':'font/ttf',
  'montserrat-600.woff2': 'font/woff2', 'poppins-400.woff2': 'font/woff2', 'poppins-600.woff2': 'font/woff2'
})) {
  routes[`/preview/${file}`] = [type, await readFile(path.join(previewDir, file))];
}
const photoRoutes = new Map(await Promise.all([
  ...photos.map(async ({ File }) => [`/photos/${File}`, ['image/jpeg', await readFile(path.join(photoDirectory, File))]]),
  ...c6014.colors.filter(({ photo }) => photo).map(async ({ photo }) =>
    [`/photos/6014/${photo}`, ['image/jpeg', await readFile(path.join(c6014PhotoDirectory, photo))]]),
  ...c6014TorsoPhotos.map(async ({ photo }) => [
    `/photos/6014/torso/${photo}`, ['image/jpeg', await readFile(path.join(c6014PhotoDirectory, 'torso', photo))]
  ])
]));
let studioHandler;
const publicOrigin = process.env.CYPRESS_STUDIO_PUBLIC_ORIGIN;
if (preview && !process.argv.includes('--legacy')) {
  const catalogs = {};
  for (const style of ['short', 'long']) {
    const long = style === 'long';
    const short = { ...config, colors: previewColors, sizes: { ...config.sizes,
      '3XL': { chestIn: 27.75, lengthIn: 32.5, sleevePreviewScale: 1.12 } } };
    const model = visualConfig(sleeveConfig(style, long ? c6014Config : short), style, pricing);
    const variants = long ? c6014.variants : shortVariants(short.colors, true);
    catalogs[model.model] = { ...model, palette: long ? c6014Colors : c1717Colors,
      variants: variants.map(v => ({ ...v, stock: v.a ? 100 : 0 })) };
  }
  reviseCatalogs(catalogs);
  // Source-photo x coordinates at the two torso edges just below the sleeve joins.
  for(const {Color,underarmX} of photos)catalogs.C1717.colors[Color].front.underarmX=underarmX;
  catalogs.C1717.flatFrontChestIn={Small:18.25,Medium:20.25,Large:22,'X large':24,'2XL':26,'3XL':27.75};
  const photoDir=path.join(work,'revision-02/photos');
  const versionedPhotos=new Map();
  for(const file of await readdir(photoDir,{recursive:true})){
    if(!/\.(jpg|png)$/.test(file))continue;
    const url='/revision-photos/'+file.split(path.sep).join('/');
    const bytes=await readFile(path.join(photoDir,file));
    const digest=createHash('sha256').update(bytes).digest('hex');
    const versioned=url.slice(0,-4)+'.'+digest+url.slice(-4);
    routes[url]=routes[versioned]=[file.endsWith('.png')?'image/png':'image/jpeg',bytes];
    versionedPhotos.set(url,versioned);
  }
  for(const catalog of Object.values(catalogs)){
    for(const guide of Object.values(catalog.placementGuides))guide.image=versionedPhotos.get(guide.image);
    for(const color of catalog.palette)color.src=versionedPhotos.get(color.src)??color.src;
    for(const views of Object.values(catalog.colors)){
      for(const view of Object.values(views)){
        for(const photo of [view,view.modelView].filter(Boolean))
          photo.image=versionedPhotos.get(photo.image)??photo.image;
      }
    }
  }
  studioHandler = await studioApi(catalogs, process.env.CYPRESS_STUDIO_SETTINGS_DIR || path.join(work, '.revision-02-settings'), publicOrigin);
  const studioDir = path.join(previewDir, 'studio');
  const shell = ['text/html', await readFile(path.join(studioDir, 'index.html'))];
  for (const route of ['/', '/?sleeves=short', '/?sleeves=long', '/operator', '/operator?sleeves=long']) routes[route] = shell;
  for(const id of Object.keys(catalogs)){
    routes['/?product='+id]=shell;
    routes['/operator?product='+id]=shell;
  }
  routes['/preview/studio.css']=['text/css',await readFile(path.join(studioDir,'studio.css'))];
  for (const name of ['urls.mjs','app.mjs','media.mjs','rules.mjs','operator.mjs','studio.css']) {
    routes['/studio/'+name] = [name.endsWith('.css') ? 'text/css' : 'text/javascript', await readFile(path.join(studioDir,name))];
  }
}
const server = http.createServer((req, res) => {
  const pathname = req.url.split('?')[0];
  if ((pathname === '/operator' || pathname.startsWith('/operator/') || pathname === '/studio/operator.mjs')
      && publicOrigin === undefined && !isLocalOperator(req)) return res.writeHead(404).end();
  if (studioHandler && req.url.startsWith('/studio-api/')) return studioHandler(req,res);
  const route = routes[req.url] || photoRoutes.get(req.url) || sleeveRoutes.get(req.url) || shortBackRoutes.get(req.url) ||
    (req.url.endsWith('.svg') ? ['image/svg+xml', shirt(req.url)] : null);
  if (!route) return res.writeHead(404).end();
  const headers={ 'Content-Type':route[0] };
  if(pathname.startsWith('/revision-photos/') && /\.[0-9a-f]{64}\.(jpg|png)$/.test(pathname))headers['Cache-Control']='public, max-age=31536000, immutable';
  res.writeHead(200, headers).end(route[1]);
});
const host = preview ? process.env.CYPRESS_PREVIEW_HOST || '127.0.0.1' : '127.0.0.1';
const port = preview ? Number(process.env.CYPRESS_PREVIEW_PORT || 43171) : 0;
await new Promise((resolve) => server.listen(port, host, resolve));
const local = `http://127.0.0.1:${server.address().port}`;
if (preview) {
  console.log(local);
  await new Promise(() => {});
}
const profileDir = await mkdtemp(path.join(work, 'test-chrome-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless', '--no-first-run', '--disable-extensions', '--disable-gpu',
  '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, 'about:blank'
], { windowsHide: true, stdio: 'ignore' });

async function until(read, description, attempts = 150) {
  for (let i = 0; i < attempts; i++) {
    const value = await read();
    if (value) return value;
    await delay(40);
  }
  throw new Error('Timed out: ' + description);
}
let ws;
try {
  const port = await until(async () => {
    try { return (await readFile(path.join(profileDir, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0]; }
    catch { return ''; }
  }, 'Chrome port');
  const [target] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const exceptions = [];
  ws.addEventListener('message', (message) => {
    const data = JSON.parse(message.data);
    if (data.method === 'Runtime.exceptionThrown') exceptions.push(data.params.exceptionDetails);
    pending.get(data.id)?.(data);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const request = ++id;
    pending.set(request, (data) => {
      pending.delete(request);
      if (data.error) reject(Error(data.error.message));
      else resolve(data.result);
    });
    ws.send(JSON.stringify({ id: request, method, params }));
  });
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    return response.result.value;
  };
  const wait = (expression, attempts) => until(() => evaluate(expression), expression, attempts).catch(async error => {
    const status = await evaluate(`(() => {
      const editor = document.querySelector('cypress-artwork-editor');
      return { side: editor?.session?.side, saving: editor?.saving,
        message: editor?.querySelector('[data-artwork-message]')?.textContent,
        applyDisabled: editor?.querySelector('[data-artwork-apply]')?.disabled };
    })()`);
    throw new Error(error.message + '. Editor status: ' + JSON.stringify(status));
  });
  // Multi-size proof and print PNG encoding can exceed the ordinary UI wait.
  const waitForExport = () => wait('!document.querySelector("dialog").open && !document.querySelector("cypress-artwork-editor").session', 750);
  const screenshot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(work, name), Buffer.from(data, 'base64'));
  };
  const open = async (side) => {
    await evaluate(`openSide('${side}')`);
    await until(() => evaluate('document.querySelector("dialog").open'),
      `opening the ${side} editor`).catch(async (error) => {
      const status = await evaluate(`document.querySelector('[data-artwork-side=${side}] [data-artwork-status]').textContent`);
      throw new Error(`${error.message}. ${status}`);
    });
  };
  const apply = () => evaluate('click("[data-artwork-apply]")');
  const submit = async () => {
    const count = await evaluate('posts.length');
    await evaluate('document.querySelector("#product-form").requestSubmit()');
    await wait(`posts.length === ${count + 1}`);
    return evaluate('posts.at(-1)');
  };
  const close = async () => {
    await evaluate('click("[data-artwork-close]")');
    await wait('!document.querySelector("dialog").open && !document.querySelector("cypress-artwork-editor").session');
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: local });
  await wait('document.body?.dataset.fixtureReady === "true"');
  await evaluate('announce("front", "added", "thumbnail")');
  assert.equal(await evaluate('shown("[data-artwork-side=front]")'), false);
  await evaluate('announce("front"); announce("back")');
  await wait('shown("[data-artwork-side=front]") && shown("[data-artwork-side=back]")');
  await evaluate('set("[data-size=Medium] input", 2); set("[data-size=Large] input", 1)');
  const skipped = await submit();
  assert.equal(skipped.length, 2);
  assert.deepEqual(Object.keys(skipped[0].properties).sort(), ['Back upload', 'Front upload', 'Notes']);
  console.log('PASS original-only mixed-size cart and thumbnail filtering');

  await evaluate('set("[data-size=Medium] input", 2); set("[data-size=Large] input", 1)');
  await open('front');
  const draft = 'document.querySelector("cypress-artwork-editor").session';
  const chooseSize = (size) => evaluate(`(() => {
    const select = document.querySelector("[data-artwork-size]");
    select.value = "${size}";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  const widthBefore = await evaluate(`${draft}.layout.art.width`);
  const aspect = 'document.querySelector("canvas").width / document.querySelector("canvas").height';
  const assertPhotoRatio = async () => {
    const { original, shown } = await evaluate(`(() => {
      const { canvas, session } = document.querySelector('cypress-artwork-editor');
      const { width, height } = canvas;
      const bounds = canvas.getBoundingClientRect();
      const context = canvas.getContext('2d');
      const opaqueLength = ({ data }) => {
        const alpha = data.filter((_, index) => index % 4 === 3);
        return alpha.findLastIndex((value) => value >= 128) - alpha.findIndex((value) => value >= 128) + 1;
      };
      const photoWidth = opaqueLength(context.getImageData(0, height >> 1, width, 1)) * bounds.width / width;
      const photoHeight = opaqueLength(context.getImageData(width >> 1, 0, 1, height)) * bounds.height / height;
      const { mockup } = session.preview.profile;
      return { original: mockup.naturalWidth / mockup.naturalHeight, shown: photoWidth / photoHeight };
    })()`);
    assert.ok(Math.abs(shown - original) < .004, `Photo aspect ratio changed from ${original} to ${shown}`);
  };
  const assertTextRemovalKeepsArtwork = async () => {
    const readPreview = () => evaluate(`(() => {
      const dialog = document.querySelector('dialog');
      const canvas = dialog.querySelector('canvas');
      const { x, y, width, height } = canvas.getBoundingClientRect();
      return {
        canvas: [x, y, width, height],
        artwork: [...dialog.querySelectorAll('[data-artwork-control^=art]')].map((input) => input.value)
      };
    })()`);
    await evaluate('set("[data-artwork-control=artWidth]", 6); set("[data-artwork-control=artX]", .5); set("[data-artwork-control=artY]", 1)');
    const before = await readPreview();
    const canvasImage = 'document.querySelector("dialog canvas").toDataURL()';
    const beforeImage = await evaluate(canvasImage);
    await evaluate('click("[data-artwork-add-text]"); set("[data-artwork-control=text]", "A test caption")');
    const withText = await readPreview();
    assert.notEqual(await evaluate(canvasImage), beforeImage);
    await evaluate('click("[data-artwork-remove-text]")');
    assert.deepEqual(await readPreview(), before);
    assert.equal(await evaluate(canvasImage) === beforeImage, true, 'Removing text should restore the edited artwork preview');
    assert.deepEqual(withText, before, 'Adding text should leave the shirt and artwork in place');
    assert.equal(await evaluate('document.querySelector("[data-artwork-text-controls]").hidden'), true);
  };
  await assertPhotoRatio();
  await assertTextRemovalKeepsArtwork();
  await evaluate(`set("[data-artwork-control=artWidth]", ${widthBefore}); click("[data-artwork-center]")`);
  const mediumAspect = await evaluate(aspect);
  await chooseSize('Large');
  assert.notEqual(await evaluate(aspect), mediumAspect);
  await assertPhotoRatio();
  assert.equal(await evaluate(`${draft}.layout.art.width`), widthBefore);
  await evaluate('set("[data-artwork-control=artWidth]", 10.5)');
  assert.equal(await evaluate(`${draft}.layout.art.width`), 10.5);
  await chooseSize('Medium');
  assert.equal(await evaluate(`${draft}.layout.art.width`), 10.5);
  assert.equal(await evaluate('document.querySelector("[data-artwork-apply]").disabled'), true);
  await evaluate('set("[data-artwork-control=artWidth]", 7.5)');
  await evaluate('set("[data-artwork-control=artX]", 2); set("[data-artwork-control=artY]", 7)');
  await evaluate('set("[data-artwork-control=artWidth]", 10)');
  const resized = await evaluate(`${draft}.layout.art`);
  assert.equal(resized.width, 10);
  assert.equal(resized.x, 0);
  assert.ok(Math.abs(resized.y - 16 / 3) < 1e-6);
  assert.equal(await evaluate('document.querySelector("[data-artwork-apply]").disabled'), false);
  await evaluate('set("[data-artwork-control=artWidth]", 7.5)');
  assert.deepEqual(await evaluate(`${draft}.layout.art`), { ...resized, width: 7.5 });
  await evaluate('click("[data-artwork-center]")');
  await evaluate('click("[data-artwork-add-text]"); set("[data-artwork-control=text]", "CYPRESS DTF"); set("[data-artwork-control=font]", "Montserrat"); set("[data-artwork-control=color]", "#ffffff"); set("[data-artwork-control=textX]", 2)');
  await screenshot('cypress-editor-desktop.png');
  const beforeKey = await evaluate('Number(document.querySelector("[data-artwork-control=artX]").value)');
  await evaluate('document.querySelector("[data-artwork-control=artX]").focus()');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  assert.ok(await evaluate('Number(document.querySelector("[data-artwork-control=artX]").value)') > beforeKey);
  await evaluate('fail = "front-print"');
  await apply();
  await wait('document.querySelector("[data-artwork-message]").textContent.includes("retry")');
  assert.equal(await evaluate('uploads["front-proof"].length'), 1);
  assert.equal(await evaluate('document.querySelector("cypress-artwork-editor").state.front.applied'), null);
  await apply();
  await waitForExport();
  assert.equal(await evaluate('uploads["front-proof"].length'), 2);
  const png = Buffer.from(await evaluate('getPng("front-print", 0)'));
  assert.equal(png.readUInt32BE(16), 3000);
  assert.equal(png.readUInt32BE(20), 3600);
  const largePng = Buffer.from(await evaluate('getPng("front-print", 1)'));
  assert.equal(largePng.readUInt32BE(16), 3300);
  assert.equal(largePng.readUInt32BE(20), 3900);
  let chunks = 0;
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (png.toString('ascii', offset + 4, offset + 8) === 'pHYs') {
      chunks++;
      assert.equal(png.readUInt32BE(offset + 8), 11811);
      assert.equal(png.readUInt32BE(offset + 12), 11811);
      assert.equal(png[offset + 16], 1);
      assert.equal(png.readUInt32BE(end - 4), crc32(png.subarray(offset + 4, end - 4)));
    }
    offset = end;
  }
  assert.equal(chunks, 1);
  assert.deepEqual(await evaluate('pixel("front-print", 0, 0)'), [0, 0, 0, 0]);
  assert.deepEqual(await evaluate('pixel("front-print", 1500, 1800)'), [229, 89, 40, 255]);
  assert.deepEqual(await evaluate('pixel("front-proof", 500, 2)'), [244, 245, 246, 255]);
  assert.equal(await evaluate('document.querySelector("cypress-artwork-editor").state.front.applied.byVariant.get(100)["_Front text"]'), 'CYPRESS DTF');
  console.log('PASS photo aspect ratio, artwork resize and overflow guard, retry, and per-size PNG dimensions and DPI');

  await open('front');
  await evaluate('set("[data-artwork-control=text]", "UNSAVED")');
  await close();
  assert.equal(await evaluate('document.querySelector("cypress-artwork-editor").state.front.applied.byVariant.get(100)["_Front text"]'), 'CYPRESS DTF');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await open('back');
  await assertPhotoRatio();
  await assertTextRemovalKeepsArtwork();
  console.log('PASS adding and removing text keeps the edited artwork and preview frame in place on desktop and mobile');
  const touch = await evaluate(`(() => {
    const r = document.querySelector("canvas").getBoundingClientRect();
    const { preview: { profile }, layout: { art }, ratio } = ${draft};
    const { width, height, area: [x, y, w, h] } = profile.proof;
    return { x: Math.round(r.x + r.width / width * (x + w * (art.x + art.width / 2) / profile.widthIn)),
      y: Math.round(r.y + r.height / height * (y + h * (art.y + art.width / ratio / 2) / profile.heightIn)),
      fits: document.querySelector("dialog").getBoundingClientRect().width < innerWidth };
  })()`);
  assert.ok(touch.fits);
  const beforeTouch = await evaluate('document.querySelector("cypress-artwork-editor").session.layout.art.x');
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touch.x, y: touch.y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touch.x + 20, y: touch.y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.ok(await evaluate('document.querySelector("cypress-artwork-editor").session.layout.art.x') > beforeTouch);
  await screenshot('cypress-editor-mobile.png');
  await apply();
  await waitForExport();
  await evaluate('set("[data-size=Medium] input", 2); set("[data-size=Large] input", 1)');
  const edited = await submit();
  assert.deepEqual(edited.map(({ id, quantity }) => [id, quantity]), [[100, 2], [101, 1]]);
  assert.notEqual(edited[0].properties['_Front garment proof'], edited[1].properties['_Front garment proof']);
  assert.notEqual(edited[0].properties['_Front production PNG'], edited[1].properties['_Front production PNG']);
  assert.notEqual(edited[0].properties['_Back garment proof'], edited[1].properties['_Back garment proof']);
  assert.equal(edited[0].properties['_Back production PNG'], edited[1].properties['_Back production PNG']);
  assert.equal(edited[0].properties['_Front artwork placement'], edited[1].properties['_Front artwork placement']);
  for (const key of ['_Front garment proof', '_Front production PNG', '_Back garment proof', '_Back production PNG', '_Cypress design revision']) {
    assert.ok(edited[0].properties[key], key);
  }
  assert.equal(edited[0].properties.Notes, 'Keep this note');
  console.log('PASS cancel, mobile touch drag, and both-side mixed-size cart properties');

  await evaluate('set("[data-size=Medium] input", 1); click("input[value=Ivory]"); document.querySelector("#product-form").requestSubmit()');
  assert.equal(await evaluate('posts.length'), 2);
  assert.match(await evaluate('document.querySelector("[data-sqg-error]").textContent'), /Review your design/);
  await evaluate('click("[data-artwork-side=front] [data-artwork-original]"); click("[data-artwork-side=back] [data-artwork-original]")');
  const original = await submit();
  assert.equal(original[0].id, 200);
  assert.deepEqual(Object.keys(original[0].properties).sort(), ['Back upload', 'Front upload', 'Notes']);
  await open('back');
  await apply();
  await waitForExport();
  await evaluate(`set('[data-size="3XL"] input', 1); document.querySelector("#product-form").requestSubmit()`);
  assert.equal(await evaluate('posts.length'), 3);
  assert.match(await evaluate('document.querySelector("[data-sqg-error]").textContent'), /selected sizes/);
  await evaluate(`set('[data-size="3XL"] input', ""); set("[data-size=Medium] input", 1)`);
  const backOnly = await submit();
  assert.ok(backOnly[0].properties['_Back production PNG']);
  assert.equal(backOnly[0].properties['_Front production PNG'], undefined);
  await evaluate('announce("back", "removed"); set("[data-size=Medium] input", 1)');
  const removed = await submit();
  assert.equal(removed[0].properties['_Back production PNG'], undefined);
  assert.equal(removed[0].properties['Back upload'], undefined);
  await open('front');
  await apply();
  await waitForExport();
  await evaluate('set("[data-size=Medium] input", 1)');
  const frontOnly = await submit();
  assert.ok(frontOnly[0].properties['_Front production PNG']);
  assert.equal(frontOnly[0].properties['_Back production PNG'], undefined);
  const submitted = await evaluate('posts.length');
  await evaluate('set("[data-size=Medium] input", 1); set("[data-size=Large] input", 1); document.querySelector("#product-form").requestSubmit()');
  assert.equal(await evaluate('posts.length'), submitted);
  assert.match(await evaluate('document.querySelector("[data-sqg-error]").textContent'), /all selected sizes/);
  await open('front');
  await apply();
  await waitForExport();
  const expanded = await submit();
  assert.deepEqual(expanded.map(({ id }) => id), [200, 201]);
  assert.notEqual(expanded[0].properties['_Front production PNG'], expanded[1].properties['_Front production PNG']);
  await evaluate('createImage("image/jpeg").then((url) => announce("front", "added", undefined, url))');
  await wait('shown("[data-artwork-side=front]") && !document.querySelector("cypress-artwork-editor").state.front.applied');
  await evaluate('set("[data-size=Medium] input", 1)');
  const replaced = await submit();
  assert.equal(replaced[0].properties['_Front production PNG'], undefined);
  assert.notEqual(replaced[0].properties['Front upload'], frontOnly[0].properties['Front upload']);
  await evaluate('announce("front", "added", undefined, URL.createObjectURL(new Blob(["%PDF-fixture"], { type: "application/pdf" })))');
  assert.equal(await evaluate('shown("[data-artwork-side=front]")'), false);
  await evaluate('set("[data-size=Medium] input", 1)');
  assert.ok((await submit())[0].properties['Front upload']);
  console.log('PASS color invalidation, new-size review, unsupported size guard, side isolation and upload replacement');

  await evaluate('click("input[value=Midnighth]"); announce("front"); set("[data-size=Medium] input", 1); set("[data-size=Large] input", 1)');
  await wait('shown("[data-artwork-side=front]")');
  await open('front');
  for (const [size, chest, printWidth, printHeight] of [['Medium', 20.25, 10, 12], ['Large', 22, 11, 13]]) {
    await chooseSize(size);
    const { guideWidth, guideHeight, chestWidth } = await evaluate(`(() => {
      const { canvas } = document.querySelector('cypress-artwork-editor');
      const { width, height } = canvas;
      const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
      let left = width, right = 0, top = height, bottom = 0;
      let chestLeft = width, chestRight = 0;
      const chestRow = Math.round(height * .47);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const offset = (y * width + x) * 4;
          const [r, g, b, a] = data.subarray(offset, offset + 4);
          if (r === 10 && g === 33 && b === 75 && a === 255) {
            left = Math.min(left, x); right = Math.max(right, x);
            top = Math.min(top, y); bottom = Math.max(bottom, y);
          }
          if (y === chestRow && Math.min(r, g, b) < 242 && a === 255) {
            chestLeft = Math.min(chestLeft, x); chestRight = Math.max(chestRight, x);
          }
        }
      }
      return { guideWidth: right - left, guideHeight: bottom - top, chestWidth: chestRight - chestLeft };
    })()`);
    assert.ok(Math.abs(guideWidth / chestWidth - printWidth / chest) < .01, `${size}: guide width ${guideWidth}, chest width ${chestWidth}`);
    assert.ok(Math.abs(guideHeight / guideWidth - printHeight / printWidth) < .02, `${size}: guide aspect ${guideWidth} × ${guideHeight}`);
    console.log(`PASS Midnight ${size}: guide spans ${(100 * guideWidth / chestWidth).toFixed(1)}% of the visible chest`);
  }
  for (const [style, width, height] of [['short', 1200, 1200], ['long', 945, 4725]]) {
    const long = style === 'long';
    if (long) {
      await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
    await send('Page.navigate', { url: `${local}/?sleeves=${style}` });
    await wait('document.body?.dataset.fixtureReady === "true"');
    if (long) {
      assert.match(await evaluate('document.querySelector("h1").textContent'), /6014/);
      assert.deepEqual(await evaluate('[...document.querySelectorAll("#sizes [data-size]")].map((cell) => cell.dataset.size)'), c6014Sizes);
      assert.equal(await evaluate('document.querySelectorAll("[data-photo-color]").length'), c6014.colors.length);
      assert.equal(await evaluate('document.querySelector("#preview-photo-color").textContent'), 'Watermelon');
      await evaluate('click("input[value=Yam]")');
      await wait('document.querySelector("#preview-garment").complete && document.querySelector("#preview-garment").naturalWidth > 0');
      assert.match(await evaluate('document.querySelector("#preview-garment").src'), /\/6014\/yam\.jpg$/);
      assert.ok(await evaluate('document.querySelector(".preview-gallery-thumbs").scrollTop > 0'));
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      await evaluate('click(\'[data-photo-color="China Blue"]\')');
      await wait('document.querySelector("#preview-garment").complete && document.querySelector("#preview-garment").naturalWidth > 0');
      assert.match(await evaluate('document.querySelector("#preview-garment").src'), /\/photos\/6014\/torso\/china-blue-front\.jpg$/);
      await evaluate('click(\'[data-photo-color="Yam"]\')');
      assert.ok(await evaluate('document.querySelector(".preview-gallery-thumbs").scrollLeft > 0'));
      assert.equal(await evaluate('document.querySelector(\'[data-photo-color="Yam"]\').getAttribute("aria-pressed")'), 'true');
      await evaluate('announce("front"); createImage("image/jpeg").then((url) => announce("back", "added", undefined, url))');
      await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      console.log('PASS 6014 storefront variants, distributor photo fallback, and desktop and mobile gallery scrolling');
    }
    await evaluate('set("[data-size=Medium] input", 2); set("[data-size=Large] input", 1)');
    if (long) {
      for (const [side, caption] of [['front', 'FRONT'], ['back', 'BACK']]) {
        if (side === 'back') {
          await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
          await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        }
        await wait(`shown("[data-artwork-side=${side}]")`);
        await open(side);
        await assertPhotoRatio();
        assert.match(await evaluate(`${draft}.preview.profile.url.pathname`), new RegExp(`/torso/yam-${side}\\.jpg$`));
        await evaluate(`click("[data-artwork-add-text]"); set("[data-artwork-control=text]", "${caption}")`);
        const before = await evaluate(`${draft}.layout`);
        await chooseSize('Large');
        assert.deepEqual(await evaluate(`${draft}.layout`), before);
        assert.deepEqual(await evaluate(`${draft}.preview.profile.pixels`), [3000, 3600]);
        await apply();
        await waitForExport();
        const png = Buffer.from(await evaluate(`getPng("${side}-print")`));
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [3000, 3600]);
        assert.deepEqual(await evaluate(`pixel("${side}-print", 0, 0)`), [0, 0, 0, 0]);
      }
      await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      console.log('PASS 6014 front and back views, physical print size, and transparent PNGs on desktop and mobile');
    }
    await evaluate('announce("left-sleeve"); createImage("image/jpeg").then((url) => announce("right-sleeve", "added", undefined, url))');
    for (const [side, label, text] of [
      ['left-sleeve', 'Left sleeve', 'LEFT'],
      ['right-sleeve', 'Right sleeve', 'RIGHT']
    ]) {
      if (long && side === 'right-sleeve') {
        await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      }
      await wait(`shown("[data-artwork-side=${side}]")`);
      await open(side);
      await assertPhotoRatio();
      assert.match(await evaluate('document.querySelector("[data-artwork-title]").textContent'), new RegExp(label));
      if (long) {
        assert.match(await evaluate('document.querySelector("dialog").textContent'), /approximate placement/);
        assert.match(await evaluate(`${draft}.preview.profile.url.pathname`), new RegExp(`/${side}/Yam\\.svg$`));
      }
      const previewGeometry = () => evaluate(`(() => {
        const { session, canvas } = document.querySelector('cypress-artwork-editor');
        const { photo, area } = session.preview.profile.proof;
        return { photo, area, art: session.layout.art, frame: [canvas.clientWidth, canvas.clientHeight] };
      })()`);
      const medium = await previewGeometry();
      await chooseSize('Large');
      const large = await previewGeometry();
      assert.ok(large.photo[2] / medium.photo[2] > 1.08);
      assert.ok(large.photo[3] / medium.photo[3] > 1.08);
      assert.deepEqual(large.area, medium.area);
      assert.deepEqual(large.art, medium.art);
      assert.deepEqual(large.frame, medium.frame);
      await evaluate(`click("[data-artwork-add-text]"); set("[data-artwork-control=text]", "${text}")`);
      await apply();
      await waitForExport();
      const png = Buffer.from(await evaluate(`getPng("${side}-print")`));
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height]);
      assert.deepEqual(await evaluate(`pixel("${side}-print", 0, 0)`), [0, 0, 0, 0]);
    }
    const lines = await submit();
    const expected = long ? [45835270553683, 45835270586451] : [100, 101];
    assert.deepEqual(lines.map(({ id, quantity }) => [id, quantity]), [[expected[0], 2], [expected[1], 1]]);
    for (const { properties } of lines) {
      if (long) {
        assert.notEqual(properties['Front upload'], properties['Back upload']);
        assert.match(properties['_Front garment proof'], /\/front-proof-/);
        assert.match(properties['_Back garment proof'], /\/back-proof-/);
        assert.match(properties['_Front production PNG'], /\/front-print-/);
        assert.match(properties['_Back production PNG'], /\/back-print-/);
        assert.equal(properties['_Front text'], 'FRONT');
        assert.equal(properties['_Back text'], 'BACK');
      }
      assert.notEqual(properties['Left sleeve upload'], properties['Right sleeve upload']);
      assert.notEqual(properties['_Left sleeve production PNG'], properties['_Right sleeve production PNG']);
      assert.match(properties['_Left sleeve print area'], /wearer's left sleeve/);
      assert.match(properties['_Right sleeve print area'], /above the sleeve hem/);
      assert.equal(properties['_Left sleeve text'], 'LEFT');
      assert.equal(properties['_Right sleeve text'], 'RIGHT');
      assert.match(properties['_Left sleeve garment proof'], /\/left-sleeve-proof-/);
      assert.match(properties['_Right sleeve garment proof'], /\/right-sleeve-proof-/);
    }
    assert.equal(lines[0].properties['_Left sleeve production PNG'], lines[1].properties['_Left sleeve production PNG']);
    assert.notEqual(lines[0].properties['_Left sleeve garment proof'], lines[1].properties['_Left sleeve garment proof']);
    await evaluate('announce("left-sleeve", "removed"); set("[data-size=Medium] input", 1); set("[data-size=Large] input", 1)');
    const [afterRemoval] = await submit();
    assert.equal(afterRemoval.properties['_Left sleeve production PNG'], undefined);
    assert.equal(afterRemoval.properties['Left sleeve upload'], undefined);
    assert.equal(afterRemoval.properties['_Right sleeve production PNG'], lines[0].properties['_Right sleeve production PNG']);
    console.log(`PASS ${style} sleeve uploads, independent files and transparent ${width} × ${height} print PNGs`);
  }
  const setDimension = (axis, value) => evaluate(`(() => {
    const input = document.querySelector('[data-artwork-dimension="${axis}"]');
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const dimensions = () => evaluate('[...document.querySelectorAll("[data-artwork-dimension]")].map((input) => Number(input.value))');
  const money = (cents) => new Intl.NumberFormat('en-US', { style: 'currency', currency: pricing.currency }).format(cents / 100);
  const unit = () => evaluate('document.querySelector("[data-demo-unit-price]").textContent');
  const methodOptions = () => evaluate('[...document.querySelector("[data-artwork-method]").options].map(({ value }) => value)');
  const chooseMethod = (id) => evaluate(`(() => {
    const select = document.querySelector('[data-artwork-method]');
    select.value = ${JSON.stringify(id)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const addSampleAndWait = async (side) => {
    await evaluate(`click('[data-sample="${side}"]')`);
    await wait(`shown('[data-artwork-side="${side}"] [data-artwork-open]')`);
  };
  const assertUploadButtons = async () => {
    const controls = await evaluate(`[...document.querySelectorAll(
      '[data-artwork-placement="front"] :is([data-sample], .preview-file, [data-remove-upload], [data-artwork-open])'
    )].map((button) => {
      const { borderTopStyle, borderTopWidth, borderTopColor } = getComputedStyle(button);
      const style = getComputedStyle(button);
      const typography = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textTransform']
        .map((property) => style[property]).join('|');
      const { height, left, right } = button.getBoundingClientRect();
      return { typography, borderTopStyle, borderTopWidth, borderTopColor, height, visible: left >= 0 && right <= innerWidth };
    })`);
    assert.equal(controls.length, 4);
    assert.equal(new Set(controls.map(({ typography }) => typography)).size, 1,
      'File labels and artwork buttons should render with the same typography');
    assert.equal(new Set(controls.map(({ borderTopColor }) => borderTopColor)).size, 1);
    assert.ok(controls.every(({ borderTopStyle, borderTopWidth, height, visible }) =>
      borderTopStyle === 'solid' && borderTopWidth === '1px' && height >= 44 && visible));
  };
  const desktop = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false };
  const mobile = { width: 390, height: 844, deviceScaleFactor: 1, mobile: true };
  const assertEditorButtons = async () => {
    const controls = await evaluate(`[...document.querySelectorAll('dialog .btn')].filter((button) => button.getClientRects().length)
      .map((button) => {
        const style = getComputedStyle(button);
        const properties = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textTransform'];
        return { font: properties.map((property) => style[property]).join('|'), height: button.getBoundingClientRect().height };
      })`);
    assert.ok(controls.length >= 5);
    assert.equal(new Set(controls.map(({ font }) => font)).size, 1, 'Editor actions should use the same typography');
    assert.ok(controls.every(({ height }) => height >= 44), 'Editor actions should have consistent tap targets');
  };
  await send('Emulation.setDeviceMetricsOverride', desktop);
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Page.navigate', { url: `${local}/?sleeves=short&visual=1` });
  await wait('document.body?.dataset.fixtureReady === "true" && shown("[data-artwork-side=front] [data-artwork-open]")');
  await assertUploadButtons();
  await evaluate('document.querySelector("[data-fixture-upload=front]").scrollIntoView({ block: "center" })');
  await screenshot('cypress-upload-actions-desktop.png');
  assert.deepEqual(await methodOptions(), ['dtf', 'puff', 'glitter', 'embroidery']);
  assert.equal(await evaluate('shown("[data-artwork-cuffs]")'), false);
  assert.equal(await unit(), money(pricing.frontWithGarmentCents) + ' per shirt');
  await evaluate('set("[data-size=Medium] input", 2); click("[data-size=Large] [data-sqg-inc]")');
  await open('front');
  await assertEditorButtons();
  assert.equal(await evaluate(`(() => {
    const { original } = ${draft};
    const sample = new OffscreenCanvas(original.naturalWidth, original.naturalHeight);
    const context = sample.getContext('2d');
    context.drawImage(original, 0, 0);
    const topEdge = context.getImageData(0, 0, sample.width, 45).data;
    return topEdge.some((byte, index) => index % 4 === 3 && byte > 0);
  })()`), false, 'The C1717 sample should have no outline above the lettering');
  assert.equal(await evaluate(`${draft}.preview.size`), 'Medium');
  assert.doesNotMatch(await evaluate('document.querySelector("[data-artwork-print-area]").textContent'), /print area/);
  assert.match(await evaluate('document.querySelector("[data-artwork-preset=left-chest]").textContent'), /4 × 4/);
  await evaluate('click("[data-artwork-preset=left-chest]")');
  assert.equal((await dimensions())[0], 4);
  const chestSpot = await evaluate(`(${draft}.layout.art.x + 2) / ${draft}.preview.profile.widthIn`);
  assert.ok(Math.abs(chestSpot - .64) < .01);
  const mediumPhoto = await evaluate(`${draft}.preview.profile.proof.photo[2]`);
  const beforeSwitch = await dimensions();
  await chooseSize('Large');
  assert.ok(await evaluate(`${draft}.preview.profile.proof.photo[2]`) > mediumPhoto);
  assert.deepEqual(await dimensions(), beforeSwitch);
  await evaluate('click("[data-artwork-add-text]"); set("[data-artwork-control=text]", "Cypress"); set("[data-artwork-control=font]", "Whisper")');
  assert.ok((await dimensions())[1] > beforeSwitch[1], 'Text contributes to the physical size');
  assert.equal(await evaluate('document.fonts.check(\'400 16px "Whisper"\')'), true);
  assert.equal(await evaluate(`${draft}.layout.text.font`), 'Whisper');
  await setDimension('height', 3);
  assert.equal((await dimensions())[1], 3);
  await screenshot('cypress-visual-editor-desktop.png');
  const editedArtwork = await evaluate(`${draft}.layout.art`);
  await evaluate('click("[data-artwork-remove-text]")');
  assert.deepEqual(await evaluate(`${draft}.layout.art`), editedArtwork);
  assert.equal(await evaluate('document.querySelector("[data-artwork-text-controls]").hidden'), true);
  await close();
  console.log('PASS C1717 left-chest preset, selected-size scale, combined sizing, and font controls');

  await evaluate(`(async () => {
    const url = await createImage('image/png', 120, 90, 12);
    const blob = await (await fetch(url)).blob();
    const input = document.querySelector('[data-local-upload=front]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'customer-logo.png', { type: blob.type }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    URL.revokeObjectURL(url);
  })()`);
  await wait('shown("[data-artwork-side=front] [data-artwork-open]")');
  await open('front');
  await setDimension('width', 8);
  assert.deepEqual(await dimensions(), [8, 6]);
  await evaluate('fail = "front-print"');
  await apply();
  await wait('document.querySelector("[data-artwork-message]").textContent.includes("retry")');
  assert.equal(await evaluate('document.querySelector("cypress-artwork-editor").state.front.applied'), null);
  await apply();
  await waitForExport();
  assert.equal(await evaluate('uploads["front-proof"].length'), 2);
  assert.equal(await evaluate('uploads["front-print"].length'), 1);
  const sizePng = Buffer.from(await evaluate('getPng("front-print")'));
  assert.deepEqual([sizePng.readUInt32BE(16), sizePng.readUInt32BE(20)], [2400, 1800]);
  const densityOffset = sizePng.indexOf('pHYs');
  assert.ok(densityOffset > 0);
  assert.deepEqual([sizePng.readUInt32BE(densityOffset + 4), sizePng.readUInt32BE(densityOffset + 8)], [11811, 11811]);
  assert.equal(sizePng[densityOffset + 12], 1);
  assert.equal(sizePng.readUInt32BE(densityOffset + 13), crc32(sizePng.subarray(densityOffset, densityOffset + 13)));
  assert.deepEqual(await evaluate('pixel("front-print", 0, 0)'), [0, 0, 0, 0]);
  assert.deepEqual(await evaluate('pixel("front-print", 1200, 900)'), [229, 89, 40, 255]);
  for (const side of ['back', 'left-sleeve', 'right-sleeve']) await addSampleAndWait(side);
  const fullRate = pricing.frontWithGarmentCents + pricing.backCents + 2 * pricing.sleeveCents;
  assert.equal(await unit(), money(fullRate) + ' per shirt');
  assert.equal(await evaluate('document.querySelector("[data-demo-subtotal]").textContent'), '3 shirts · ' + money(fullRate * 3));
  const visualLines = await submit();
  assert.deepEqual(visualLines.map(({ quantity }) => quantity), [2, 1]);
  const [medium, large] = visualLines.map(({ properties }) => properties);
  assert.equal(medium['Front upload'], large['Front upload']);
  assert.notEqual(medium['_Front garment proof'], large['_Front garment proof']);
  assert.equal(medium['_Front production PNG'], large['_Front production PNG']);
  assert.equal(medium['_Front print size'], '8.00 × 6.00 in at 300 DPI');
  assert.equal(medium['_Front artwork placement'], undefined);
  assert.equal(medium['_Front print area'], undefined);
  assert.notEqual(medium['Left sleeve upload'], medium['Right sleeve upload']);
  assert.equal(await evaluate('document.querySelector("[data-demo-cart-total]").textContent'), 'DTF demo subtotal · ' + money(fullRate * 3));
  assert.ok(await evaluate('document.querySelector(\'.preview-cart a[download="customer-logo.png"]\').href.startsWith("blob:")'));
  await evaluate('click("[data-remove-upload=front]"); set("[data-size=Medium] input", 1)');
  assert.equal(await unit(), 'Price to confirm');
  const [withoutFront] = await submit();
  assert.equal(withoutFront.properties['_Front production PNG'], undefined);
  assert.equal(withoutFront.properties['Front upload'], undefined);
  assert.equal(await evaluate('document.querySelector("[data-demo-cart-total]").textContent'), 'Price to confirm');
  console.log('PASS 8 × 6 in PNG pixels, transparency, and DPI, retry, mixed-size files, and adjustable pricing');

  await send('Emulation.setDeviceMetricsOverride', mobile);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await send('Page.navigate', { url: `${local}/?sleeves=long&visual=1` });
  await wait('document.body?.dataset.fixtureReady === "true" && !!document.querySelector("[data-demo-estimate]")');
  assert.equal(await unit(), 'Price to confirm');
  await evaluate('click("input[value=Yam]"); set("[data-size=Medium] input", 1); set("[data-size=Large] input", 1)');
  for (const side of ['front', 'back', 'left-sleeve', 'right-sleeve']) {
    await addSampleAndWait(side);
    if (side === 'front') {
      await assertUploadButtons();
      await evaluate('document.querySelector("[data-fixture-upload=front]").scrollIntoView({ block: "center" })');
      await screenshot('cypress-upload-actions-mobile.png');
    }
    await open(side);
    if (side === 'front') await assertEditorButtons();
    const originalSize = await dimensions();
    const frames = () => evaluate(`(() => {
      const { proof, mockup } = ${draft}.preview.profile;
      const canvas = document.querySelector('dialog canvas').getBoundingClientRect();
      return { photoWidth: proof.photo[2], ratio: proof.photo[2] / proof.photo[3],
        originalRatio: mockup.naturalWidth / mockup.naturalHeight, clientRatio: canvas.width / canvas.height,
        canvasRatio: proof.width / proof.height };
    })()`);
    const first = await frames();
    await chooseSize('Large');
    const second = await frames();
    assert.ok(second.photoWidth > first.photoWidth, side);
    assert.ok(Math.abs(second.ratio - second.originalRatio) < 1e-9, side);
    assert.ok(Math.abs(second.clientRatio - second.canvasRatio) < .004, side);
    assert.deepEqual(await dimensions(), originalSize);
    if (side === 'left-sleeve') {
      await setDimension('width', 7);
      assert.equal(await evaluate('document.querySelector("[data-artwork-apply]").disabled'), true);
      assert.match(await evaluate('document.querySelector("[data-artwork-message]").textContent'), /Medium, Large/);
      await setDimension('width', 2.5);
      const point = await evaluate(`(() => {
        const r = document.querySelector('canvas').getBoundingClientRect();
        const { preview: { profile }, layout: { art }, ratio } = ${draft};
        const { width, height, area: [x, y, w, h] } = profile.proof;
        return { x: Math.round(r.x + r.width / width * (x + w * (art.x + art.width / 2) / profile.widthIn)),
          y: Math.round(r.y + r.height / height * (y + h * (art.y + art.width / ratio / 2) / profile.heightIn)) };
      })()`);
      const before = await evaluate(`${draft}.layout.art.y`);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, y: point.y + 71 }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const afterTouch = await evaluate(`${draft}.layout.art.y`);
      assert.ok(afterTouch > before + 3, 'The design can be dragged down the sleeve toward the cuff');
      await screenshot('cypress-visual-editor-mobile.png');
      await evaluate('document.querySelector("[data-artwork-control=artY]").focus()');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
      assert.ok(await evaluate(`${draft}.layout.art.y`) < afterTouch);
    }
    await apply();
    await waitForExport();
  }
  const longVisualLines = await submit();
  assert.equal(longVisualLines.length, 2);
  assert.equal(await evaluate('document.querySelectorAll(".preview-cart a").length'), 24);
  assert.equal(await evaluate('document.querySelector("[data-demo-cart-total]").textContent'), 'DTF demo subtotal · ' + money(fullRate * 2));
  assert.deepEqual(longVisualLines.map(({ properties }) => properties['_Left sleeve print size']),
    ['2.50 × 1.22 in at 300 DPI', '2.50 × 1.22 in at 300 DPI']);
  console.log('PASS 6014 mobile drag toward cuff, keyboard movement, fit checks, and files for both sleeves and torso views');

  await evaluate('set("[data-size=Medium] input", 1); set("[data-size=Large] input", 2)');
  const addedPlacements = [['pocket', 3.2], ['left-cuff', 2.2], ['right-cuff', 1.8]];
  assert.equal(await evaluate('document.querySelectorAll("[data-artwork-cuffs] [data-artwork-placement]").length'), 2);
  for (const [side, width] of addedPlacements) {
    await addSampleAndWait(side);
    await open(side);
    let cuffProofBounds;
    if (side.endsWith('-cuff')) {
      assert.match(await evaluate(`${draft}.preview.profile.url.pathname`), new RegExp(`^/cuffs/${side}/Yam\\.svg$`));
      assert.equal(await evaluate('document.querySelector(".cypress-artwork__body").scrollTop'), 0);
      await setDimension('height', 1.5);
      assert.equal(await evaluate('document.querySelector("[data-artwork-apply]").disabled'), false);
    }
    await setDimension('width', width);
    if (side.endsWith('-cuff')) {
      const cuffGeometry = () => evaluate(`(() => {
        const { preview: { profile }, layout: { art }, ratio } = ${draft};
        const r = document.querySelector('canvas').getBoundingClientRect();
        const { width, height, area: [x, y, w, h] } = profile.proof;
        const top = Math.min(...profile.points.map((point) => point.y));
        const bottom = Math.max(...profile.points.map((point) => point.y));
        const artBottom = art.y + art.width / ratio;
        return {
          artTop: art.y, artBottom, top, bottom,
          proofTop: y + h * top / profile.heightIn, proofBottom: y + h * bottom / profile.heightIn,
          point: {
            x: Math.round(r.x + r.width / width * (x + w * (art.x + art.width / 2) / profile.widthIn)),
            y: Math.round(r.y + r.height / height * (y + h * (art.y + artBottom) / 2 / profile.heightIn))
          }
        };
      })()`);
      const initial = await cuffGeometry();
      assert.ok(initial.artTop > initial.top && initial.artBottom < initial.bottom);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [initial.point] });
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...initial.point, y: initial.point.y - 115 }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const moved = await cuffGeometry();
      assert.ok(moved.artTop < initial.artTop && moved.artTop >= moved.top - 1e-6);
      cuffProofBounds = moved;
      if (side === 'left-cuff') await screenshot('cypress-cuff-editor-mobile.png');
    }
    await apply();
    await waitForExport();
    const png = Buffer.from(await evaluate(`getPng("${side}-print")`));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width * 300, Math.round(width * 300 * 440 / 900)]);
    assert.deepEqual(await evaluate(`pixel("${side}-print", 0, 0)`), [0, 0, 0, 0]);
    if (cuffProofBounds) {
      const inkRows = await evaluate(`(async () => {
        const bitmap = await createImageBitmap(uploads["${side}-proof"][0]);
        const proof = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = proof.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const { data } = context.getImageData(0, 0, proof.width, proof.height);
        const rows = [];
        for (let index = 0; index < data.length; index += 4) {
          if (data[index] === 242 && data[index + 1] === 188 && data[index + 2] === 119) {
            rows.push(Math.floor(index / 4 / proof.width));
          }
        }
        return [rows[0], rows.at(-1)];
      })()`);
      assert.ok(inkRows[0] >= cuffProofBounds.proofTop - 1);
      assert.ok(inkRows[1] <= cuffProofBounds.proofBottom + 1);
    }
  }
  assert.equal(await unit(), 'Price to confirm');
  const decoratedLines = await submit();
  assert.deepEqual(decoratedLines.map(({ quantity }) => quantity), [1, 2]);
  assert.deepEqual(decoratedLines.map(({ properties }) => properties['Print method']), ['DTF', 'DTF']);
  const firstLine = decoratedLines[0].properties;
  const otherSize = decoratedLines[1].properties;
  for (const [side] of addedPlacements) {
    const label = labels[side];
    assert.ok(firstLine[label + ' upload'].startsWith('blob:'));
    assert.equal(firstLine[label + ' upload'], otherSize[label + ' upload']);
    assert.match(firstLine['_' + label + ' garment proof'], new RegExp(`/${side}-proof-${decoratedLines[0].id}-`));
    assert.match(otherSize['_' + label + ' garment proof'], new RegExp(`/${side}-proof-${decoratedLines[1].id}-`));
    assert.equal(firstLine['_' + label + ' production PNG'], otherSize['_' + label + ' production PNG']);
    assert.ok(await evaluate(`document.querySelector('.preview-cart a[download="${side}-sample.png"]').href.startsWith('blob:')`));
  }
  assert.equal(new Set(addedPlacements.map(([side]) => firstLine[labels[side] + ' upload'])).size, 3);
  console.log('PASS dedicated cuff views, cuff-only dragging and proofs, and separate artwork files across sizes');

  await send('Emulation.setDeviceMetricsOverride', desktop);
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Page.navigate', { url: `${local}/?sleeves=long&visual=1&compatibility=1` });
  await wait('document.body?.dataset.fixtureReady === "true"');
  assert.deepEqual(await methodOptions(), ['dtf', 'embroidery']);
  await evaluate('set("[data-size=Medium] input", 2)');
  for (const side of ['front', 'pocket', 'left-cuff', 'right-cuff']) {
    await addSampleAndWait(side);
    await open(side);
    await apply();
    await waitForExport();
  }
  const dtfFront = await evaluate('document.querySelector("cypress-artwork-editor").state.front.applied.layout');
  const originalCuffs = await evaluate('[uploadFor("left-cuff"), uploadFor("right-cuff")].map((wrapper) => wrapper.querySelector("input[type=hidden]").value)');
  await chooseMethod('embroidery');
  assert.equal(await evaluate('shown("[data-artwork-cuffs]")'), false);
  assert.equal(await unit(), '$28.00 per shirt');
  await evaluate('document.querySelector("#product-form").requestSubmit()');
  assert.equal(await evaluate('posts.length'), 0);
  assert.match(await evaluate('document.querySelector("[data-sqg-error]").textContent'), /Printing method changed/);
  for (const side of ['front', 'pocket']) {
    await open(side);
    assert.equal(await evaluate(`${draft}.method`), 'embroidery');
    if (side === 'front') {
      assert.deepEqual(await evaluate(`${draft}.layout`), dtfFront);
      assert.match(await evaluate('document.querySelector("[data-artwork-preset=front]").textContent'), /6 × 6/);
    }
    await apply();
    await waitForExport();
  }
  const [reviewOrder] = await submit();
  assert.equal(reviewOrder.properties['Print method'], 'Embroidery');
  assert.ok(reviewOrder.properties['_Front garment proof']);
  assert.ok(reviewOrder.properties['_Pocket garment proof']);
  assert.equal(Object.keys(reviewOrder.properties).some((key) => /cuff|production PNG/i.test(key)), false);
  assert.equal(await evaluate('document.querySelector("[data-demo-cart-total]").textContent'), 'Embroidery demo subtotal · $56.00');
  assert.match(await evaluate('document.querySelector(".preview-cart").textContent'), /Production format to confirm/);
  await chooseMethod('dtf');
  assert.equal(await evaluate('shown("[data-artwork-cuffs]")'), true);
  assert.deepEqual(await evaluate('[uploadFor("left-cuff"), uploadFor("right-cuff")].map((wrapper) => wrapper.querySelector("input[type=hidden]").value)'), originalCuffs);
  console.log('PASS garment compatibility, method review, editable method prices, and proof-only cart files');
  await send('Page.navigate', { url: `${local}/?sleeves=long&visual=1` });
  await wait('document.body?.dataset.fixtureReady === "true" && document.querySelector("[data-demo-settings-dialog]")');
  await evaluate('click("[data-demo-settings-open]")');
  await wait('document.querySelector("[data-demo-settings-dialog]").open');
  await screenshot('cypress-demo-settings-desktop.png');
  await evaluate('set("[data-demo-rate=frontWithGarmentCents]", 19); set("[data-demo-size-width=front]", 8); click("[data-demo-settings-save]")');
  await addSampleAndWait('front');
  assert.equal(await unit(), '$19.00 per shirt');
  await open('front');
  assert.match(await evaluate('document.querySelector("[data-artwork-preset=front]").textContent'), /8 × 12/);
  await close();
  await evaluate('click("[data-demo-settings-open]"); click("[data-demo-method-enabled=glitter]"); click("[data-demo-settings-save]")');
  assert.deepEqual(await methodOptions(), ['dtf', 'puff', 'embroidery']);
  await send('Page.reload');
  await wait('document.body?.dataset.fixtureReady === "true" && document.querySelector("[data-demo-settings-dialog]")');
  assert.deepEqual(await methodOptions(), ['dtf', 'puff', 'embroidery']);
  await addSampleAndWait('front');
  assert.equal(await unit(), '$19.00 per shirt');
  await evaluate('click("[data-demo-settings-open]"); click("[data-demo-settings-reset]")');
  assert.deepEqual(await methodOptions(), ['dtf', 'puff', 'glitter', 'embroidery']);
  assert.equal(await unit(), money(pricing.frontWithGarmentCents) + ' per shirt');
  await send('Emulation.setDeviceMetricsOverride', mobile);
  await evaluate('click("[data-demo-settings-open]")');
  assert.equal(await evaluate('document.querySelector("[data-demo-settings-dialog]").getBoundingClientRect().width <= innerWidth'), true);
  await screenshot('cypress-demo-settings-mobile.png');
  await evaluate('set("[data-demo-rate=frontWithGarmentCents]", 99); click("[data-settings-close]")');
  assert.equal(await unit(), money(pricing.frontWithGarmentCents) + ' per shirt');
  console.log('PASS demo settings update pricing and method availability, survive reload, and restore defaults');
  assert.deepEqual(exceptions, []);
} finally {
  ws?.close();
  chrome.kill();
  server.close();
}
