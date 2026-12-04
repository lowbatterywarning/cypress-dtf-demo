const assert=require('node:assert/strict');
const path=require('node:path');

module.exports=async function checkOperatorRecommendations(browser,origin,out){
  const context=await browser.newContext({viewport:{width:1440,height:1400}});
  try{
    const admin=await context.newPage(), shop=await context.newPage();
    await admin.goto(origin+'/operator?product=C1717');
    const save=async()=>{
      const accepted=admin.waitForResponse(r=>r.url().endsWith('/C1717/settings'));
      await admin.getByRole('button',{name:'Save garment settings'}).click();
      assert.equal((await accepted).status(),200);
      await admin.waitForFunction(()=>!document.querySelector('#app').inert);
    };
    const settings=()=>admin.evaluate(async()=>{
      const {record}=await import('/studio/media.mjs');
      return record('settings-C1717');
    });
    // A garment settings record with an unrelated override and no recommendation field.
    const guidance=admin.locator('[name=guidance]');
    await guidance.fill('Keep this operator guidance.');await save();
    const old=await settings();
    assert.equal(old.recommendedPrintSizes,undefined);
    await admin.reload();
    const small=admin.getByRole('spinbutton',{name:'S Full front/back width',exact:true});
    const height=admin.getByRole('spinbutton',{name:'3XL Full front/back height (optional)',exact:true});
    assert.equal(await small.inputValue(),'10.25');
    assert.equal(await height.inputValue(),'13');
    assert.equal(await guidance.inputValue(),'Keep this operator guidance.');
    await shop.goto(origin+'/?product=C1717');
    await shop.locator('[data-act=customize]').click();
    await shop.locator('[data-act=text]').click();
    const width=shop.locator('[data-field=w]');
    await width.fill('10');await width.press('Tab');
    await shop.locator('[data-act=save]').click();
    await shop.getByText('Design saved on this device.').waitFor();
    const row=size=>shop.locator('.print-sizes tr').filter({has:shop.getByRole('radio',{name:size,exact:true})});
    const customer=async(smallWidth,largeFull)=>{
      await shop.reload();
      assert.equal(await row('S').locator('td').first().innerText(),smallWidth);
      assert.equal(await row('3XL').locator('td').first().innerText(),largeFull);
      assert.equal(await width.inputValue(),'10');
    };
    await customer('10.25','13 × 13');
    await small.fill('10.5');await save();
    const {recommendedPrintSizes,...rest}=await settings();
    assert.equal(recommendedPrintSizes.Small.fullWidth,10.5);assert.deepEqual(rest,old);
    await admin.reload();assert.equal(await small.inputValue(),'10.5');
    await customer('10.5','13 × 13');
    await row('S').getByRole('radio').click();
    if(out){
      await admin.locator('#recommendations').screenshot({path:path.join(out,'operator-recommendations.png')});
      await shop.locator('.print-sizes').screenshot({path:path.join(out,'customer-recommendations.png')});
    }
    await small.fill('0');await admin.getByRole('button',{name:'Save garment settings'}).click();
    await admin.getByText('Enter a positive Full front/back width for S.').waitFor();
    await admin.reload();assert.equal(await small.inputValue(),'10.5');
    await small.fill('');await height.fill('');await save();await customer('10.25','13');
    await admin.getByRole('button',{name:'Restore catalog recommendations'}).click();
    await save();await customer('10.25','13 × 13');assert.deepEqual(await settings(),old);
    await admin.goto(origin+'/operator?product=6014');
    await admin.getByRole('heading',{name:'Studio settings'}).waitFor();
    assert.equal(await admin.locator('#recommendations').count(),0);
    console.log('PASS recommendation overrides, older browser settings, saved design width, validation and catalog reset');
  }finally{await context.close();}
};
