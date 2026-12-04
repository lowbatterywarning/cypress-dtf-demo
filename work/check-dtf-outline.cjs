const assert=require('node:assert/strict');
const path=require('node:path');

module.exports=async function checkDtfOutline(browser,origin,out){
  const page=await browser.newPage({viewport:{width:1440,height:960}});
  try{
    const act=name=>page.locator('[data-act="'+name+'"]');
    const field=name=>page.locator('[data-field="'+name+'"]');
    const set=async(key,value)=>{await field(key).fill(String(value));await field(key).press('Tab');};
    // Overlay is recreated only after the latest proof has painted.
    const canvas=async()=>{
      await page.locator('.selected-box').waitFor();
      return page.locator('.stage canvas').evaluate(c=>c.toDataURL());
    };
    const method=id=>page.locator('[data-act=method][data-value="'+id+'"]').click();
    await page.goto(origin+'/?product=C1717');
    await page.locator('[data-qty=Medium]').fill('1');await act('customize').click();
    await act('text').click();await field('text').fill('CYPRESS');
    assert.equal(await field('outlineEnabled').isChecked(),false);
    assert.equal(await field('outlinePt').count(),0);
    await set('w',7.5);await field('color').fill('#fff1bf');
    await set('x',1.25);assert.equal(await page.locator('#approve').isEnabled(),true);
    await field('outlineEnabled').check();await set('outlinePt',5.76);
    await field('outlineColor').fill('#ec503d');
    assert.equal(await page.locator('#approve').isEnabled(),false);
    await field('outlineEnabled').uncheck();assert.equal(await page.locator('#approve').isEnabled(),true);
    await act('undo').click();assert.equal(await field('outlinePt').inputValue(),'5.76');
    await act('redo').click();assert.equal(await field('outlinePt').count(),0);
    await field('outlineEnabled').check();await set('x',0);
    await act('text').click();assert.equal(await field('outlineEnabled').isChecked(),false);
    await act('delete').click();assert.equal(await field('outlineEnabled').isChecked(),true);
    await set('rotation',-8);
    await set('x',1.12);assert.equal(await page.locator('#approve').isEnabled(),false);
    await field('outlineEnabled').uncheck();assert.equal(await page.locator('#approve').isEnabled(),true);
    await field('outlineEnabled').check();await set('x',0);
    const outlined=await canvas();
    await field('outlineEnabled').uncheck();const plain=await canvas();assert.notEqual(plain,outlined);
    await field('outlineEnabled').check();await method('embroidery');
    assert.equal(await field('outlineEnabled').count(),0);
    await page.getByText('Outline saved for DTF. This method uses the fill only.').waitFor();
    assert.equal(await canvas(),plain);await method('dtf');assert.equal(await canvas(),outlined);
    await act('zoomIn').click();assert.equal(await canvas(),outlined);await act('zoomOut').click();
    if(out)await page.locator('.mock .viewport').screenshot({path:path.join(out,'outline-desktop.png')});
    await page.setViewportSize({width:360,height:800});assert.equal(await canvas(),outlined);
    if(out){
      for(let i=0;i<6;i++)await act('zoomIn').click();
      await page.locator('.selected-box').scrollIntoViewIfNeeded();
      await page.locator('.mock .viewport').screenshot({path:path.join(out,'outline-mobile.png')});
      await field('outlinePt').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'outline-mobile-controls.png')});
    }
    await act('save').click();await page.getByText('Design saved on this device.').waitFor();
    await page.reload();assert.equal(await canvas(),outlined);
    await page.getByLabel('Product',{exact:true}).selectOption('6014');await page.waitForURL('**/?product=6014');
    await page.reload();
    for(const [key,value] of Object.entries({text:'CYPRESS',font:'Poppins',color:'#fff1bf',outlineColor:'#ec503d',outlinePt:'5.76',rotation:'-8'}))
      assert.equal(await field(key).inputValue(),value);
    assert.equal(await field('outlineEnabled').isChecked(),true);
    const preview=await canvas();
    await page.locator('#approve').check();await act('cart').click();
    const link=name=>page.getByRole('link',{name,exact:true});
    const proof=await link('Garment proof').evaluate(async a=>{
      const img=await createImageBitmap(await (await fetch(a.href)).blob());
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      c.getContext('2d').drawImage(img,0,0);return c.toDataURL();
    });
    assert.equal(proof,preview);
    const metadata=await link('Download order details').evaluate(async a=>(await fetch(a.href)).json());
    const layer=metadata.lines[0].areas[0].placement[0];
    assert.equal(layer.outlineEnabled,true);assert.equal(layer.outlinePt,5.76);assert.equal(layer.outlineColor,'#ec503d');
    if(out){
      const downloading=page.waitForEvent('download');await link('Production PNG').click();
      await (await downloading).saveAs(path.join(out,'cypress-outline-300dpi.png'));
    }
    const result=await link('Production PNG').evaluate(async(a,layer)=>{
      const {bounds}=await import('/studio/rules.mjs'),{drawLayer,production}=await import('/studio/media.mjs');
      const blob=await (await fetch(a.href)).blob(),bytes=new DataView(await blob.arrayBuffer());
      let density;
      for(let i=8;i+12<=bytes.byteLength;i+=bytes.getUint32(i)+12)
        if(bytes.getUint32(i+4)===0x70485973)density=[bytes.getUint32(i+8),bytes.getUint32(i+12),bytes.getUint8(i+16)];
      const checks=[];
      for(const rotation of [layer.rotation,0]){
        const l={...layer,rotation},b=bounds([l],'dtf');
        const img=await createImageBitmap(rotation?blob:await production([l],{}));
        // Render a generous margin around the same artwork. Any ink there
        // would have been clipped by the actual production crop.
        const c=document.createElement('canvas');c.width=img.width+80;c.height=img.height+80;
        const g=c.getContext('2d');g.translate(40,40);g.scale(300,300);g.translate(-b.left,-b.top);
        await drawLayer(g,l,{},'dtf');
        const pixels=g.getImageData(0,0,c.width,c.height).data;
        let outside=0;
        for(let i=3;i<pixels.length;i+=4){
          const x=(i>>>2)%c.width,y=Math.floor((i>>>2)/c.width);
          if(pixels[i]&&(x<40||y<40||x>=40+img.width||y>=40+img.height))outside++;
        }
        g.resetTransform();g.clearRect(0,0,c.width,c.height);g.drawImage(img,0,0);
        const actual=g.getImageData(0,0,img.width,img.height).data;
        let stroke=0,fill=0,transparent=0;
        for(let i=0;i<actual.length;i+=4){
          if(!actual[i+3])transparent++;
          if(actual[i]===236&&actual[i+1]===80&&actual[i+2]===61)stroke++;
          if(actual[i]===255&&actual[i+1]===241&&actual[i+2]===191)fill++;
        }
        // A 5.76 pt border on a vertical stem is 24 pixels at 300 DPI.
        // Count horizontal scans from clear background through the border to fill.
        let stemScans=0;
        if(!rotation){
          for(let y=0;y<img.height;y++){
            for(let x=1;x<img.width-26;x++){
              const i=(y*img.width+x)*4;
              if(actual[i-1]!==0||!actual[i+3])continue;
              const border=i+12*4,inner=i+25*4;
              if(actual[border]===236&&actual[border+1]===80&&actual[inner]===255&&actual[inner+1]===241&&
                 actual[i+22*4]===236)stemScans++;
            }
          }
        }
        checks.push({outside,stroke,fill,transparent,stemScans});
      }
      return {checks,density};
    },layer);
    assert.deepEqual(result.density,[11811,11811,1]);
    assert.ok(result.checks[1].stemScans>20,'physical border thickness on unrotated stems');
    for(const check of result.checks){
      assert.equal(check.outside,0);assert.ok(check.stroke>1000&&check.fill>1000&&check.transparent>1000);
    }
    console.log('PASS DTF outline editing, rotated bounds, transfer, proof and unclipped transparent 300 DPI output');
  }finally{await page.close();}
};
