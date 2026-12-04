const assert=require('node:assert/strict');

module.exports=async function checkFrontScale(browser,origin){
  const page=await browser.newPage({viewport:{width:1440,height:960}});
  try{
    await page.goto(origin+'/?product=C1717');
    await page.getByRole('button',{name:'Size chart',exact:true}).click();
    const chart=page.getByRole('dialog');
    await chart.getByText('Garment measurements in inches',{exact:true}).waitFor();
    const chartRows=await chart.locator('tr').evaluateAll(rows=>rows.map(row=>Array.from(row.cells,cell=>cell.textContent)));
    assert.deepEqual(chartRows,[
      ['Size','Laid-flat chest width','Body length'],
      ['S','18.25','26.6'],['M','20.25','28'],['L','22','29.4'],
      ['XL','24','30.75'],['2XL','26','31.6'],['3XL','27.75','32.5']
    ]);
    await chart.getByRole('button',{name:'Close'}).click();
    await page.locator('[data-act=customize]').click();
    const sizeRadio=value=>page.locator('[name="preview-size"][value="'+value+'"]');
    const chooser=page.getByRole('region',{name:'Recommended Print Sizes'});
    assert.equal(await page.locator('#size').count(),0);
    assert.deepEqual(await chooser.locator('tbody tr').evaluateAll(rows=>rows.map(row=>Array.from(row.cells,cell=>cell.textContent.trim()).join('\t'))),[
      'S\t10.25\t3.8\t3.8','M\t10.5\t3.8\t3.8','L\t10.75\t4\t4',
      'XL\t11\t4\t4','2XL\t12\t4.2\t4.2','3XL\t13 × 13\t4.5\t4.5'
    ]);
    await sizeRadio('Medium').focus();await page.keyboard.press('ArrowDown');
    assert.equal(await sizeRadio('Large').isChecked(),true);
    assert.equal(await sizeRadio('Large').evaluate(el=>el===document.activeElement),true);
    await page.locator('[data-act=area][data-value=left-sleeve]').click();
    await page.getByRole('heading',{name:'Waiting for photo'}).waitFor();
    await sizeRadio('3XL').click();await page.getByRole('heading',{name:'Waiting for photo'}).waitFor();
    assert.equal(await page.locator('#size').count(),0);
    await page.locator('[data-act=area][data-value=front]').click();
    assert.equal(await page.locator('[data-qty="3XL"]').inputValue(),'0');
    const png=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=500;c.height=100;
      const ctx=c.getContext('2d');ctx.fillStyle='#ff00ff';ctx.fillRect(0,0,500,100);
      return c.toDataURL().split(',')[1];
    });
    await page.locator('[data-file=add]').setInputFiles({name:'rectangle.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    const width=page.locator('[data-field=w]');
    await width.fill('10');await width.press('Tab');
    for(const [size,chest] of Object.entries({Small:18.25,Medium:20.25,Large:22,'X large':24,'2XL':26,'3XL':27.75})){
      await sizeRadio(size).click();
      await page.locator('.selected-box').waitFor();
      assert.equal(await width.inputValue(),'10');
      const measured=await page.locator('.stage canvas').evaluate(canvas=>{
        const {data}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
        let left=canvas.width,right=-1,top=canvas.height,bottom=-1;
        for(let i=0;i<data.length;i+=4){
          if(data[i]<210||data[i+1]>40||data[i+2]<210)continue;
          const x=i/4%canvas.width,y=Math.floor(i/4/canvas.width);
          left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        return {width:right-left+1,centerY:(top+bottom+1)/2};
      });
      // Independently measured Pepper torso: x=269..683 on its 930px source.
      const pxPerInch=800*(683-269)/930/chest;
      assert.ok(Math.abs(measured.width-10*pxPerInch)<=1,size+' artwork width: '+measured.width+'px');
      assert.ok(Math.abs((measured.centerY-.13*800)/pxPerInch-9)<.08,size+' collar offset');
    }
    await page.setViewportSize({width:390,height:844});
    const stage=await page.locator('.stage canvas').boundingBox(), artwork=await page.locator('.selected-box').boundingBox();
    assert.ok(Math.abs(artwork.width/(stage.width*414/930)-10/27.75)<.002);
    await page.locator('#shared').uncheck();
    await width.fill('8');await width.press('Tab');
    await sizeRadio('Small').click();assert.equal(await width.inputValue(),'10');
    await sizeRadio('3XL').click();assert.equal(await width.inputValue(),'8');
    console.log('PASS C1717 flat front widths and placement for six sizes, mobile scale and independent size edits');
  }finally{await page.close();}
};
