const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');
const checkFrontScale = require('./check-c1717-front-scale.cjs');
const checkOperatorRecommendations = require('./check-operator-recommendations.cjs');
const checkGarmentTransfer = require('./check-garment-transfer.cjs');
const checkDtfOutline = require('./check-dtf-outline.cjs');

async function main() {
  const preview = spawn(process.execPath,[path.join(__dirname,'test-cypress-pilot.mjs'),'--preview'],{
    windowsHide:true, env:{...process.env,CYPRESS_PREVIEW_PORT:'0'}, stdio:['ignore','pipe','inherit']
  });
  let browser;
  try {
    const origin=await new Promise((resolve,reject)=>{
      preview.stdout.once('data',chunk=>resolve(String(chunk).trim()));
      preview.once('exit',code=>reject(Error('Preview exited '+code)));
    });
    const out=process.env.CYPRESS_SAMPLE_DIR;
    if(out)await fs.mkdir(out,{recursive:true});
    browser=await chromium.launch({executablePath:process.env.CYPRESS_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-gpu']});
    await checkFrontScale(browser,origin);
    await checkOperatorRecommendations(browser,origin,out);
    await checkGarmentTransfer(browser,origin,out);
    await checkDtfOutline(browser,origin,out);
    await checkDtfOutline(browser,origin,out,true);
    const errors=[];
    for(const width of [1440,768,390]) {
      const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<1000});
      const page=await context.newPage();
      page.on('pageerror',err=>errors.push(err.message));page.setDefaultTimeout(6000);
      for(const model of ['C1717','6014','18000','18500','Q800','112FP','6886']){
        if(width===1440&&['C1717','6014','18000','18500'].includes(model)){
          await page.goto(origin+'/operator?product='+model);
          for(const side of ['left','right']){
            const placements=[['sleeve',model==='C1717'?[4,4]:[3.15,15.75]]];
            if(model==='6014')placements.push(['cuff',[2.5,1.5]]);
            for(const [area,dims] of placements){
              for(const [i,key] of ['width','height'].entries()){
                const field=page.locator('[name="'+key+'-'+side+'-'+area+'"]');
                assert.equal(await field.inputValue(),String(dims[i]));
                assert.equal(await field.getAttribute('placeholder'),String(dims[i]));
              }
            }
          }
          const field=page.locator('[name="width-left-sleeve"]');
          for(const value of ['1','']){
            await field.fill(value);await page.getByRole('button',{name:'Save garment settings'}).click();
            await page.getByText('Garment settings saved.').waitFor();await page.reload();
            assert.equal(await field.inputValue(),value||await field.getAttribute('placeholder'));
          }
        }
        await page.goto(origin+'/?product='+model);
        const act=id=>page.locator('[data-act="'+id+'"]');
        const catalog=(await (await fetch(origin+'/studio-api/'+model+'/catalog')).json()).catalog;
        if(width===1440){
          const urls=new Set(Object.values(catalog.colors).flatMap(views=>Object.values(views).flatMap(v=>[v.image,v.modelView?.image].filter(Boolean))));
          for(const url of urls){
            const r=await fetch(origin+url);assert.equal(r.status,200,url);assert.match(r.headers.get('content-type'),/^image\/jpeg/,url);const bytes=await r.arrayBuffer();
            if(url.startsWith('/revision-photos/')){
              const digest=require('node:crypto').createHash('sha256').update(Buffer.from(bytes)).digest('hex');
              assert.ok(url.endsWith('.'+digest+'.jpg'),url);
              assert.match(r.headers.get('cache-control'),/immutable/);
            }
          }
        }
        assert.equal(await page.locator('#catalog-model').inputValue(),model);
        async function checkColorToggle(){
          const swatches=page.locator('.swatch');
          const visible=await swatches.count();
          const toggle=act('colors');
          if(visible===catalog.palette.length){
            assert.equal(await toggle.count(),0,model+' already shows every color');
          }else{
            assert.equal(await toggle.innerText(),'Show all colors');
            await toggle.click();
            assert.equal(await swatches.count(),catalog.palette.length);
            assert.equal(await toggle.innerText(),'Show fewer colors');
            await toggle.click();
            assert.equal(await swatches.count(),visible);
          }
        }
        await checkColorToggle();
        const qty=page.locator('[data-qty]').first();await qty.fill('1');await qty.press('Tab');
        await act('customize').click();
        await checkColorToggle();
        assert.ok((await page.locator('.title small').innerText()).includes(catalog.title));
        if(model==='6886'){
          const white=page.locator('.swatch[data-value="White / Graphite"]');
          await white.click();await page.locator('.swatch').first().click();await white.click();
          assert.equal(await white.getAttribute('aria-pressed'),'true');
        }
        if(model==='112FP'){
          await page.locator('.swatch[data-value=White]').click();
          assert.deepEqual(await page.locator('.area img').first().evaluate(async im=>{await im.decode();return [im.naturalWidth,im.naturalHeight];}),[640,800]);
        }
        const colors=page.locator('.swatch');
        const fleece=['18000','18500'].includes(model);
        if(fleece){
          assert.equal(catalog.palette.length,model==='18000'?38:47);
          await act('colors').click();
          assert.equal(await colors.count(),catalog.palette.length);
          for(const swatch of catalog.palette){
            const views=catalog.colors[swatch.name];
            assert.match(swatch.hex,/^#[0-9a-f]{6}$/i);
            assert.match(views.front.source,/flatfront/i);
            assert.match(views.back.source,/flatback/i);
            for(const sleeve of ['left-sleeve','right-sleeve'])assert.equal(views[sleeve],undefined);
          }
        }
        for(const idx of fleece?[catalog.palette.length-1,0]:[1,0]){
          await colors.nth(idx).click();
          const name=await colors.nth(idx).getAttribute('data-value');
          for(const key of catalog.expected.filter(k=>!catalog.colors[name][k])){
            await page.locator('[data-act=area][data-value="'+key+'"]').click();
            await page.getByRole('heading',{name:'Waiting for photo'}).waitFor();
            assert.equal(await page.locator('.stage canvas,[data-file=add],.boundary').count(),0);
            if(key.endsWith('sleeve')||key.endsWith('cuff')){
              const dimensions=key.endsWith('cuff')?[2.5,1.5]:model==='C1717'?[4,4]:[3.15,15.75];
              assert.deepEqual(catalog.printLimits[key],dimensions);
              assert.ok((await page.locator('.placement-reference figcaption').innerText()).includes(dimensions.join(' × ')+' in'));
              await page.locator('.placement-reference img').evaluate(img=>img.decode());
            }
          }
          for(const key of Object.keys(catalog.colors[name])){
            const view=page.locator('[data-act=area][data-value="'+key+'"]');
            assert.equal(await view.locator('img').getAttribute('src'),catalog.colors[name][key].image);
            await view.click();
            await page.waitForFunction(()=>document.querySelector('.stage canvas')?.width===800);
          }
        }
        await page.locator('[data-act=area][data-value=front]').click();
        // Switch again before the intermediate canvas finishes painting.
        await page.evaluate(async()=>{
          for(const index of [1,0,1,0]){
            document.querySelectorAll('.swatch')[index].click();
            await Promise.resolve();
          }
        });
        const finalColor=await page.locator('.swatch[aria-pressed=true]').getAttribute('data-value');
        assert.equal(finalColor,catalog.palette[0].name);
        await page.waitForFunction(async src=>{
          const canvas=document.querySelector('.stage canvas');
          if(canvas?.width!==800)return false;
          const photo=new Image();photo.src=src;await photo.decode();
          const ref=document.createElement('canvas');ref.width=canvas.width;ref.height=canvas.height;
          ref.getContext('2d').drawImage(photo,0,0,ref.width,ref.height);
          return ref.toDataURL()===canvas.toDataURL();
        },catalog.colors[finalColor].front.image);
        const sample=width===1440&&model==='18000';
        if(sample) {
          const buffer=Buffer.from(await page.evaluate(()=>{
            const c=document.createElement('canvas');c.width=900;c.height=300;
            const g=c.getContext('2d');g.fillStyle='#efb454';g.font='bold 112px Georgia';g.fillText('CYPRESS',35,192);
            return c.toDataURL().split(',')[1];
          }),'base64');
          await page.locator('[data-file=add]').setInputFiles({name:'sample-art.png',mimeType:'image/png',buffer});
          await page.locator('.selected-box').waitFor();
        }else{
          await act('text').click();
          await page.locator('[data-field=text]').fill('Cypress\nStudio');
          await page.locator('[data-field=tracking]').fill('0.12');
          await page.locator('[data-field=leading]').fill('1.4');
          const points=model==='112FP'?10:26;
          await page.locator('#font-points').fill(String(points));await page.locator('#font-points').press('Tab');
          assert.ok(Math.abs(Number(await page.locator('#font-points').inputValue())-points)<.1);
        }
        const modelButton=page.locator('[data-act=view][data-value=model]');
        const inches=await page.locator('[data-field=w]').inputValue();
        if(await modelButton.isEnabled()){
          await page.locator('.selected-box').waitFor();
          const canvas=page.locator('.stage canvas');
          const before=await canvas.evaluate(c=>c.toDataURL());
          await modelButton.click();await page.waitForFunction(()=>document.querySelector('.stage canvas').width===800);
          assert.notEqual(await canvas.evaluate(c=>c.toDataURL()),before);
          assert.equal(await page.locator('[data-field=w]').inputValue(),inches);
          await page.locator('[data-act=view][data-value=product]').click();
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),model+' overflow at '+width);
        assert.equal(await page.locator('#errors').innerText(),'',model+' '+await page.locator('#errors').innerText());
        await page.locator('#approve').check();
        await act('cart').click();await page.getByRole('heading',{name:'Cart',exact:true}).waitFor();
        if(out&&sample){
          const article=page.locator('article').last();
          for(const [label,name] of [['Original · sample-art.png','original.png'],['Garment proof','proof.png'],['Production PNG','production.png'],['Download order details','order.json']]){
            const download=page.waitForEvent('download');
            await article.getByRole('link',{name:label,exact:true}).click();
            await (await download).saveAs(path.join(out,name));
          }
        }
      }
      await context.close();console.log('PASS seven products, photo views and approved carts at '+width+'px');
    }
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();preview.kill();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
