const assert = require('node:assert/strict');
const path = require('node:path');

const ready = (page, side) => page.waitForFunction(side => {
  const editor = document.querySelector('cypress-artwork-editor');
  return editor?.session && !editor.opening && !editor.saving &&
    (!side || editor.session.side === side) && editor.session.side === editor.activeSide &&
    editor.session.url === editor.state[editor.activeSide].url && editor.selectionMatches(editor.session);
}, side);
const state = (page, fn) => page.locator('cypress-artwork-editor').evaluate(fn);
const view = async (page, side) => { await page.locator('[data-builder-view=' + side + ']').click(); await ready(page, side); };
const width = async (page, value) => {
  await page.locator('[data-artwork-dimension=width]').fill(String(value));
  await page.locator('[data-artwork-dimension=width]').blur();
};
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

module.exports = async ({ browser, url, output, errors }) => {
  for (const viewportWidth of [1440, 390, 360]) {
    const context = await browser.newContext({ viewport: { width: viewportWidth, height: 1000 }, isMobile: viewportWidth < 750, hasTouch: viewportWidth < 750 });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    try {
      for (const model of ['C1717', '6014']) {
        await page.goto(url + (model === '6014' ? '/?sleeves=long' : '')); await ready(page, 'front');
        assert.equal(await state(page, editor => editor.state.front.previewOnly), true);
        assert.equal(await page.locator('[data-builder-before]').innerText(), 'Choose artwork to see total');
        assert.equal(await page.locator('[data-demo-breakdown]').innerText(), '');
        const sides = ['front', 'back', 'left-sleeve', 'right-sleeve', 'pocket', ...(model === '6014' ? ['left-cuff', 'right-cuff'] : [])];
        const snapshots = new Map();
        for (const method of viewportWidth === 1440 ? ['dtf', 'puff', 'glitter', 'embroidery'] : ['dtf']) {
          await page.locator('[data-builder-method=' + method + ']').click(); await ready(page);
          for (const side of sides) {
            await view(page, side);
            const current = await state(page, editor => ({ url: editor.session.url, width: editor.session.layout.art.width, previewOnly: editor.state[editor.activeSide].previewOnly }));
            assert.equal(current.previewOnly, true, model + ' ' + side + ' must remain preview-only');
            assert.equal(await page.locator('[data-fixture-upload=' + side + '] [data-upload-filename]').innerText(), 'Sample preview · Not included');
            if (snapshots.has(side)) {
              assert.equal(current.url, snapshots.get(side).url);
              assert.ok(Math.abs(current.width - snapshots.get(side).width) < .001);
            } else {
              await width(page, current.width * .8);
              snapshots.set(side, await state(page, editor => ({ url: editor.session.url, width: editor.session.layout.art.width })));
            }
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
          }
        }
        assert.equal(await state(page, editor => Object.keys(editor.state).filter(side => editor.hasOrderArtwork(side)).length), 0);
        assert.equal(await page.evaluate(() => Object.values(uploads).flat().length), 0);
        await page.locator('[data-builder-method=dtf]').click(); await ready(page);
        await view(page, 'front');
        const originalColor = await state(page, editor => editor.color);
        await page.locator('.preview-swatch[title="' + (model === 'C1717' ? 'Ivory' : 'White') + '"]').click(); await ready(page, 'front');
        assert.equal(await state(page, editor => editor.session.url), snapshots.get('front').url);
        assert.equal(await state(page, editor => editor.state.front.previewOnly), true);
        await page.locator('.preview-swatch[title="' + originalColor + '"]').click(); await ready(page, 'front');
        if (viewportWidth === 1440 && model === 'C1717') {
          await page.locator('.builder-fine-tune summary').click();
          await page.locator('[data-artwork-add-text]').click();
          await page.locator('[data-artwork-control=text]').fill('Preview text');
          assert.equal(await state(page, editor => editor.hasOrderArtwork('front')), false);
          await page.locator('[data-artwork-remove-text]').click();
          await page.locator('.builder-fine-tune summary').click();
        }
        for (const size of ['Medium', 'Large']) {
          await page.locator('[data-size=' + size + '] [data-sqg-qty]').fill('5'); await ready(page);
        }
        await page.locator('[data-add-to-cart]').click();
        assert.equal(await page.evaluate(() => posts.length), 0);
        assert.match(await page.locator('[data-sqg-error]').innerText(), /Upload artwork or choose Use this sample/);
        const stripped = await page.evaluate(() => {
          const editor = document.querySelector('cypress-artwork-editor');
          const properties = {};
          for (const [name, value] of new FormData(editor.form)) {
            const key = name.match(/^properties\[(.+)\]$/)?.[1];
            if (key && value) properties[key] = value;
          }
          const result = editor.prepareCart(properties, editor.grid);
          return { error: result?.error, keys: Object.keys(properties) };
        });
        assert.match(stripped.error, /at least one print area/);
        assert.equal(stripped.keys.some(key => /upload|production PNG|garment proof/.test(key)), false);

        // Promotion must preserve both shared positioning and independent size drafts.
        await page.locator('[data-artwork-preset=left-chest]').click();
        assert.equal(await state(page, editor => editor.session.url), snapshots.get('front').url);
        await page.locator('[data-builder-all]').uncheck();
        await page.locator('[data-artwork-size]').selectOption('Medium'); await width(page, 4);
        await page.locator('[data-artwork-size]').selectOption('Large'); await width(page, 6);
        const draft = await state(page, editor => ({ url: editor.session.url, layout: structuredClone(editor.session.layout), sizes: structuredClone(editor.session.sizeLayouts) }));
        await page.locator('[data-sample=front]').click(); await ready(page);
        assert.deepEqual(await state(page, editor => ({ url: editor.session.url, layout: structuredClone(editor.session.layout), sizes: structuredClone(editor.session.sizeLayouts) })), draft);
        assert.equal(await state(page, editor => editor.state.front.previewOnly), false);
        assert.equal(await page.locator('[data-builder-before]').innerText(), '$150.00');
        assert.equal(await page.locator('[data-builder-total]').innerText(), '$135.00');
        await view(page, 'back');
        assert.equal(await page.locator('[data-builder-total]').innerText(), '$135.00');
        await page.locator('[data-sample=back]').click(); await ready(page);
        assert.equal(await page.locator('[data-builder-before]').innerText(), '$180.00');
        assert.equal(await page.locator('[data-builder-total]').innerText(), '$162.00');
        await page.locator('[data-add-to-cart]').click(); await page.waitForFunction(() => posts.length === 1);
        const lines = await page.evaluate(() => posts[0]);
        assert.equal(lines.length, 2);
        assert.notEqual(lines[0].properties['_Front production PNG'], lines[1].properties['_Front production PNG']);
        for (const line of lines) {
          assert.ok(line.properties['Front upload'] && line.properties['Back upload']);
          for (const label of ['Pocket', 'Left sleeve', 'Right sleeve', 'Left cuff', 'Right cuff']) {
            assert.equal(line.properties[label + ' upload'], undefined);
            assert.equal(line.properties['_' + label + ' production PNG'], undefined);
            assert.equal(line.properties['_' + label + ' garment proof'], undefined);
          }
        }
        assert.deepEqual(await page.evaluate(() => Object.keys(uploads).sort()), ['back-print', 'back-proof', 'front-print', 'front-proof']);
        assert.match(await page.locator('[data-demo-cart-total]').innerText(), /\$162\.00/);

        await view(page, 'left-sleeve');
        await page.locator('[data-builder-reset]').click(); await ready(page);
        assert.equal(await state(page, editor => editor.state['left-sleeve'].previewOnly), true);
        await view(page, 'pocket');
        const png = Buffer.from(await page.evaluate(async () => [...new Uint8Array(await (await fetch(art)).arrayBuffer())]));
        await page.locator('[data-local-upload=pocket]').setInputFiles({ name: 'customer.png', mimeType: 'image/png', buffer: png }); await ready(page, 'pocket');
        assert.equal(await state(page, editor => editor.state.pocket.previewOnly), false);
        const uploadedURL = await state(page, editor => editor.state.pocket.url);
        await page.locator('[data-builder-reset]').click(); await ready(page, 'pocket');
        assert.equal(await state(page, editor => editor.hasOrderArtwork('pocket')), true);
        await view(page, 'front'); await view(page, 'pocket');
        assert.equal(await state(page, editor => editor.session.url), uploadedURL);
        await page.locator('[data-remove-upload=pocket]').click();
        await view(page, 'front');
        await page.locator('[data-builder-view=pocket]').click(); await frame(page);
        assert.equal(await state(page, editor => editor.state.pocket.url), null);
        assert.equal(await page.locator('[data-artwork-canvas]').isVisible(), false);
        await page.locator('[data-sample=pocket]').click(); await ready(page, 'pocket');
        assert.equal(await state(page, editor => editor.hasOrderArtwork('pocket')), true);
        await page.reload(); await ready(page, 'front');
        await view(page, 'pocket');
        assert.equal(await state(page, editor => editor.state.pocket.previewOnly), true);
        if (viewportWidth === 1440 || viewportWidth === 390) {
          await page.evaluate(() => scrollTo(0, 0)); await frame(page);
          await page.screenshot({ path: path.join(output, model.toLowerCase() + '-automatic-sample-' + (viewportWidth === 1440 ? 'desktop' : 'mobile') + '.png'), fullPage: true, animations: 'disabled' });
        }
      }
    } finally { await context.close(); }
  }
  console.log('PASS automatic samples in every supported area, all methods, saved edits and desktop/mobile views without automatic charges');
  console.log('PASS preview-only cart blocking and URL stripping; promotion preserves per-size drafts and exports only explicitly included prints');
  console.log('PASS uploads, removal, reset and reload preserve the intended sample/order state');
  await checkRaces({ browser, url, errors });
};

