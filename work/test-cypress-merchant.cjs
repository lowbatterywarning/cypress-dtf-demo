// Run with Playwright available through NODE_PATH or the local node_modules.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, readFile, mkdir } = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');

async function until(read, label) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const result = await read();
    if (result) return result;
    await delay(40);
  }
  throw Error('Timed out: ' + label);
}

(async () => {
  const server = spawn(process.execPath, [path.join(__dirname, 'test-cypress-pilot.mjs'), '--preview', '--legacy'], {
    env: { ...process.env, CYPRESS_PREVIEW_PORT: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit']
  });
  let serverOutput = '';
  server.stdout.on('data', data => { serverOutput += data; });
  const profile = await mkdtemp(path.join(__dirname, 'merchant-chrome-'));
  const chrome = spawn(process.env.CYPRESS_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless', '--no-first-run', '--disable-extensions', '--disable-gpu', '--remote-debugging-port=0',
    '--user-data-dir=' + profile, 'about:blank'
  ], { windowsHide: true, stdio: 'ignore' });
  const output = process.env.CYPRESS_SCREENSHOT_DIR || path.join(__dirname, 'merchant-checks');
  let browser;
  let page;
  const errors = [];
  try {
    await mkdir(output, { recursive: true });
    const url = await until(() => serverOutput.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0], 'preview server');
    const port = await until(async () => {
      try { return (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0]; } catch {}
    }, 'Chrome port');
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    page = await desktop.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const ready = p => p.waitForFunction(() => {
      const e = document.querySelector('cypress-artwork-editor');
      return e?.session && !e.opening && !e.saving && e.session.side === e.activeSide &&
        e.session.url === e.state[e.activeSide].url && e.selectionMatches(e.session);
    });
    const evaluate = fn => page.locator('cypress-artwork-editor').evaluate(fn);
    const qty = async (size, count) => {
      await page.locator('[data-size="' + size + '"] [data-sqg-qty]').fill(String(count));
      await ready(page);
    };
    const dimension = async width => {
      await page.locator('[data-artwork-dimension=width]').fill(String(width));
      await page.locator('[data-artwork-dimension=width]').blur();
    };
    const noOverflow = async p => assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await page.goto(url);
    page.setDefaultTimeout(10000);
    await ready(page);
    assert.deepEqual(await page.locator('[data-builder-method]').evaluateAll(buttons => buttons.map(button => button.dataset.builderMethod)), ['dtf', 'puff', 'glitter', 'embroidery']);
    assert.equal(await page.locator('dialog:modal').count(), 0);
    assert.equal(await page.locator('[data-artwork-canvas]').isVisible(), true);
    assert.equal(await page.locator('[data-builder-before]').innerText(), 'Choose artwork to see total');
    await page.locator('[data-sample=front]').click(); await ready(page);
    console.log('PASS upload automatically appears on main canvas without opening a dialog; visible compatible method buttons');

    const tiers = [[1,0],[4,0],[5,5],[9,5],[10,10],[14,10],[15,15],[19,15],[20,20],[21,20]];
    for (const [count, percent] of tiers) {
      await qty('Medium', count);
      assert.equal(await page.locator('[data-builder-rate]').innerText(), 'Bulk discount (' + percent + '%)');
      assert.equal(await page.locator('[data-builder-total]').innerText(), '$' + (count * 15 * (100 - percent) / 100).toFixed(2));
    }
    await qty('Medium', 5); await qty('Large', 5);
    assert.equal(await page.locator('[data-builder-before]').innerText(), '$150.00');
    assert.equal(await page.locator('[data-builder-total]').innerText(), '$135.00');
    await page.locator('[data-size=Large] [data-sqg-dec]').click(); await ready(page);
    assert.equal(await page.locator('[data-builder-rate]').innerText(), 'Bulk discount (5%)');
    await qty('Large', 5);
    console.log('PASS all discount boundaries and decreases, combined-size totals, $150 subtotal / $15 savings / $135 total');

    await dimension(6);
    const old = await evaluate(e => ({ ratio:e.session.ratio, width:e.session.layout.art.width }));
    await page.locator('.preview-swatch[title=Ivory]').click();
    await ready(page);
    assert.equal(await evaluate(e => e.session.color), 'Ivory');
    assert.equal(await evaluate(e => e.session.layout.art.width), old.width);
    await page.locator('[data-builder-size="0"]').click();
    assert.equal(await evaluate(e => e.session.ratio), old.ratio);
    await page.locator('[data-artwork-preset=left-chest]').click();
    assert.equal(await evaluate(e => e.session.layout.position), 'left-chest');
    const leftX = await evaluate(e => e.session.layout.art.x);
    await page.locator('[data-artwork-preset=right-chest]').click();
    assert.ok(await evaluate(e => e.session.layout.art.x) < leftX);
    const png = await page.evaluate(async () => {
      const canvas = document.createElement('canvas'); canvas.width=300; canvas.height=150;
      const context = canvas.getContext('2d'); context.fillStyle='#ea7f37'; context.fillRect(0,0,300,150);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      return [...new Uint8Array(await blob.arrayBuffer())];
    });
    await page.locator('[data-local-upload=front]').setInputFiles({name:'merchant-artwork.png',mimeType:'image/png',buffer:Buffer.from(png)});
    await ready(page);
    assert.equal(await evaluate(e=>e.session.ratio), 2);
    console.log('PASS color retains composition, proportional size controls, left/right chest positions, real local file replacement');

    await dimension(4);
    await page.locator('[data-builder-all]').uncheck();
    await page.locator('[data-artwork-size]').selectOption('Medium'); await dimension(4);
    await page.locator('[data-artwork-size]').selectOption('Large'); await dimension(6);
    await page.locator('[data-artwork-size]').selectOption('Medium');
    assert.equal(await evaluate(e=>e.session.layout.art.width), 4);
    await page.locator('[data-artwork-size]').selectOption('Large');
    assert.equal(await evaluate(e=>e.session.layout.art.width), 6);
    await page.locator('[data-add-to-cart]').click();
    await page.waitForFunction(() => posts.length === 1);
    const lines = await page.evaluate(() => posts[0]);
    assert.equal(lines.length, 2);
    assert.notEqual(lines[0].properties['_Front production PNG'], lines[1].properties['_Front production PNG']);
    const dimensions = await page.evaluate(async () => Promise.all(uploads['front-print'].map(async file => {
      const image = await createImageBitmap(file); return [image.width,image.height];
    })));
    assert.deepEqual(dimensions, [[1200,600],[1800,900]]);
    assert.match(await page.locator('[data-demo-cart-total]').innerText(), /\$135\.00.*10% bulk discount/);
    assert.equal(await page.getByRole('link', {name:'Download Front original artwork'}).count(), 2);
    console.log('PASS independent Medium/Large layouts generate separate 300 DPI files; simulated cart uses combined bulk discount');

    await qty('Medium', 5); await qty('Large', 5);
    await page.locator('[data-builder-all]').check();
    await dimension(4.5);
    await page.locator('[data-add-to-cart]').click();
    await page.waitForFunction(() => posts.length === 2);
    const shared = await page.evaluate(() => posts[1]);
    assert.equal(shared[0].properties['_Front production PNG'], shared[1].properties['_Front production PNG']);
    console.log('PASS re-enabling Apply to All Sizes shares the edited production design across sizes');
    await qty('Medium', 5); await qty('Large', 5);
    await page.locator('[data-demo-settings-open]').click();
    await page.locator('[data-demo-tier-percent="2"]').fill('12');
    await page.locator('[data-demo-settings-save]').click(); await ready(page);
    assert.equal(await page.locator('[data-builder-total]').innerText(), '$132.00');
    await page.reload(); await ready(page);
    await page.locator('[data-sample=front]').click(); await ready(page);
    await qty('Medium', 5); await qty('Large', 5);
    assert.equal(await page.locator('[data-builder-total]').innerText(), '$132.00');
    await page.locator('[data-demo-settings-open]').click();
    await page.locator('[data-demo-tier-min="2"]').fill('4');
    await page.locator('[data-demo-settings-save]').click();
    assert.equal(await page.locator('[data-demo-settings-dialog]').evaluate(d=>d.open), true);
    assert.match(await page.locator('[data-settings-error]').innerText(), /increasing whole quantities/);
    await page.locator('[data-demo-settings-reset]').click(); await ready(page);
    assert.equal(await page.locator('[data-builder-total]').innerText(), '$135.00');
    await page.locator('[data-artwork-preset=left-chest]').click();
    await page.evaluate(()=>scrollTo(0,0));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.screenshot({path:path.join(output,'c1717-desktop.png'),fullPage:true,animations:'disabled'});
    console.log('PASS editable discount quantities/rates persist through reload; invalid tiers blocked; defaults restored');

    await page.locator('[data-builder-method=glitter]').click(); await ready(page);
    assert.equal(await page.locator('[data-builder-before]').innerText(), 'Price to confirm');
    await page.locator('[data-add-to-cart]').click();
    await page.waitForFunction(() => posts.length === 1);
    const glitter = await page.evaluate(()=>posts[0]);
    assert.equal(glitter[0].properties['Print method'], 'Glitter');
    assert.ok(glitter[0].properties['_Front garment proof']);
    assert.equal(glitter[0].properties['_Front production PNG'], undefined);
    await page.locator('[data-builder-method=dtf]').click(); await ready(page);
    await qty('Medium',5); await qty('Large',5);
    await page.locator('[data-artwork-preset=left-chest]').click();
    await noOverflow(page);
    for (const width of [768,1024,1280]) { await page.setViewportSize({width,height:1000}); await noOverflow(page); }
    console.log('PASS Glitter produces original and proof only with unconfirmed pricing; desktop and tablet have no horizontal overflow');

    const mobile = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
    const mobilePage = await mobile.newPage();
    mobilePage.on('pageerror',error=>errors.push(error.message));
    await mobilePage.goto(url); await ready(mobilePage);
    await mobilePage.locator('[data-sample=front]').click(); await ready(mobilePage);
    await mobilePage.locator('[data-artwork-canvas]').scrollIntoViewIfNeeded();
    const point = await mobilePage.locator('cypress-artwork-editor').evaluate(e=>{
      const {art}=e.session.layout; const {profile}=e.session.preview; const [ax,ay,aw,ah]=profile.proof.area;
      const rect=e.canvas.getBoundingClientRect();
      return { x:rect.left+(ax+(art.x+art.width/2)/profile.widthIn*aw)/profile.proof.width*rect.width,
        y:rect.top+(ay+(art.y+art.width/e.session.ratio/2)/profile.heightIn*ah)/profile.proof.height*rect.height,
        before:art.x };
    });
    const cdp=await mobile.newCDPSession(mobilePage);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x+24,y:point.y+12}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert.notEqual(await mobilePage.locator('cypress-artwork-editor').evaluate(e=>e.session.layout.art.x),point.before);
    await mobilePage.locator('[data-builder-view=back]').click();
    await mobilePage.locator('[data-sample=back]').click(); await ready(mobilePage);
    assert.equal(await mobilePage.locator('cypress-artwork-editor').evaluate(e=>e.session.side),'back');
    await mobilePage.locator('[data-builder-view=front]').click(); await ready(mobilePage);
    await mobilePage.locator('[data-size=Medium] [data-sqg-qty]').fill('5'); await ready(mobilePage);
    await mobilePage.locator('[data-size=Large] [data-sqg-qty]').fill('5'); await ready(mobilePage);
    await noOverflow(mobilePage);
    await mobilePage.evaluate(()=>scrollTo(0,0));
    await mobilePage.screenshot({path:path.join(output,'c1717-mobile.png'),fullPage:true,animations:'disabled'});
    await mobilePage.setViewportSize({width:360,height:800}); await noOverflow(mobilePage);
    assert.equal(await mobilePage.locator('.preview-qty-controls').evaluateAll(rows=>rows.every(row=>row.scrollWidth<=row.clientWidth+1)),true);
    await mobilePage.goto(url+'/?sleeves=long');
    await mobilePage.locator('[data-sample=front]').click(); await ready(mobilePage);
    for (const side of ['left-cuff','right-cuff']) {
      await mobilePage.locator('[data-builder-view='+side+']').click();
      await mobilePage.locator('[data-sample='+side+']').click(); await ready(mobilePage);
      assert.equal(await mobilePage.locator('cypress-artwork-editor').evaluate(e=>e.session.side),side);
      await noOverflow(mobilePage);
    }
    await mobilePage.evaluate(()=>scrollTo(0,0));
    await mobilePage.screenshot({path:path.join(output,'6014-mobile.png'),fullPage:true,animations:'disabled'});
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(url+'/?sleeves=long');
    await page.locator('[data-sample=front]').click(); await ready(page);
    await noOverflow(page);
    await page.screenshot({path:path.join(output,'6014-desktop.png'),fullPage:true,animations:'disabled'});
    await require('./cypress-review-checks.cjs')({ browser, url, profile, errors });
    await require('./cypress-sample-checks.cjs')({ browser, url, output, errors });
    assert.deepEqual(errors,[]);
    console.log('PASS real mobile touch drag, automatic back upload view, independent cuff views, 360/390px styling, zero browser exceptions');
  } catch (error) {
    if (page) {
      await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});
      console.error(await page.locator('body').innerText().catch(()=>''));
    }
    throw error;
  } finally {
    await browser?.close();
    chrome.kill(); server.kill();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
