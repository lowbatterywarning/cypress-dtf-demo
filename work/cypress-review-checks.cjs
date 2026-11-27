const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');

const ready = (page, side) => page.waitForFunction(side => {
  const editor = document.querySelector('cypress-artwork-editor');
  return editor?.session && !editor.opening && !editor.saving &&
    (!side || editor.session.side === side) && editor.session.side === editor.activeSide &&
    editor.session.url === editor.state[editor.activeSide].url && editor.selectionMatches(editor.session);
}, side);

async function solidArtwork(page) {
  return Buffer.from(await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 300; canvas.height = 150;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ff00ff'; context.fillRect(0, 0, 300, 150);
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    return [...new Uint8Array(await blob.arrayBuffer())];
  }));
}

async function replaceArtwork(page, side, png, name = 'review-artwork.png') {
  await page.locator('[data-local-upload=' + side + ']').setInputFiles({ name, mimeType: 'image/png', buffer: png });
  await ready(page, side);
}

// Find the solid magenta artwork in the painted bitmap, independently of the
// editor's hit-test formula and stored composition coordinates.
async function paintedArtwork(page) {
  return page.locator('[data-artwork-canvas]').evaluate(canvas => {
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = (y * width + x) * 4;
        if (pixels[index] > 240 && pixels[index + 1] < 20 && pixels[index + 2] > 240) {
          left = Math.min(left, x); top = Math.min(top, y);
          right = Math.max(right, x); bottom = Math.max(bottom, y);
        }
      }
    }
    if (right < left) throw Error('The visible artwork could not be located.');
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / width, rect.height / height);
    return {
      x: rect.left + (rect.width - width * scale) / 2 + (left + right + 1) / 2 * scale,
      y: rect.top + (rect.height - height * scale) / 2 + (top + bottom + 1) / 2 * scale,
      ratioError: Math.abs(rect.width / rect.height - width / height)
    };
  });
}

async function delayedImage(page, pathname, png) {
  let release, announceRequest;
  const gate = new Promise(resolve => { release = resolve; });
  const requested = new Promise(resolve => { announceRequest = resolve; });
  await page.route('**/' + pathname, async route => {
    const response = png ? null : await route.fetch();
    announceRequest();
    await gate;
    // Aborted requests are expected in the replacement/removal checks.
    await route.fulfill(png ? { status: 200, contentType: 'image/png', body: png } : { response }).catch(() => {});
  });
  return { requested, release };
}