async function holdNextSample(page) {
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function(callback, ...args) {
      original.call(this, blob => {
        HTMLCanvasElement.prototype.toBlob = original;
        window.releaseAutomaticSample = () => callback(blob);
      }, ...args);
    };
  });
  await page.locator('[data-builder-view=back]').click();
  await page.waitForFunction(() => typeof window.releaseAutomaticSample === 'function');
}

async function checkRaces({ browser, url, errors }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(url); await ready(page, 'front');
    await holdNextSample(page);
    await view(page, 'right-sleeve');
    await page.evaluate(() => window.releaseAutomaticSample());
    await page.waitForFunction(() => !!document.querySelector('cypress-artwork-editor').state.back.image);
    assert.equal(await state(page, editor => editor.session.side), 'right-sleeve');
    await view(page, 'back');
    assert.equal(await state(page, editor => editor.state.back.previewOnly), true);

    await page.reload(); await ready(page, 'front');
    await holdNextSample(page);
    const png = Buffer.from(await page.evaluate(async () => [...new Uint8Array(await (await fetch(art)).arrayBuffer())]));
    await page.locator('[data-local-upload=back]').setInputFiles({ name: 'customer-wins.png', mimeType: 'image/png', buffer: png }); await ready(page, 'back');
    const uploaded = await state(page, editor => editor.session.url);
    await page.evaluate(() => window.releaseAutomaticSample()); await frame(page);
    assert.equal(await state(page, editor => editor.session.url), uploaded);
    assert.equal(await state(page, editor => editor.state.back.previewOnly), false);
    assert.equal(await page.locator('[data-fixture-upload=back] [data-upload-filename]').innerText(), 'customer-wins.png');

    await page.reload(); await ready(page, 'front');
    await holdNextSample(page);
    await page.locator('[data-sample=back]').click(); await ready(page, 'back');
    const included = await state(page, editor => editor.session.url);
    await page.evaluate(() => window.releaseAutomaticSample()); await frame(page);
    assert.equal(await state(page, editor => editor.session.url), included);
    assert.equal(await state(page, editor => editor.hasOrderArtwork('back')), true);
    console.log('PASS late automatic samples do not switch views, replace uploads or demote an explicitly selected sample');

    await view(page, 'front');
    await page.locator('[data-size=Medium] [data-sqg-qty]').fill('1'); await ready(page, 'front');
    const frontMockup = await state(page, editor => new URL(editor.config.colors[editor.color].front.image, location.href).pathname);
    let releaseRestore, announceRestore;
    const restoreGate = new Promise(resolve => { releaseRestore = resolve; });
    const restoreStarted = new Promise(resolve => { announceRestore = resolve; });
    await page.route('**' + frontMockup, async route => {
      const response = await route.fetch();
      announceRestore(); await restoreGate;
      await route.fulfill({ response });
    });
    try {
      await page.locator('[data-add-to-cart]').click(); await restoreStarted;
      await page.locator('[data-sample=front]').click();
      assert.equal(await state(page, editor => editor.hasOrderArtwork('front')), true);
    } finally { releaseRestore(); }
    await ready(page, 'front');
    await page.waitForFunction(() => !document.querySelector('size-qty-grid').preparingInline);
    assert.equal(await page.evaluate(() => posts.length), 0);
    assert.match(await page.locator('[data-sqg-error]').innerText(), /prepare every included print area/);
    await page.locator('[data-add-to-cart]').click(); await page.waitForFunction(() => posts.length === 1);
    assert.equal(await page.evaluate(() => !!posts[0][0].properties['_Front production PNG'] && !!posts[0][0].properties['_Back production PNG']), true);
    console.log('PASS including a sample during cart preparation blocks incomplete exports and succeeds on retry');
  } finally {
    await page.evaluate(() => window.releaseAutomaticSample?.()).catch(() => {});
    await context.close();
  }
}
