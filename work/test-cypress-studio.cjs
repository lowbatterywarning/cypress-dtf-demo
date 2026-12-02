const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {mkdtemp,mkdir}=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {chromium}=require('playwright');

async function checkQueryRoutes(browser,origin){
  const page=await browser.newPage();
  try{
    await page.addInitScript(()=>{
      window.CYPRESS_STUDIO={productPage:'/studio',operatorPage:'/studio?mode=operator'};
    });
    // Serve the existing studio shell at its configured mount point.
    await page.route('**/studio?*',route=>route.fulfill({path:path.join(__dirname,'cypress-local-preview/studio/index.html'),contentType:'text/html'}));
    const heading=page.locator('#app h1');
    const product=page.locator('#catalog-model');
    for(const query of ['product=C1717','extra=1&product=C1717','mode=preview&product=C1717']){
      await page.goto(origin+'/studio?'+query);
      assert.equal(await heading.innerText(),'Adult Heavyweight T-Shirt',query);
    }
    await product.selectOption('6014');
    await page.waitForURL('**/studio?product=6014');
    assert.equal(await product.inputValue(),'6014');
    for(const query of ['product=C1717&mode=operator','extra=1&mode=operator&product=C1717']){
      await page.goto(origin+'/studio?'+query);
      assert.equal(await heading.innerText(),'Studio settings',query);
    }
    await page.getByRole('link',{name:'6014',exact:true}).click();
    assert.equal(await heading.innerText(),'Studio settings');
    const url=new URL(page.url());
    assert.equal(url.pathname,'/studio');
    assert.equal(url.searchParams.get('product'),'6014');
    assert.equal(url.searchParams.get('mode'),'operator');
    await page.getByRole('link',{name:'Open product'}).click();
    assert.equal(await product.inputValue(),'6014');
    console.log('PASS shared-path customer and operator routes, query matching and product switching');
  }finally{await page.close();}
}

