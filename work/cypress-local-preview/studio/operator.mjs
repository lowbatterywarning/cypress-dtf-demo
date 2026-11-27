import {record,loadFont,builtins} from './media.mjs';
import {methodNames,areaNames} from './rules.mjs';
export async function operator({app,hosted,catalog,config,request,library,disabledFonts,esc,notify,model}){
  let method='dtf';
  const draft=structuredClone(config);draft.stock??={};
  const json=value=>esc(JSON.stringify(value,null,2));
  const input=(key,label,value,type='text')=>`<label class="field">${label}<input name="${key}" type="${type}" value="${esc(value)}"></label>`;
  const textbox=(key,label,value)=>`<label class="field">${label}<textarea name="${key}" rows="3">${esc(value)}</textarea></label>`;
  function render(){
    const m=draft.methods[method];
    app.innerHTML=`<div class="operator"><div class="title"><h1>Studio settings</h1><a href="${model==='6014'?'/?sleeves=long':'/'}">Open product</a></div><p>${hosted?"Public demo settings · Changes apply to everyone until the server restarts.":"Local operator"} · ${model} &nbsp; <a href="/operator${model==='6014'?'':'?sleeves=long'}">Switch garment</a></p>
    <form id="settings" class="stack"><section class="card controls"><h2>Print methods</h2><select aria-label="Print method settings" id="method-admin">${Object.entries(methodNames).map(([key,v])=>`<option value="${key}" ${method===key?'selected':''}>${v}</option>`).join('')}</select><label class="check"><input type="checkbox" name="enabled" ${m.enabled?'checked':''}>Offer this method</label>
    ${textbox('description','Method description, fabric restrictions and warnings',m.description)}${textbox('guidance','Short artwork requirements',m.guidance)}${textbox('colors','Approved colors, one per line (empty allows all eligible colors)',m.colors.join('\n'))}
    <div class="fields">${input('baseCents','Garment base (cents)',m.baseCents,'number')}${input('squareInchCents','Print per square inch (cents)',m.squareInchCents,'number')}${input('highPpi','High quality PPI',m.highPpi,'number')}${input('lowPpi','Review threshold PPI',m.lowPpi,'number')}</div>
    <label class="field">Print charge by area (cents)<textarea name="charges" rows="4">${json(m.charges)}</textarea></label>
    <label class="file">Upload example photo<input type="file" id="example" accept="image/png,image/jpeg,image/webp"></label> ${m.image?'<button type="button" id="clear-photo">Remove photo</button><img alt="Current method example" style="max-width:140px;display:block" src="'+esc(m.image)+'">':''}</section>
    <section class="card controls"><h2>Garment and pricing</h2>${input('polyester','Polyester content (%)',draft.polyester,'number')}
    <b>Print areas</b><div class="row">${Object.keys(draft.limits).map(a=>`<label><input type="checkbox" name="area" value="${a}" ${draft.areas.includes(a)?'checked':''}>${areaNames[a]}</label>`).join('')}</div>
    ${[['limits','Maximum print width and height (inches)'],['surcharges','Size surcharges (cents)'],['colorCents','Color surcharges (cents)'],['stock','Stock overrides by color and size, e.g. {"Ivory":{"Medium":0}}'],['tiers','Bulk discount tiers']].map(([k,label])=>`<label class="field">${label}<textarea name="${k}" rows="5">${json(draft[k])}</textarea></label>`).join('')}
    ${textbox('guidelines','General artwork guidelines',draft.guidelines)}${textbox('notice','Important artwork notice',draft.notice)}${textbox('disclaimer','Mockup disclaimer',draft.disclaimer)}</section>
    <button class="primary" type="submit">Save garment settings</button></form>
    <section class="card controls"><h2>Studio fonts</h2><p>${hosted?"Available to everyone on this demo.":"Available to designs on this browser."} Saved designs keep their selected font.</p>
    <div class="row">${Object.keys(builtins).map(name=>`<label><input type="checkbox" data-builtin="${esc(name)}" ${disabledFonts.includes(name)?'':'checked'}>${esc(name)}</label>`).join('')}</div>
    <label class="file">Add TTF or OTF<input id="font-file" type="file" accept=".ttf,.otf"></label>${Object.values(library).map(f=>`<div class="row">${esc(f.name)} <button data-font-remove="${f.id}">Remove font</button></div>`).join('')}</section></div>`;
    app.setAttribute('aria-busy','false');
  }
  function collect(){
    const form=new FormData(app.querySelector('#settings')),m=draft.methods[method];
    for(const k of ['description','guidance'])m[k]=form.get(k).trim();
    m.enabled=form.has('enabled');m.colors=form.get('colors').split('\n').map(s=>s.trim()).filter(Boolean);
    for(const k of ['baseCents','squareInchCents','highPpi','lowPpi'])m[k]=Number(form.get(k));
    m.charges=JSON.parse(form.get('charges'));
    for(const k of ['tiers','limits','surcharges','colorCents','stock'])draft[k]=JSON.parse(form.get(k));
    for(const k of ['guidelines','notice','disclaimer'])draft[k]=form.get(k).trim();
    draft.polyester=Number(form.get('polyester')); draft.areas=form.getAll('area');
  }
  async function task(fn){
    app.inert=true;
    try{await fn();}catch(e){notify(e.message);}finally{app.inert=false;}
  }
  app.addEventListener('submit',e=>{e.preventDefault();task(async()=>{collect();await request('settings',draft);notify('Garment settings saved.');});});
  app.addEventListener('change',e=>{
    if(!['method-admin','example','font-file'].includes(e.target.id)&&!e.target.dataset.builtin)return;
    task(async()=>{
    const el=e.target;
    if(el.dataset.builtin){
      const next=Object.keys(builtins).filter(name=>name===el.dataset.builtin?!el.checked:disabledFonts.includes(name));
      if(hosted)await request('fonts',{hidden:next});else await record('disabled-fonts',next);disabledFonts=next;notify('Font selection updated.');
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
      if(hosted){
        if(file.size>3000000)throw Error('Choose a font under 3 MB.');
        const bytes=await new Promise((resolve,reject)=>{
          const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);
        });
        await request('fonts',{add:{id:font.id,filename:file.name,bytes}});
      }
      const next={...library,[font.id]:font};if(!hosted)await record('fonts',next);library=next;render();notify('Font added.');
    }
  });});
  app.addEventListener('click',e=>{
    if(e.target.id!=='clear-photo'&&!e.target.dataset.fontRemove)return;
    task(async()=>{
    if(e.target.id==='clear-photo'){collect();draft.methods[method].image='';render();}
    if(e.target.dataset.fontRemove){collect();const next={...library};delete next[e.target.dataset.fontRemove];if(hosted)await request('fonts',{remove:e.target.dataset.fontRemove});else await record('fonts',next);library=next;render();notify('Font removed from the library.');}
  });});
  render();
}