async function waitForPaint(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

module.exports = async ({ browser, url, profile, errors }) => {
  for (const width of [1440, 390, 360]) {
    const touch = width < 750;
    const context = await browser.newContext({ viewport: { width, height: touch ? 844 : 1000 }, isMobile: touch, hasTouch: touch });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    try {
      for (const model of ['C1717', '6014']) {
        await page.goto(url + (model === '6014' ? '/?sleeves=long' : ''));
        if (model === '6014') await page.locator('[data-sample=front]').click();
        await ready(page, 'front');
        await replaceArtwork(page, 'front', await solidArtwork(page));
        await page.locator('[data-artwork-preset=left-chest]').click();
        await page.locator('[data-artwork-dimension=width]').fill('0.5');
        await page.locator('[data-artwork-dimension=width]').blur();
        await page.locator('[data-artwork-canvas]').scrollIntoViewIfNeeded();
        const before = await paintedArtwork(page);
        assert.ok(before.ratioError < .002, model + ' canvas must preserve its bitmap aspect ratio');
        if (touch) {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: before.x, y: before.y }] });
          assert.equal(await page.locator('cypress-artwork-editor').evaluate(editor => !!editor.pointer), true);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: before.x - 18, y: before.y + 12 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await cdp.detach();
        } else {
          await page.mouse.move(before.x, before.y); await page.mouse.down();
          assert.equal(await page.locator('cypress-artwork-editor').evaluate(editor => !!editor.pointer), true);
          await page.mouse.move(before.x - 18, before.y + 12, { steps: 4 }); await page.mouse.up();
        }
        const after = await paintedArtwork(page);
        assert.ok(Math.abs(after.x - before.x + 18) < 2, model + ' at ' + width + 'px: horizontal painted movement ' + (after.x - before.x));
        assert.ok(Math.abs(after.y - before.y - 12) < 2, model + ' at ' + width + 'px: vertical painted movement ' + (after.y - before.y));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      }
    } finally { await context.close(); }
  }
  console.log('PASS visible 0.5-inch artwork hit targets and matching mouse/touch movement on both models at 1440/390/360px');

  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  const gates = [];
  try {
    await page.goto(url); await ready(page, 'front');
    await page.locator('[data-sample=front]').click(); await ready(page, 'front');
    await page.locator('a[href="#artwork"]').click();
    await page.waitForFunction(() => {
      const target = document.getElementById('artwork');
      return location.hash === '#artwork' && target && target.getBoundingClientRect().top >= -1 && target.getBoundingClientRect().top < innerHeight;
    });
    console.log('PASS Artwork header navigation scrolls to its replacement section');

    const png = await solidArtwork(page);
    await page.locator('[data-artwork-dimension=width]').fill('4.25');
    await page.locator('[data-artwork-dimension=width]').blur();
    const draft = await page.locator('cypress-artwork-editor').evaluate(editor => structuredClone(editor.session.layout));
    const slow = await delayedImage(page, 'review-slow-back.png', png); gates.push(slow);
    await page.locator('[data-builder-view=back]').click();
    await page.evaluate(() => announce('back', 'added', undefined, location.origin + '/review-slow-back.png'));
    await slow.requested;
    await page.locator('[data-builder-view=front]').click(); await ready(page, 'front');
    slow.release(); await ready(page, 'back');
    assert.equal(await page.locator('[data-artwork-canvas]').isVisible(), true);
    assert.equal(await page.locator('.cypress-artwork__controls').isVisible(), true);
    assert.deepEqual(await page.locator('cypress-artwork-editor').evaluate(editor => editor.state.front.inlineLayout), draft);
    console.log('PASS late Back upload activates a matching visible session and preserves the Front draft');

    const replaced = await delayedImage(page, 'review-replaced.png', png); gates.push(replaced);
    await page.evaluate(() => announce('back', 'added', undefined, location.origin + '/review-replaced.png'));
    await replaced.requested;
    await replaceArtwork(page, 'back', png, 'replacement.png');
    const replacementURL = await page.locator('cypress-artwork-editor').evaluate(editor => editor.state.back.url);
    replaced.release(); await waitForPaint(page);
    assert.equal(await page.locator('cypress-artwork-editor').evaluate(editor => editor.session.url), replacementURL);
    const removed = await delayedImage(page, 'review-removed.png', png); gates.push(removed);
    await page.evaluate(() => announce('back', 'added', undefined, location.origin + '/review-removed.png'));
    await removed.requested;
    await page.locator('[data-remove-upload=back]').click();
    removed.release(); await waitForPaint(page);
    assert.deepEqual(await page.locator('cypress-artwork-editor').evaluate(editor => ({ url: editor.state.back.url, image: editor.state.back.image, session: editor.session })), { url: null, image: null, session: null });
    await replaceArtwork(page, 'back', png);
    await page.locator('[data-builder-view=front]').click(); await ready(page, 'front');
    const mockup = await page.locator('cypress-artwork-editor').evaluate(editor => new URL(editor.config.colors[editor.color].back.image, location.href).pathname.slice(1));
    const stale = await delayedImage(page, mockup); gates.push(stale);
    await page.locator('[data-builder-view=back]').click(); await stale.requested;
    await page.locator('[data-builder-view=front]').click();
    stale.release(); await ready(page, 'front');
    assert.equal(await page.locator('cypress-artwork-editor').evaluate(editor => editor.state.back.failure), null);
    assert.equal(await page.locator('cypress-artwork-editor').evaluate(editor => editor.session.layout.art.width), 4.25);
    console.log('PASS replaced/removed uploads and stale preview responses cannot revive an obsolete session');

    const whileSaving = await delayedImage(page, 'review-during-save.png', png); gates.push(whileSaving);
    await page.locator('[data-builder-view=back]').click(); await ready(page, 'back');
    await page.evaluate(() => announce('back', 'added', undefined, location.origin + '/review-during-save.png'));
    await whileSaving.requested;
    await page.locator('[data-builder-view=front]').click(); await ready(page, 'front');
    await page.locator('[data-size=Medium] [data-sqg-qty]').fill('1'); await ready(page, 'front');
    await page.evaluate(() => {
      window.reviewToBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function(callback, ...args) {
        window.reviewToBlob.call(this, blob => {
          if (!window.reviewReleaseBlob) window.reviewReleaseBlob = () => callback(blob);
          else callback(blob);
        }, ...args);
      };
    });
    await page.locator('[data-add-to-cart]').click();
    await page.waitForFunction(() => document.querySelector('cypress-artwork-editor').saving && typeof window.reviewReleaseBlob === 'function');
    whileSaving.release();
    await page.waitForFunction(() => document.querySelector('cypress-artwork-editor').activeSide === 'back');
    await page.evaluate(() => {
      HTMLCanvasElement.prototype.toBlob = window.reviewToBlob;
      window.reviewReleaseBlob();
    });
    await ready(page, 'back');
    assert.equal(await page.evaluate(() => posts.length), 0);
    assert.equal(await page.locator('[data-sqg-error]').isVisible(), true);
    await page.locator('[data-add-to-cart]').click();
    await page.waitForFunction(() => posts.length === 1);
    await ready(page, 'back');
    assert.equal(await page.evaluate(() => !!posts[0][0].properties['_Front production PNG'] && !!posts[0][0].properties['_Back production PNG']), true);
    console.log('PASS upload completion during cart preparation preserves its active side, blocks stale files and succeeds on retry');
  } finally {
    for (const gate of gates) gate.release();
    await context.close();
  }

  await checkCurrency({ browser, profile, errors });
};