async function main(){
  const tmp=await mkdtemp(path.join(os.tmpdir(),'cypress-studio-'));
  const server=spawn(process.execPath,[path.join(__dirname,'test-cypress-pilot.mjs'),'--preview'],{
    env:{...process.env,CYPRESS_PREVIEW_PORT:'0',CYPRESS_STUDIO_SETTINGS_DIR:tmp},windowsHide:true,stdio:['ignore','pipe','inherit']
  });
  let browser;
  try{
    const origin=await new Promise((resolve,reject)=>{server.stdout.once('data',v=>resolve(String(v).trim()));server.once('exit',code=>reject(Error('Preview exited '+code)));});
    browser=await chromium.launch({headless:true,executablePath:process.env.CYPRESS_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-gpu']});
    await checkQueryRoutes(browser,origin);
    const errors=[];
    const screenshots=process.env.CYPRESS_SCREENSHOT_DIR;
    if(screenshots)await mkdir(screenshots,{recursive:true});
    for(const width of [1440,390,360]){
      const mobile=width!==1440;
      const ctx=await browser.newContext({viewport:{width,height:mobile?844:960},hasTouch:mobile,isMobile:mobile});
      const page=await ctx.newPage();page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message));
      const act=name=>page.locator(`[data-act="${name}"]`);
      const field=name=>page.locator(`[data-field="${name}"]`);
      const measure=async(name,v)=>{const input=field(name);await input.fill(String(v));await input.press('Tab');};
      const qty=async(s,n)=>{const el=page.getByLabel(s+' quantity',{exact:true});await el.fill(String(n));await el.press('Tab');};
      const overflow=()=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
      for(const long of [false,true]){
        await page.goto(origin+(long?'/?sleeves=long':'/'));
        await page.getByRole('heading',{name:long?'Heavyweight Long Sleeve T-Shirt':'Adult Heavyweight T-Shirt'}).waitFor();
        if(width===1440&&!long){
          const clean=()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true}));
          assert.equal(await page.evaluate(clean),true);
          await qty('Medium',3);
          assert.equal(await page.evaluate(clean),false);
          const prompt=page.waitForEvent('dialog').then(async dialog=>{
            assert.equal(dialog.type(),'confirm');await dialog.dismiss();
          });
          await page.locator('#catalog-model').selectOption('6014');await prompt;
          assert.equal(await page.locator('#catalog-model').inputValue(),'C1717');
          await page.waitForFunction(clean);
          await page.locator('#catalog-model').selectOption('6014');
          await page.waitForURL('**/?product=6014');
          assert.equal(await page.locator('[data-qty=Medium]').inputValue(),'0');
          await page.locator('#catalog-model').selectOption('C1717');
          await page.waitForURL('**/?product=C1717');
          assert.equal(await page.locator('[data-qty=Medium]').inputValue(),'3');
          assert.equal(await page.evaluate(clean),true);
        }
        assert.equal(await overflow(),false);
        await page.locator('.thumb[data-value=Ivory]').click();
        assert.equal(await page.locator('.swatch[data-value=Ivory]').getAttribute('aria-pressed'),'true');
        await page.getByRole('button',{name:'About Puff',exact:true}).click();
        await page.getByRole('heading',{name:'About Puff'}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
        assert.equal(await page.locator('[data-act=method][data-value=dtf]').getAttribute('aria-pressed'),'true');
        assert.equal(await page.locator('[data-act=method][data-value=sublimation]').isDisabled(),true);
        await qty('Medium',8);await page.getByText('Add 2 more items to unlock 10% OFF!').waitFor();
        await act('customize').click();
        assert.equal(await page.locator('.layers').count(),0);assert.equal(await act('cart').isDisabled(),true);
        assert.equal(await page.locator('[data-act=area][data-value=pocket]').count(),0);
        assert.equal(await page.locator('[data-act=area][data-value$=cuff]').count(),long?2:0);
        await act('text').click();await field('text').fill('Cypress');await field('font').selectOption('Georgia');
        const chest=page.locator('[data-act=position][data-value="Left Chest"]');
        await chest.click();await measure('x',0);assert.equal(await chest.getAttribute('aria-pressed'),'false');
        await act('undo').click();assert.equal(await chest.getAttribute('aria-pressed'),'true');await act('center').click();
        await act('fullscreen').click();await page.locator('#size').selectOption('Large');
        assert.equal(await act('fullscreen').innerText(),'Exit Full Screen');await page.keyboard.press('Escape');
        assert.equal(await act('fullscreen').getAttribute('aria-pressed'),'false');
        assert.equal(await act('fullscreen').innerText(),'Full Screen');await page.locator('#size').selectOption('Medium');
        const inch=await field('w').inputValue();await act('zoomIn').click();assert.equal(await field('w').inputValue(),inch);await act('zoomOut').click();
        await measure('rotation',12);await page.locator('[data-act=area][data-value=back]').click();
        assert.equal(await field('text').count(),0);await page.locator('[data-act=area][data-value=front]').click();
        assert.equal(await field('text').inputValue(),'Cypress');await measure('rotation',0);
        if(mobile){
          await page.locator('.selected-box').waitFor();
          await page.locator('.stage').scrollIntoViewIfNeeded();const rect=await page.locator('.selected-box').boundingBox();
          const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
          const cdp=await ctx.newCDPSession(page);
          await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
          await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+8,y:y+5}]});
          await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
          await page.waitForFunction(()=>Number(document.querySelector('[data-field=x]').value)!==0);
          await act('center').click();
        }
        if(screenshots&&!long){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(screenshots,'studio-'+width+'.png')});}
        assert.equal(await overflow(),false);
        await qty('Large',2);await qty('Large',0);await page.getByText('Bulk Discount (5%)',{exact:true}).waitFor();
        await qty('Large',2);await page.getByText('Bulk Discount (10%)',{exact:true}).waitFor();
        assert.equal(await page.locator('[data-total]').innerText(),'$135.00');
        await act('back').click();assert.equal(await page.locator('[data-total]').innerText(),'$135.00');
        if(screenshots&&!long){await page.screenshot({path:path.join(screenshots,'product-'+width+'.png')});}
        await act('customize').click();await page.locator('#approve').check();await measure('w',5);
        assert.equal(await page.locator('#approve').isChecked(),false);
        if(long||mobile){await page.locator('#approve').check();await act('cart').click();await page.getByRole('heading',{name:'Cart',exact:true}).waitFor({timeout:15000}).catch(async e=>{throw Error(e.message+' Status: '+await page.locator('#message').textContent());});continue;}
        // Real upload with an enclosed white detail and an edge-connected white background.
        await act('delete').click();
        const png=Buffer.from(await page.evaluate(()=>{
          const c=document.createElement('canvas');c.width=600;c.height=300;const g=c.getContext('2d');
          g.fillStyle='white';g.fillRect(0,0,600,300);g.fillStyle='#175636';g.fillRect(30,30,540,240);g.fillStyle='white';g.fillRect(130,100,60,40);return c.toDataURL().split(',')[1];
        }),'base64');
        await page.locator('[data-file=add]').setInputFiles({name:'art.png',mimeType:'image/png',buffer:png});
        await measure('w',4);await page.getByText('Quality Warning / Review Required · 150 × 150 PPI').waitFor();
        await act('background').click();await page.getByText('Use transparent version').click();
        await act('restore').click();assert.equal(await act('restore').count(),0);await act('undo').click();await act('restore').waitFor();
        await page.locator('#shared').uncheck();await page.locator('[data-act=editSize][data-value=Large]').click();assert.equal(await page.locator('#size').inputValue(),'Large');await measure('w',6);
        await qty('3XL',1);await page.locator('#size').selectOption('3XL');assert.equal(await field('w').inputValue(),'6');
        await measure('w',3);await qty('3XL',0);await page.locator('#size').selectOption('Large');
        await qty('3XL',1);await page.locator('[data-act=editSize][data-value="3XL"]').click();assert.equal(await field('w').inputValue(),'3');
        await qty('3XL',0);await page.locator('#size').selectOption('Large');
        await page.getByText(/Low Resolution.*100 × 100 PPI/).waitFor();await act('save').click();
        await page.getByText('Design saved on this device.').waitFor();await page.reload();
        assert.equal(await field('w').inputValue(),'6');
        await page.locator('#size').selectOption('Medium');assert.equal(await field('w').inputValue(),'4');
        await measure('w',40);assert.equal(await page.locator('#approve').isDisabled(),true);
        await act('undo').click();await page.locator('#approve').check();await act('cart').click();
        await page.getByRole('heading',{name:'Cart',exact:true}).waitFor({timeout:15000}).catch(async e=>{throw Error(e.message+' Status: '+await page.locator('#message').textContent());});
        const links=page.getByRole('link',{name:'Production PNG'});assert.equal(await links.count(),2);
        for(const [i,w] of [1200,1800].entries()){
          const file=await links.nth(i).evaluate(async a=>{
            const blob=await (await fetch(a.href)).blob(),bitmap=await createImageBitmap(blob),c=document.createElement('canvas');
            c.width=bitmap.width;c.height=bitmap.height;const g=c.getContext('2d');g.drawImage(bitmap,0,0);
            const data=new Uint8Array(await blob.arrayBuffer()),view=new DataView(data.buffer);let density;
            for(let off=8;off+12<=data.length;off+=12+view.getUint32(off)){if(view.getUint32(off+4)===0x70485973)density=view.getUint32(off+8);}
            return [c.width,c.height,g.getImageData(0,0,1,1).data[3],Array.from(g.getImageData(c.width/4,c.height*.4,1,1).data),density];
          });
          assert.deepEqual(file,[w,w/2,0,[255,255,255,255],11811]);
        }
        console.log('PASS transparency, enclosed white, 300 DPI and independent 4/6-inch production files');
        await act('return').click();await act('back').click();await page.locator('[data-act=method][data-value=embroidery]').click();
        await act('customize').click();await page.locator('#approve').check();await act('cart').click();await page.getByRole('heading',{name:'Cart',exact:true}).waitFor({timeout:15000}).catch(async e=>{throw Error(e.message+' Status: '+await page.locator('#message').textContent());});
        assert.equal(await page.locator('article').last().getByText('Production PNG').count(),0);
        assert.equal(await page.locator('article').last().getByText('Garment proof').count(),2);
      }
      if(width===1440){
        const admin=await ctx.newPage();
        await admin.goto(origin+'/operator');
        await admin.locator('#font-file').setInputFiles(path.join(__dirname,'cypress-theme-pilot/assets/Whisper-Regular.ttf'));
        await admin.getByText('Font added.',{exact:true}).waitFor();
        await admin.locator('[name=guidance]').fill('Local studio requirement');
        await admin.locator('#stock-color').selectOption('Pepper');
        await admin.getByLabel('Medium stock',{exact:true}).fill('0');
        await admin.getByLabel('Extra charge for Pepper ($)',{exact:true}).fill('2.35');
        await admin.locator('#add-tier').click();await admin.locator('[data-remove-tier]').last().click();
        await admin.getByRole('button',{name:'Save garment settings'}).click();await admin.getByText('Garment settings saved.').waitFor();
        await admin.reload();await admin.locator("#stock-color").selectOption("Pepper");
        assert.equal(await admin.getByLabel("Extra charge for Pepper ($)",{exact:true}).inputValue(),"2.35");
        assert.equal(await admin.getByLabel("Medium stock",{exact:true}).inputValue(),"0");
        const otherVisitor=await browser.newContext();
        try{
          const other=await otherVisitor.newPage();
          await other.goto(origin+'/operator');
          assert.notEqual(await other.locator('[name=guidance]').inputValue(),'Local studio requirement');
          assert.equal(await other.getByRole('button',{name:'Remove font'}).count(),0);
          const base=other.locator('[name=baseCents]'),method=other.locator('#method-admin');
          const originalPrice=await base.inputValue();
          await base.fill('');await method.selectOption('embroidery');await other.getByText('Check the highlighted setting.').waitFor();
          assert.equal(await method.inputValue(),'dtf');await other.reload();assert.equal(await base.inputValue(),originalPrice);
          await base.fill('0');await method.selectOption('embroidery');
          await other.locator('[name=tier-percent]').nth(1).fill('0');
          const saveSettings=other.getByRole('button',{name:'Save garment settings'});
          await saveSettings.click();await other.getByText('Garment settings saved.').waitFor();await other.reload();
          assert.equal(await base.inputValue(),'0.00');
          const shop=await otherVisitor.newPage();await shop.goto(origin);
          await shop.locator('.thumb[data-value=Ivory]').click();
          await shop.locator('[data-qty=Medium]').fill('1');await shop.getByText('Add 9 more items to unlock 10% OFF!').waitFor();await shop.locator('[data-act=customize]').click();
          const action=n=>shop.locator('[data-act="'+n+'"]');
          await action('text').click();await shop.locator('[data-act=area][data-value=back]').click();
          await action('text').click();await action('save').click();await shop.getByText('Design saved on this device.').waitFor();
          await other.locator('[name=area][value=front]').uncheck();await saveSettings.click();
          await other.getByText('Garment settings saved.').waitFor();await shop.reload();
          assert.ok(await shop.locator('#approve').isDisabled());
          const front=shop.locator('[data-act=area][data-value=front]');
          await front.click();await shop.getByRole('heading',{name:'Placement disabled'}).waitFor();
          await action('clearPending').click();await action('undo').click();await front.click();
          await action('clearPending').click();await shop.locator('[data-act=area][data-value=back]').click();
          assert.equal(await shop.locator('[data-field=text]').inputValue(),'Your text');
          await shop.locator('#approve').check();await action('cart').click();await shop.getByRole('heading',{name:'Cart',exact:true}).waitFor();
        }finally{await otherVisitor.close();}
        await page.goto(origin); // Resume the most recent design and select DTF guidance.
        await page.locator('[data-act=method][data-value=dtf]').click();
        await page.locator('summary').filter({hasText:/^Artwork Requirements$/}).click();
        await page.getByText('Local studio requirement',{exact:true}).waitFor().catch(async error=>{
          const state=await page.evaluate(async()=>({text:document.querySelector('main').innerText.slice(0,1800),config:(await (await fetch('/studio-api/C1717/catalog')).json()).config.methods.dtf.guidance,status:document.querySelector('#message').textContent}));
          throw Error(error.message+JSON.stringify(state));
        });
        await page.locator('.swatch[data-value=Pepper]').click();
        await page.getByText('Out of stock',{exact:true}).waitFor();assert.equal(await page.locator('#approve').isDisabled(),true);
        await page.locator('[data-qty=Medium]').fill('0');assert.ok(await page.locator('[data-qty=Medium]').isDisabled());
        await page.locator('.swatch[data-value=Ivory]').click();await qty('Medium',8);assert.equal(await page.locator('#approve').isDisabled(),false);
        await act('text').click();await field('text').fill('Custom type');
        const font=await field('font').getByRole('option',{name:'Whisper-Regular',exact:true}).getAttribute('value');
        await field('font').selectOption(font);await act('save').click();await page.getByText('Design saved on this device.').waitFor();
        await admin.getByRole('button',{name:'Remove font'}).click();await admin.getByText('Font removed from the library.').waitFor();
        await admin.close();await page.bringToFront();await page.reload();await page.locator('.selected-box').waitFor();assert.equal(await field('font').inputValue(),font);
        assert.ok(await page.evaluate(f=>document.fonts.check('24px "'+f+'"'),font));
        const forcedFailure=async route=>{
          const request=route.request().postDataJSON();request.total=1;
          await route.continue({postData:JSON.stringify(request)});
        };
        await page.route('**/studio-api/C1717/order',forcedFailure,{times:1});
        await page.locator('#approve').check();await act('cart').click();await page.getByText('Pricing changed. Reload and review the order.').waitFor();
        await page.locator('#approve').check();await act('cart').click();await page.getByRole('heading',{name:'Cart',exact:true}).waitFor({timeout:15000}).catch(async e=>{throw Error(e.message+' Status: '+await page.locator('#message').textContent());});
        console.log('PASS operator settings and custom font retained through library removal, reload and export');
      }
      console.log('PASS both products at '+width+'px');await ctx.close();
    }
    assert.deepEqual(errors,[]);
  }finally{if(browser)await browser.close();server.kill();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
