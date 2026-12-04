const assert=require('node:assert/strict');
const path=require('node:path');

module.exports=async function checkGarmentTransfer(browser,origin,out){
  for(const width of [1440,360]){
    const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width===360});
    try{
      const page=await ctx.newPage();page.setDefaultTimeout(6000);
      const act=name=>page.locator('[data-act="'+name+'"]');
      const field=name=>page.locator('[data-field="'+name+'"]');
      const picker=page.getByLabel('Product',{exact:true});
      const switchTo=id=>picker.selectOption(id);
      const arrive=async id=>{
        await page.waitForURL('**/?product='+id);
        await page.getByRole('heading',{name:'Design Studio',exact:true}).waitFor();
        assert.equal(await picker.inputValue(),id);
      };
      const area=name=>page.locator('[data-act=area][data-value="'+name+'"]').click();
      const input=async(key,value)=>{await field(key).fill(String(value));await field(key).press('Tab');};
      const draft=id=>page.evaluate(async id=>{
        const {record}=await import('/studio/media.mjs');
        const {design,assets}=await record('design-'+id);
        const files={};
        for(const [key,v] of Object.entries(assets))
          files[key]={name:v.name,bytes:Array.from(new Uint8Array(await v.blob.arrayBuffer()))};
        return {design,files};
      },id);
      await page.goto(origin+'/?product=C1717');
      await page.locator('[data-qty=Medium]').fill('1');await act('customize').click();
      const art=await page.evaluate(()=>{
        const c=document.createElement('canvas');c.width=200;c.height=100;
        c.getContext('2d').fillRect(0,0,200,100);return c.toDataURL().split(',')[1];
      });
      await page.locator('[data-file=add]').setInputFiles({name:'rectangle.png',mimeType:'image/png',buffer:Buffer.from(art,'base64')});
      await input('w',4);await input('x',0.75);await input('y',-0.5);await input('rotation',10);
      await act('text').click();await field('font').selectOption('Whisper');
      await field('text').fill('Studio transfer');await input('w',3);await input('rotation',8);
      if(width===1440){
        await page.locator('[data-qty=Large]').fill('2');
        await page.locator('#shared').uncheck();
        await page.getByRole('radio',{name:'L',exact:true}).click();
        await field('text').fill('Large only');
        await page.getByRole('radio',{name:'M',exact:true}).click();
      }
      await page.locator('#approve').check();
      if(out&&width===1440){
        await picker.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'in-studio-selector.png')});
      }
      await switchTo('6014');await arrive('6014');
      const source=await draft('C1717'),target=await draft('6014');
      assert.notEqual(target.design.id,source.design.id);
      assert.deepEqual({...target.design,id:source.design.id,revision:source.design.revision},source.design);
      assert.deepEqual(target.files,source.files);
      assert.equal(await page.locator('#approve').isChecked(),false);
      assert.equal(await page.locator('#size').count(),1);
      await page.reload();await arrive('6014');
      assert.equal(await field('font').inputValue(),'Whisper');
      await field('text').fill('Long sleeve only');
      await act('save').click();await page.getByText('Design saved on this device.').waitFor();
      const edited=await draft('6014');
      await area('left-cuff');await page.getByRole('heading',{name:'Waiting for photo'}).waitFor();
      await switchTo('C1717');
      const modal=page.getByRole('dialog');
      await modal.getByText(/Left Cuff is unavailable/).waitFor();
      await modal.getByRole('button',{name:'Cancel'}).click();
      assert.equal(await picker.inputValue(),'6014');
      assert.deepEqual(await draft('C1717'),source);assert.deepEqual(await draft('6014'),edited);
      await switchTo('C1717');await modal.getByRole('button',{name:'Open saved C1717 design'}).click();
      await arrive('C1717');assert.equal(await field('text').inputValue(),'Studio transfer');
      const stale=await ctx.newPage();
      await stale.goto(origin+'/?product=6014');
      await stale.locator('[data-act=area][data-value=front]').click();
      await stale.locator('[data-field=text]').waitFor();
      await field('text').fill('Replacement');
      await switchTo('6014');
      if(out&&width===360)await modal.screenshot({path:path.join(out,'existing-draft-choice.png')});
      await modal.getByRole('button',{name:'Replace 6014 draft with current design'}).click();
      await arrive('6014');assert.equal(await field('text').inputValue(),'Replacement');
      assert.notEqual((await draft('6014')).design.id,edited.design.id);
      await stale.locator('[data-field=text]').fill('Edit on the old draft');
      await stale.getByText(/Autosave failed.*saved draft changed in another tab/).waitFor();
      await stale.close();
      await page.reload();await arrive('6014');assert.equal(await field('text').inputValue(),'Replacement');
      if(width===1440){
        await page.locator('#size').selectOption('Large');assert.equal(await field('text').inputValue(),'Large only');
        await switchTo('Q800');await modal.getByText(/Size M with a quantity or individual artwork is unavailable/).waitFor();
        await modal.getByRole('button',{name:'Cancel'}).click();
      }
      const admin=await ctx.newPage();await admin.goto(origin+'/operator?product=C1717');
      await admin.locator('[name=area][value=front]').uncheck();
      await admin.getByRole('button',{name:'Save garment settings'}).click();
      await admin.getByText('Garment settings saved.').waitFor();
      await switchTo('C1717');await modal.getByText(/Front artwork has no enabled photographed placement/).waitFor();
      assert.equal(await modal.getByRole('button',{name:/Replace/}).count(),0);
      await modal.getByRole('button',{name:'Cancel'}).click();
      assert.equal(await page.evaluate(async()=>((await (await import('/studio/media.mjs')).record('cart'))??[]).length),0);
      console.log('PASS in-studio garment transfer, original files, edit after reload, open/replace/cancel and placement conflict at '+width+'px');
    }finally{await ctx.close();}
  }
};
