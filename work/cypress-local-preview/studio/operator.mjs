import {productUrl,operatorUrl} from './urls.mjs';
import {record,loadFont,builtins} from './media.mjs';
import {methodNames,areaNames,sizeLabel} from './rules.mjs';
export async function operator({app,catalog,config,defaultLimits,request,library,disabledFonts,esc,notify,model}){
  let method='dtf';
  const draft=structuredClone(config);draft.stock??={};
  const sizes=Object.keys(catalog.sizes), areas=Object.keys(draft.limits);
  let color=catalog.palette[0].name;
  const input=(key,label,value,type='text',attrs='')=>`<label class="field">${esc(label)}<input name="${esc(key)}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
  const number=(key,label,value,attrs='min="0" step="1" required')=>input(key,label,value,'number',attrs);
  const price=(key,label,cents)=>number(key,label+' ($)',((cents??0)/100).toFixed(2),'min="0" max="1000" step=".01" required');
  const recommendations=catalog.recommendedPrintSizes;
  const columns={fullWidth:'Full front/back width',fullHeight:'Full front/back height (optional)',chest:'Pocket/chest width',sleeve:'Sleeve width'};
  function recommendationFields(){
    if(!recommendations)return '';
    const rows=sizes.map(size=>{
      const row=(draft.recommendedPrintSizes??recommendations)[size];
      const cells=Object.entries(columns).map(([key,label])=>{
        const placeholder=key==='fullHeight'?'':recommendations[size][key];
        return `<td><input type="number" min="0" step="any" name="rec-${key}-${esc(size)}" aria-label="${esc(sizeLabel(size)+' '+label)}" value="${esc(row[key]??'')}" placeholder="${placeholder}"></td>`;
      });
      return `<tr><th scope="row">${esc(sizeLabel(size))}</th>${cells.join('')}</tr>`;
    });
    return `<section class="card controls" id="recommendations"><h2>Recommended Print Sizes</h2>
      <p>Customer guidance in inches. Maximum printable dimensions are set separately. Clear a width to use its catalog default. Leave height blank for a width-only recommendation.</p>
      <table><thead><tr><th scope="col">Size</th>${Object.values(columns).map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>
      <button type="button" id="reset-recommendations">Restore catalog recommendations</button></section>`;
  }
  function colorFields(){
    return price('color-price','Extra charge for '+color,draft.colorCents[color])+
      '<p>Leave stock blank to use the catalog quantity. Enter 0 for out of stock.</p><div class="fields">'+
      sizes.map(size=>number('stock-'+size,size+' stock',draft.stock[color]?.[size]??'','min="0" step="1" max="100000"')).join('')+'</div>';
  }
  function dimension(area,key,index){
    const limit=defaultLimits[area][index];
    return number(key+'-'+area,(index?'Height':'Width')+' (in)',draft.limits[area][index],
      `min=".001" max="${limit}" step="any" placeholder="${limit}"`);
  }
  function tierRow(t,i){
    const fixed=i===0?' readonly':'';
    return `<div class="fields discount-row">${number('tier-min','Minimum quantity',t.min,'min="1" required'+fixed)}${number('tier-percent','Discount (%)',t.percent,'min="0" max="100" step="any" required'+fixed)}${i?'<button type="button" data-remove-tier>Remove tier</button>':''}</div>`;
  }
  const textbox=(key,label,value)=>`<label class="field">${label}<textarea name="${key}" rows="3">${esc(value)}</textarea></label>`;
  function render(){
    const m=draft.methods[method];
    app.innerHTML=`<div class="operator"><div class="title"><h1>Studio settings</h1><a href="${esc(productUrl(model))}">Open product</a></div><p>Changes apply only to this browser. Refresh the product page after saving. · ${model} &nbsp; ${catalog.navigation.filter(p=>p.id!==model).map(p=>`<a href="${esc(operatorUrl(p.id))}">${esc(p.id)}</a>`).join(" · ")}</p>
    <form id="settings" class="stack"><section class="card controls"><h2>Print methods</h2><select aria-label="Print method settings" id="method-admin">${Object.entries(methodNames).map(([key,v])=>`<option value="${key}" ${method===key?'selected':''}>${v}</option>`).join('')}</select><label class="check"><input type="checkbox" name="enabled" ${m.enabled?'checked':''}>Offer this method</label>
    ${textbox('description','Method description, fabric restrictions and warnings',m.description)}${textbox('guidance','Short artwork requirements',m.guidance)}<details><summary>Approved colors</summary><p>${method==='sublimation'?'Select the eligible light colors.':'Leave all unchecked to allow every eligible color.'}</p><div class="row">${catalog.palette.map(({name})=>`<label><input type="checkbox" name="colors" value="${esc(name)}" ${m.colors.includes(name)?'checked':''}>${esc(name)}</label>`).join('')}</div></details>
    <div class="fields">${price('baseCents','Base garment price',m.baseCents)}${price('squareInchCents','Price per square inch',m.squareInchCents)}${number('highPpi','High quality PPI',m.highPpi,'min="1" required')}${number('lowPpi','Review threshold PPI',m.lowPpi,'min="1" required')}</div>
    <h3>Print charge by placement</h3><div class="fields">${areas.map(a=>price('charge-'+a,areaNames[a],m.charges[a])).join('')}</div>
    <label class="file">Upload example photo<input type="file" id="example" accept="image/png,image/jpeg,image/webp"></label> ${m.image?'<button type="button" id="clear-photo">Remove photo</button><img alt="Current method example" style="max-width:140px;display:block" src="'+esc(m.image)+'">':''}</section>
    <section class="card controls"><h2>Garment and pricing</h2>${number('polyester','Polyester content (%)',draft.polyester,'min="0" max="100" step="any" required')}
    <b>Print areas</b><div class="row">${Object.keys(draft.limits).map(a=>`<label><input type="checkbox" name="area" value="${a}" ${draft.areas.includes(a)?'checked':''}>${areaNames[a]}</label>`).join('')}</div>
    <h3>Maximum print dimensions</h3><p>Clear a measurement to use its default.</p>${areas.map(a=>`<div><strong>${esc(areaNames[a])}</strong> <small>${catalog.placementGuides?.[a]?.provisional?'Provisional default':'Default'} · ${defaultLimits[a].join(' × ')} in</small><div class="fields">${dimension(a,'width',0)}${dimension(a,'height',1)}</div></div>`).join('')}
    <h3>Extra charge by size</h3><div class="fields">${sizes.map(size=>price('size-'+size,size,draft.surcharges[size])).join('')}</div>
    <h3>Color pricing and stock</h3><label class="field">Garment color<select id="stock-color">${catalog.palette.map(({name})=>`<option ${name===color?'selected':''}>${esc(name)}</option>`).join('')}</select></label><div id="color-fields">${colorFields()}</div>
    <h3>Bulk discounts</h3><div id="tier-list">${draft.tiers.map(tierRow).join('')}</div><button type="button" id="add-tier">Add discount tier</button>
    ${textbox('guidelines','General artwork guidelines',draft.guidelines)}${textbox('notice','Important artwork notice',draft.notice)}${textbox('disclaimer','Mockup disclaimer',draft.disclaimer)}</section>
    ${recommendationFields()}<button class="primary" type="submit">Save garment settings</button></form>
    <section class="card controls"><h2>Studio fonts</h2><p>Available to designs on this browser. Saved designs keep their selected font.</p>
    <div class="row">${Object.keys(builtins).map(name=>`<label><input type="checkbox" data-builtin="${esc(name)}" ${disabledFonts.includes(name)?'':'checked'}>${esc(builtins[name])}</label>`).join('')}</div>
    <label class="file">Add TTF or OTF<input id="font-file" type="file" accept=".ttf,.otf"></label>${Object.values(library).map(f=>`<div class="row">${esc(f.name)} <button data-font-remove="${f.id}">Remove font</button></div>`).join('')}</section></div>`;
    app.setAttribute('aria-busy','false');
  }
  function collectColor(form){
    const cents=Math.round(Number(form.get('color-price'))*100);
    if(cents)draft.colorCents[color]=cents;else delete draft.colorCents[color];
    const stock={};
    for(const size of sizes){const v=form.get('stock-'+size);if(v!=='')stock[size]=Number(v);}
    if(Object.keys(stock).length)draft.stock[color]=stock;else delete draft.stock[color];
  }
  function collect(){
    const settings=app.querySelector('#settings');
    if(!settings.checkValidity()){
      app.inert=false;
      settings.reportValidity();
      throw Error('Check the highlighted setting.');
    }
    const form=new FormData(settings),m=draft.methods[method];
    if(recommendations){
      const table={};
      let customized=false;
      for(const size of sizes){
        table[size]={};
        for(const key of Object.keys(columns)){
          const raw=form.get('rec-'+key+'-'+size);
          const value=raw===''?(key==='fullHeight'?undefined:recommendations[size][key]):Number(raw);
          if(value!==undefined){
            if(!Number.isFinite(value)||value<=0)throw Error('Enter a positive '+columns[key]+' for '+sizeLabel(size)+'.');
            table[size][key]=value;
          }
          if(value!==recommendations[size][key])customized=true;
        }
      }
      if(customized)draft.recommendedPrintSizes=table;
      else delete draft.recommendedPrintSizes;
    }
    for(const k of ['description','guidance'])m[k]=form.get(k).trim();
    m.enabled=form.has('enabled');m.colors=form.getAll('colors');
    for(const k of ['baseCents','squareInchCents'])m[k]=Math.round(Number(form.get(k))*100);
    for(const k of ['highPpi','lowPpi'])m[k]=Number(form.get(k));
    for(const a of areas){
      m.charges[a]=Math.round(Number(form.get('charge-'+a))*100);
      draft.limits[a]=['width','height'].map((key,i)=>Number(form.get(key+'-'+a)||defaultLimits[a][i]));
    }
    for(const size of sizes)draft.surcharges[size]=Math.round(Number(form.get('size-'+size))*100);
    collectColor(form);
    const percentages=form.getAll('tier-percent');
    draft.tiers=form.getAll('tier-min').map((v,i)=>({min:Number(v),percent:Number(percentages[i])}));
    for(const k of ['guidelines','notice','disclaimer'])draft[k]=form.get(k).trim();
    draft.polyester=Number(form.get('polyester')); draft.areas=form.getAll('area');
  }
  async function task(fn){
    app.inert=true;
    try{await fn();}catch(e){notify(e.message);}finally{app.inert=false;}
  }
  app.addEventListener('submit',e=>{e.preventDefault();task(async()=>{collect();await request('settings',draft);await record('settings-'+model,draft);notify('Garment settings saved.');});});
  app.addEventListener('change',e=>{
    if(e.target.id==='stock-color'){
      const fields=app.querySelector('#color-fields');
      for(const el of fields.querySelectorAll('input'))if(!el.reportValidity()){e.target.value=color;return;}
      collectColor(new FormData(app.querySelector('#settings')));
      color=e.target.value;fields.innerHTML=colorFields();return;
    }
    if(!['method-admin','example','font-file'].includes(e.target.id)&&!e.target.dataset.builtin)return;
    task(async()=>{
    const el=e.target;
    if(el.dataset.builtin){
      const next=Object.keys(builtins).filter(name=>name===el.dataset.builtin?!el.checked:disabledFonts.includes(name));
      await record('disabled-fonts',next);disabledFonts=next;notify('Font selection updated.');
    }
    if(el.id==='method-admin'){try{collect();}catch(e){el.value=method;throw e;}method=el.value;render();}
    if(el.id==='example'&&el.files[0]){
      collect();const file=el.files[0];
      if(file.size>2e6)throw Error('Choose an example photo under 2 MB.');
      draft.methods[method].image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});render();
    }
    if(el.id==='font-file'&&el.files[0]){
      collect();const file=el.files[0];
      if(!/\.(ttf|otf)$/i.test(file.name)||file.size>12e6)throw Error('Choose a TTF or OTF under 12 MB.');
      const font={id:'Font'+crypto.randomUUID().replaceAll('-',''),name:file.name.replace(/\.(ttf|otf)$/i,''),filename:file.name,blob:new Blob([await file.arrayBuffer()],{type:file.type})};
      await loadFont(font);
      const next={...library,[font.id]:font};await record('fonts',next);library=next;render();notify('Font added.');
    }
  });});
  app.addEventListener('click',e=>{
    if(e.target.id==='reset-recommendations'){
      for(const size of sizes)for(const key of Object.keys(columns)){
        e.target.form.elements.namedItem('rec-'+key+'-'+size).value=recommendations[size][key]??'';
      }
      notify('Catalog recommendations restored in the form. Save garment settings to apply.');
      return;
    }
    if(e.target.id==='add-tier'){
      const rows=app.querySelectorAll('.discount-row'),last=rows[rows.length-1];
      const min=Number(last.querySelector('[name=tier-min]').value)+1;
      const percent=Number(last.querySelector('[name=tier-percent]').value);
      last.insertAdjacentHTML('afterend',tierRow({min,percent},rows.length));return;
    }
    if(e.target.hasAttribute('data-remove-tier')){e.target.closest('.discount-row').remove();return;}
    if(e.target.id!=='clear-photo'&&!e.target.dataset.fontRemove)return;
    task(async()=>{
    if(e.target.id==='clear-photo'){collect();draft.methods[method].image='';render();}
    if(e.target.dataset.fontRemove){collect();const next={...library};delete next[e.target.dataset.fontRemove];await record('fonts',next);library=next;render();notify('Font removed from the library.');}
  });});
  render();
}