async function checkCurrency({ browser, profile, errors }) {
  const pricingFile = path.join(profile, 'review-eur-pricing.json');
  await writeFile(pricingFile, JSON.stringify({ currency: 'EUR' }));
  const server = spawn(process.execPath, [path.join(__dirname, 'test-cypress-pilot.mjs'), '--preview', '--legacy'], {
    env: { ...process.env, CYPRESS_PREVIEW_PORT: '0', CYPRESS_DEMO_PRICING_FILE: pricingFile },
    windowsHide: true, stdio: ['ignore', 'pipe', 'inherit']
  });
  const context = await browser.newContext();
  try {
    const currencyURL = await new Promise((resolve, reject) => {
      let text = '';
      const timer = setTimeout(() => reject(Error('EUR preview server timed out')), 10000);
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.stdout.on('data', data => {
        text += data;
        const match = text.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) { clearTimeout(timer); resolve(match[0]); }
      });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(currencyURL); await ready(page, 'front');
    await page.locator('[data-sample=front]').click(); await ready(page, 'front');
    for (const size of ['Medium', 'Large']) {
      await page.locator('[data-size=' + size + '] [data-sqg-qty]').fill('5'); await ready(page, 'front');
    }
    assert.equal(await page.locator('[data-builder-before]').innerText(), '€150.00');
    assert.equal(await page.locator('[data-builder-savings]').innerText(), '−€15.00');
    assert.equal(await page.locator('[data-builder-total]').innerText(), '€135.00');
    assert.equal(await page.locator('[data-builder-each]').innerText(), '€13.50 each · Before tax');
    assert.match(await page.locator('[data-demo-breakdown]').innerText(), /€15\.00/);
    await page.locator('[data-add-to-cart]').click(); await page.waitForFunction(() => posts.length === 1);
    assert.match(await page.locator('[data-demo-cart-total]').innerText(), /€135\.00.*10% bulk discount.*€15\.00/);
    console.log('PASS configured EUR currency is consistent across subtotal, savings, total, per-shirt price, breakdown and cart');
  } finally { await context.close(); server.kill(); }
}
