import {planTransfer} from './garment-transfer.mjs';
import {productUrl,operatorUrl,isOperator,apiUrl,previewUrl} from './urls.mjs';
import {areaNames, methodNames, reason, layersFor, approvalText, sizeLabel, colorLabel, bounds, extent, layerBox, defaultArcDegrees, limits, fits, quality, quote, stockFor} from './rules.mjs';
import {url, image, record, writeDraft, builtins, textLayout, frame, proof, production, blobOf, removeBackground} from './media.mjs';

const $=s=>document.querySelector(s);
const app=$('#app'), dialog=$('#dialog'), message=$('#message');
const query=new URLSearchParams(location.search);
const model=query.get('product')||(query.get('sleeves')==='long'?'6014':'C1717');
let modelView=false;
const stylesheet=document.createElement('link');
stylesheet.rel='stylesheet';stylesheet.href=previewUrl('studio.css');
const styled=new Promise((resolve,reject)=>{
  stylesheet.onload=resolve;stylesheet.onerror=()=>reject(Error('Could not load studio styles.'));
});
document.head.append(stylesheet);
$('.mast img').src=previewUrl('logo.png');
await styled;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function request(action,data,product=model) {
  const res=await fetch(apiUrl(product,action),data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
  const body=await res.json();if(!res.ok)throw Error(body.error);return body;
}
let noticeTimer;
function notify(value){message.textContent=value;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>message.textContent='',6500);}
function modal(html){$('#dialog-body').innerHTML=html;if(!dialog.open)dialog.showModal();}
const {catalog,config}=await request('catalog').catch(error=>{
  app.textContent='Could not load this garment. Refresh the page to retry.';
  app.setAttribute('aria-busy','false');throw error;
});
const sizes=Object.keys(catalog.sizes);
const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:catalog.currency}).format(cents/100);
const btn=(label,act,attrs='')=>`<button type="button" data-act="${act}" ${attrs}>${label}</button>`;
const options=(items,current,display=v=>v)=>items.map(v=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(display(v))}</option>`).join('');
let library={}, disabledFonts=[], assets={}, page='product', size=sizes.includes('Medium')?'Medium':sizes[0], area=config.areas[0], selected=null, allColors=false, zoom=1;
let d={id:crypto.randomUUID(),revision:1,color:model==='C1717'?'Pepper':catalog.palette[0].name,method:'dtf',shared:true,areas:{},perSize:{},qty:{},note:''};
let approved=null, cart=[], busy=false, past=[], future=[], frameNow=null, paintId=0, gesture=null;
const composition=()=>layersFor(d,size), layers=()=>composition()[area]||[], layer=()=>layers().find(l=>l.id===selected);
const timeKey='design-'+model;
const fullTitle=catalog.title;
function liveAreas(){
  const saved=Object.entries(composition()).filter(([a,ls])=>ls.length&&!config.areas.includes(a));
  return [...config.areas,...saved.map(([a])=>a)];
}
function currentMethod(){return config.methods[d.method];}
function snapshot(){return structuredClone(d);}
function remember(){past.push(snapshot());if(past.length>35)past.shift();future=[];}
let storedDesign, savedRevision=d.revision, saveTimer, pendingWrite=Promise.resolve();
const isDirty=()=>savedRevision!==d.revision||gesture?.moved;
function changed(){
  d.revision++;approved=null;
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>persistDesign().catch(error=>notify('Autosave failed. '+error.message)),1000);
}
function edit(fn){remember();fn();changed();render();}
function mutateLayers(fn){
  if(!d.shared&&!d.perSize[size])d.perSize[size]=structuredClone(d.areas);
  const comp=composition();comp[area]??=[];fn(comp[area]);
}
function reconcile(){
  if(!liveAreas().includes(area))area=liveAreas()[0];
  if(!catalog.colors[d.color][area]?.modelView)modelView=false;
  if(!layers().some(l=>l.id===selected))selected=layers().at(-1)?.id??null;
}
function productSelector(){
  const items=catalog.navigation.map(p=>`<option value="${esc(p.id)}" ${p.id===model?'selected':''}>${esc(p.id+' · '+p.title)}</option>`);
  return `<label class="field"><span id="product-label">Product</span><select id="catalog-model" aria-labelledby="product-label">${items.join('')}</select></label>`;
}
function picker(){
  const collapsed=catalog.palette.length<=12?catalog.palette:catalog.palette.filter((c,i)=>i<10||c.name===d.color);
  const colors=allColors?catalog.palette:collapsed;
  const toggle=collapsed.length<catalog.palette.length
    ?btn(allColors?'Show fewer colors':'Show all colors','colors',`class="link" aria-expanded="${allColors}"`)
    :'';
  return `${page==='studio'?productSelector():''}<div><b>Garment Color</b> · <span data-current-color>${esc(colorLabel(d.color))}</span><div class="swatches">${colors.map(c=>btn(`<i style="--swatch:${esc(c.hex)}"></i>`,'color',`class="swatch" data-value="${esc(c.name)}" title="${esc(colorLabel(c.name))}" aria-label="${esc(colorLabel(c.name))}" aria-pressed="${c.name===d.color}"`)).join('')}</div>${toggle}</div>`;
}
function methodButtons(){
  return `<section class="card"><h2>Choose Print Method</h2><div class="method-grid">${Object.entries(methodNames).map(([id,name])=>{
    const why=reason(config,id,d.color);
    return `<div class="method">${btn(name,'method',`data-value="${id}" aria-pressed="${id===d.method}" ${why?'disabled':''}`)}${btn('i','info',`class="info" aria-label="About ${name}" data-value="${id}"`)}${why?`<small>${esc(why)}</small>`:''}</div>`;
  }).join('')}</div></section>`;
}
function quantities(){
  return `<section class="card"><div class="title" style="margin:0 0 8px"><h2>Sizes &amp; Quantities</h2>${catalog.accessory?'':btn('Size chart','chart','class="link"')}</div><div class="quantities">${sizes.map(s=>{
    const stock=stockFor(config,catalog.variants.find(v=>v.o[0]===d.color&&v.o[1]===s));
    const qty=d.qty[s]||0;
    return `<div class="quantity"><b>${esc(sizeLabel(s))}</b><div class="stepper">${btn('−','qty',`data-size="${s}" data-value="-1" aria-label="Decrease ${s}" ${qty?'':'disabled'}`)}<input aria-label="${s} quantity" type="number" min="0" max="${stock}" step="1" inputmode="numeric" data-qty="${s}" value="${qty}" ${stock||qty?'':'disabled'}>${btn('+','qty',`data-size="${s}" data-value="1" aria-label="Increase ${s}" ${qty>=stock?'disabled':''}`)}</div>${stock?'':'<small>Out of stock</small>'}${qty>stock?`<small class="warning">Only ${stock} available</small>`:''}</div>`;
  }).join('')}</div></section>`;
}
function discounts(q){
  const next=config.tiers.find(t=>t.min>q.quantity&&t.percent>q.percent);
  return `<section class="card"><h2>Bulk Order Discounts</h2><div class="tiers">${config.tiers.map((t,i)=>`<div class="tier ${q.quantity>=t.min&&(!config.tiers[i+1]||q.quantity<config.tiers[i+1].min)?'active':''}"><b>${t.min}${config.tiers[i+1]?'–'+(config.tiers[i+1].min-1):'+'} PCS</b>${t.percent?t.percent+'% OFF':'No discount'}</div>`).join('')}</div><p class="hint">${q.quantity&&next?`Add ${next.min-q.quantity} more ${next.min-q.quantity===1?'item':'items'} to unlock ${next.percent}% OFF!`:q.quantity?'Highest discount reached.':'Select your quantities.'}</p></section>`;
}
function summary(q){
  const values=[['Total Quantity',q.quantity+' PCS'],['Garments',money(q.garments)],['Print Charges',money(q.print)],['Additional Print Charges',money(q.additional)],['Size Surcharges',money(q.surcharge)],['Subtotal',money(q.subtotal)],[`Bulk Discount (${q.percent}%)`,'−'+money(q.savings)],['Total Savings',money(q.savings)],['Average price per item',money(q.quantity?q.total/q.quantity:0)]];
  const rows=pairs=>pairs.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('');
  return `<div data-summary><dl class="summary">${rows([values[0],['Average per item',values.at(-1)[1]],values[6]])}</dl><div class="total"><b>Order Total</b><b data-total>${money(q.total)}</b></div><small>Before tax</small><details><summary>Price breakdown</summary><dl class="summary">${rows(values.slice(1,6))}</dl></details></div>`;
}
function product(q){
  const color=catalog.palette.find(c=>c.name===d.color);
  return `<div class="title"><div><small>${esc(catalog.brand)} · ${model}</small><h1>${fullTitle}</h1></div>${productSelector()}</div><div class="product"><div class="stack"><div class="gallery"><div class="rail" aria-label="Color gallery">${catalog.palette.map(c=>btn(`<img src="${esc(c.src)}" alt="" loading="lazy">`,'color',`class="thumb" data-value="${esc(c.name)}" aria-label="Show ${esc(colorLabel(c.name))}" aria-pressed="${c.name===d.color}"`)).join('')}</div><figure class="photo"><img src="${esc(color.src)}" alt="${esc(colorLabel(color.name))} ${fullTitle}"><figcaption>${esc(colorLabel(color.name))} · Front</figcaption></figure></div>${methodButtons()}</div><div class="stack"><section class="card"><p>Starting at ${money(currentMethod().baseCents+(config.colorCents[d.color]||0)+Math.min(...sizes.map(s=>config.surcharges[s]||0)))} per item before decoration</p>${picker()}</section>${quantities()}${discounts(q)}<div class="card">${summary(q)}${btn('Customize It →','customize','class="primary wide"')}</div></div></div>`;
}
const numeric=(label,key,value,attrs='')=>`<label class="field">${label}<input type="number" data-field="${key}" value="${Number(value.toFixed(3))}" step="0.01" ${attrs}></label>`;
function availableFonts(){
  return {...Object.fromEntries(Object.entries(builtins).filter(([name])=>!disabledFonts.includes(name))),
    ...Object.fromEntries(Object.values(library).map(a=>[a.id,a.name]))};
}
const metrics=document.createElement('canvas').getContext('2d');
const fontPoints=l=>7200*textLayout(metrics,l,d.method).scale;
function outlineBounds(l){
  const {w,h}=extent(l,d.method);
  return 'Print bounds including outline: '+w.toFixed(2)+' × '+h.toFixed(2)+' in';
}
function arcControls(l){
  const shape=l.arc??'straight',degrees=l.arcDegrees??defaultArcDegrees;
  if(d.method!=='dtf')return shape==='straight'?'':'<small>Arc saved for DTF. This method uses straight text.</small>';
  const multiline=/[\r\n]/.test(l.text);
  return `<label class="field">Text shape<select data-field="arc" ${multiline?'disabled':''}>${options(['straight','up','down'],multiline?'straight':shape,k=>({straight:'Straight',up:'Arc Up',down:'Arc Down'})[k])}</select></label>
    ${multiline?'<small>Arc Up and Arc Down require a single line. Multiline text uses Straight.</small>':shape==='straight'?'':`<label class="field" for="arc-degrees">Curvature <output id="bend-value">${degrees}°</output><input id="arc-degrees" type="range" data-field="arcDegrees" min="1" max="120" value="${degrees}" aria-valuetext="${degrees} degrees"></label>`}`;
}
function outlineControls(l){
  if(d.method!=='dtf')return l.outlineEnabled?'<small>Outline saved for DTF. This method uses the fill only.</small>':'';
  return `<label class="check"><input type="checkbox" data-field="outlineEnabled" ${l.outlineEnabled?'checked':''}> Text outline</label>
    ${l.outlineEnabled?`<div class="fields"><label class="field">Outline color<input type="color" data-field="outlineColor" value="${esc(l.outlineColor)}"></label>${numeric('Outline thickness (pt)','outlinePt',l.outlinePt,'min=".01"')}</div><small id="outlined-bounds">${outlineBounds(l)}</small>`:''}`;
}
function editorControls(l){
  if(!l)return '';
  const text=l.type==='text',fontList=availableFonts();
  if(text&&!fontList[l.font])fontList[l.font]=assets[l.font]?.name||builtins[l.font]||l.font;
  return `<div class="controls">${text?`<label class="field">Your text<textarea rows="2" data-field="text">${esc(l.text)}</textarea></label><div class="fields"><label class="field">Font<select data-field="font">${options(Object.keys(fontList),l.font,k=>fontList[k])}</select></label><label class="field">Fill color<input type="color" data-field="color" value="${esc(l.color)}"></label><label class="field">Alignment<select data-field="align">${options(['left','center','right'],l.align)}</select></label><label class="field">Font size (pt)<input id="font-points" type="number" step=".1" min=".1" value="${fontPoints(l).toFixed(1)}"></label>${numeric("Letter spacing (em)","tracking",l.tracking??0,'min="0" max="1"')}${numeric("Line spacing","leading",l.leading??1,'min=".5" max="3"')}</div><div id="arc-controls">${arcControls(l)}</div>${outlineControls(l)}`:`<p data-quality>${esc(quality(l,currentMethod()))}</p><div class="buttons"><label class="file">Replace Design<input type="file" data-file="replace" accept="image/png,image/jpeg"></label>${btn('Remove Background','background')}${l.processed?btn('Restore Original','restore'):''}</div>`}
  <div class="fields">${numeric('Width (in)','w',l.w,'min=".01"')}${numeric('Height (in)','h',l.h,'min=".01"')}${numeric('Horizontal (in)','x',l.x)}${numeric('Vertical (in)','y',l.y)}${numeric('Rotation (°)','rotation',l.rotation)}</div>
  <label class="check"><input data-field="lock" type="checkbox" ${l.lock?'checked':''}>Lock aspect ratio</label>
  <div class="buttons">${btn('Center Design','center')}${btn('Reset Placement','reset')}${btn('Duplicate','duplicate')}${btn('Delete','delete')}</div></div>`;
}
const sleevePositions=Object.fromEntries(catalog.expected.filter(k=>k.includes('-')).map(k=>[k,['Center']]));
const positions=catalog.accessory?{front:['Center'],back:['Center']}:{...sleevePositions,front:['Full Front','Left Chest','Right Chest','Center Chest'],back:['Full Back','Upper Back','Back Neck']};
function previewSizeControl(){
  if(!catalog.recommendedPrintSizes)return `<label class="field">Preview Size<select id="size">${options(sizes,size,sizeLabel)}</select></label>`;
  const rows=Object.entries(config.recommendedPrintSizes??catalog.recommendedPrintSizes).map(([key,rec])=>{
    const full=rec.fullHeight?`${rec.fullWidth} × ${rec.fullHeight}`:rec.fullWidth;
    return `<tr><th scope="row"><label><input type="radio" name="preview-size" value="${esc(key)}" ${size===key?'checked':''}> ${esc(sizeLabel(key))}</label></th><td>${full}</td><td>${rec.chest}</td><td>${rec.sleeve}</td></tr>`;
  });
  return `<section class="print-sizes" aria-labelledby="print-sizes-title"><h2 id="print-sizes-title">Recommended Print Sizes</h2>
    <p>Choose a size to preview. Measurements are artwork widths in inches unless shown as width × height.</p>
    <table aria-labelledby="print-sizes-title"><thead><tr><th scope="col">Size</th><th scope="col">Full Front / Back</th><th scope="col">Pocket / Chest</th><th scope="col">Sleeve</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></section>`;
}
function sizeDesigns(){
  const ordered=sizes.filter(s=>d.qty[s]>0);
  if(ordered.length<2)return '<div id="size-designs"></div>';
  return `<div id="size-designs"><strong>${d.shared?'Preview ordered sizes':'Edit a size design'}</strong><div class="buttons">${ordered.map(s=>btn(esc(sizeLabel(s))+' × '+d.qty[s],'editSize',`data-value="${esc(s)}" aria-pressed="${size===s}"`)).join('')}</div><small>${d.shared?'Edits apply to all sizes. Turn off sharing to style each size separately.':'Editing '+esc(sizeLabel(size))+' only.'}</small></div>`;
}
function studio(q){
  const l=layer(), method=currentMethod();
  if(!area)return `<section class="card">${picker()}<p>No photographed print area is enabled for this color. Choose another color or adjust studio settings.</p>${btn('← Product','back')}</section>`;
  const title=`<div class="title"><div><small>${esc(catalog.brand)} ${esc(fullTitle)} · ${model} · ${esc(colorLabel(d.color))}</small><h1>Design Studio</h1></div><div class="buttons">${btn('← Product','back')}${btn('Save Design','save')}</div></div>`;
  const nav='<nav class="areas" aria-label="Print areas">'+liveAreas().map(a=>{
    const photo=catalog.colors[d.color][a];
    const thumb=!config.areas.includes(a)?'<small>Disabled</small>':photo?`<img src="${esc(photo.image)}" alt="">`:'<small>Waiting for photo</small>';
    return btn(thumb+areaNames[a]+(composition()[a]?.length?' ✓':''),'area',`class="area" data-value="${a}" aria-pressed="${a===area}"`);
  }).join('')+'</nav>';
  const disabledArea=!config.areas.includes(area);
  if(disabledArea||!catalog.colors[d.color][area]){
    const guide=!disabledArea&&catalog.placementGuides?.[area];
    const reference=guide?`<figure class="placement-reference"><img src="${esc(guide.image)}" alt="${areaNames[area]} placement diagram"><figcaption>${guide.provisional?'Provisional placement guide':'Placement guide'} · ${catalog.printLimits[area].join(' × ')} in<br>${esc(guide.placement)}</figcaption></figure>`:'';
    return `${title}<div class="studio">${nav}<section class="mock card pending-photo"><h2>${disabledArea?"Placement disabled":"Waiting for photo"}</h2><p>${esc(colorLabel(d.color))} · ${areaNames[area]}</p>${reference}</section><div class="card">${picker()}${previewSizeControl()}${layers().length?btn("Remove saved artwork from "+(d.shared?"all sizes":sizeLabel(size))+" for this placement","clearPending"):""}${past.length?btn('Undo','undo'):''}</div></div>`;
  }
  return `${title}<div class="studio">${nav}
  <figure class="mock card"><div class="preview-bar"><div class="buttons">${btn("Product View","view",`data-value="product" aria-pressed="${!modelView}"`)}${btn("Model View","view",`data-value="model" aria-pressed="${modelView}" ${catalog.colors[d.color][area]?.modelView?"":"disabled"}`)}</div>${catalog.recommendedPrintSizes?'':previewSizeControl()}</div>${catalog.colors[d.color][area]?.modelView?"":"<small>Model View · Waiting for photo.</small>"}<div class="viewport"><div class="stage"><canvas aria-label="Garment design"></canvas></div></div><div class="buttons">${btn('−','zoomOut','aria-label="Zoom out"')}<span id="zoom-level">${Math.round(zoom*100)}%</span>${btn('+','zoomIn','aria-label="Zoom in"')}${btn('Full Screen','fullscreen')}${btn('Undo','undo',past.length?'':'disabled')}${btn('Redo','redo',future.length?'':'disabled')}</div>${catalog.recommendedPrintSizes?previewSizeControl():''}<figcaption>${esc(config.disclaimer)}</figcaption></figure>
  <div class="stack"><section class="card controls">${picker()}${methodButtons()}
  <label class="check"><input id="shared" type="checkbox" ${d.shared?'checked':''}>Apply Design to All Sizes</label>${sizeDesigns()}
  ${positions[area]?`<div><b>Print Position</b><div class="buttons">${positions[area].map(v=>btn(v,"position",`data-value="${v}" aria-pressed="${l?.position===v}" ${l?"":"disabled"}`)).join("")}</div></div>`:`<p>Print Position · ${areaNames[area]}</p>`}</section>
  <section class="card artwork"><h2>Your Artwork</h2><div class="drop" id="drop">Drag &amp; drop PNG or JPG<br><label class="file">Browse Files<input type="file" data-file="add" multiple accept="image/png,image/jpeg"></label></div>${btn('Add Text','text')}
  <small>Use a high-resolution transparent PNG at 300 DPI at the intended print size.</small><details><summary>Artwork Requirements</summary><small>${esc(method.guidance)}</small><small>${esc(config.guidelines)}</small></details>${btn('View Full Artwork Guidelines','guidelines','class="link"')}<details><summary>Important Artwork Notice</summary><small>${esc(config.notice)}</small></details>
  ${layers().length?`<h3>Layers</h3><div class="layers">${layers().map((o,i)=>btn((o.type==='image'?`<img src="${url(assets[o.processed||o.asset].blob)}" alt=""> `:'')+esc(o.type==='image'?assets[o.asset].name:o.text||'Text') ,'select',`data-value="${o.id}" aria-label="Select layer ${i+1}" aria-pressed="${o.id===selected}"`)).join('')}</div>`:''}
  ${editorControls(l)}</section></div></div>${discounts(q)}<div class="bottom-grid">${quantities()}
  <section class="card order"><h2>Order Summary</h2>${summary(q)}<details><summary>Additional Instructions</summary><textarea id="note" placeholder="Add any special instructions for your order.">${esc(d.note)}</textarea></details><p class="warning" id="errors">${esc(q.errors.join('\n'))}</p><label class="check"><input type="checkbox" id="approve" ${approved?'checked':''} ${q.errors.length?'disabled':''}>${approvalText}</label>
  ${btn('Add to Cart — '+money(q.total),'cart',`class="primary wide" ${!approved||q.errors.length?'disabled':''}`)}</section></div>`;
}
function setExpanded(expanded){
  const button=$('[data-act=fullscreen]');
  if(!button)return;
  $('.mock').classList.toggle('expanded',expanded);
  button.textContent=expanded?'Exit Full Screen':'Full Screen';
  button.setAttribute('aria-pressed',String(expanded));
}
function syncPosition(){
  for(const button of app.querySelectorAll('[data-act=position]')){
    button.setAttribute('aria-pressed',String(layer()?.position===button.dataset.value));
  }
}
function render(){
  reconcile(); const q=quote(catalog,config,d), oldRail=$('.rail')?.scrollTop||0;
  const railX=$('.areas')?.scrollLeft||0;const expand=$('.mock')?.classList.contains('expanded');
  $('#steps').innerHTML=page==='cart'?'Cart':`<${page==='product'?'strong':'span'}>Product</${page==='product'?'strong':'span'}> &nbsp; / &nbsp; <${page==='studio'?'strong':'span'}>Design Studio</${page==='studio'?'strong':'span'}>${cart.length?' &nbsp; / &nbsp; <button class="link" id="open-cart">Cart</button>':''}`;
  if($('#open-cart'))$('#open-cart').onclick=()=>{if(!busy)navigate('cart');};
  app.innerHTML=page==='product'?product(q):page==='studio'?studio(q):cartPage();
  app.setAttribute('aria-busy','false');app.inert=busy;
  if($('.rail'))$('.rail').scrollTop=oldRail;
  if($('.areas'))$('.areas').scrollLeft=railX;
  if(page==='studio'){setExpanded(!!expand);paint().catch(e=>notify(e.message));}
}

function overlay(stage,f){
  stage.querySelectorAll('.boundary,.selected-box,.guide').forEach(el=>el.remove());
  const rect=(className,x,y,w,h)=>{
    const el=document.createElement('div');el.className=className;
    Object.assign(el.style,{left:100*(f.x+(x-w/2)*f.inch)/f.width+'%',top:100*(f.y+(y-h/2)*f.inch)/f.height+'%',width:100*w*f.inch/f.width+'%',height:100*h*f.inch/f.height+'%'});
    stage.append(el);return el;
  };
  rect('boundary',0,0,f.limit.w,f.limit.h);
  const l=layer();stage.classList.toggle('editing',!!l);
  if(!l)return;
  const {w,h}=layerBox(l,d.method);
  const box=rect('selected-box',l.x,l.y,w,h);
  box.style.transform='rotate('+l.rotation+'deg)';
  if(!fits(l,f.limit,d.method))box.style.borderColor='#b64123';
  for(const [x,y] of [[-1,-1],[-1,1],[1,-1],[1,1]]){
    const el=document.createElement('span');el.className='handle';el.dataset.corner=x+','+y;
    el.style.cssText=`left:${x<0?0:100}%;top:${y<0?0:100}%;transform:translate(-50%,-50%);cursor:${x===y?'nwse':'nesw'}-resize`;
    box.append(el);
  }
  if(gesture&&Math.abs(l.x)<.001){const line=rect('guide v',0,0,0,f.limit.h);line.style.height=100*f.limit.h*f.inch/f.height+'%';}
  if(gesture&&Math.abs(l.y)<.001)rect('guide h',0,0,f.limit.w,0);
}
async function paint(){
  frameNow=null;
  const token=++paintId,stage=$('.stage');
  if(!stage)return;
  const f=await frame(catalog,config,d,size,area,modelView), c=await proof(f,structuredClone(layers()),assets,d.method);
  if(token!==paintId||!stage.isConnected)return;
  frameNow=f;
  stage.style.width=`${zoom*100}%`;
  // Keep the entire garment visible at 100% on narrow screens.
  stage.style.maxWidth=`min(${zoom*800}px, ${zoom*52*f.width/f.height}vh)`;
  stage.style.aspectRatio=f.width+'/'+f.height;
  const target=stage.querySelector('canvas');
  target.width=c.width;target.height=c.height;target.getContext('2d').drawImage(c,0,0);
  if(!modelView)overlay(stage,f);
  const points=$('#font-points');
  if(points&&layer()?.type==='text'&&document.activeElement!==points)points.value=fontPoints(layer()).toFixed(1);
}
function point(e,stage,f){
  const rect=stage.getBoundingClientRect();
  return {x:((e.clientX-rect.left)*f.width/rect.width-f.x)/f.inch,y:((e.clientY-rect.top)*f.height/rect.height-f.y)/f.inch};
}
function localPoint(x,y,rotation){
  const rad=-rotation*Math.PI/180;
  return {x:x*Math.cos(rad)-y*Math.sin(rad),y:x*Math.sin(rad)+y*Math.cos(rad)};
}
app.addEventListener('pointerdown',e=>{
  if(modelView)return;
  const stage=e.target.closest('.stage'), f=frameNow;
  if(!stage||!f||gesture||e.button!==0)return;
  const p=point(e,stage,f),corner=e.target.dataset.corner?.split(',').map(Number);
  const hit=corner?layer():[...layers()].reverse().find(l=>{
    const local=localPoint(p.x-l.x,p.y-l.y,l.rotation), {w,h}=layerBox(l,d.method);
    return Math.abs(local.x)<=w/2&&Math.abs(local.y)<=h/2;
  });
  if(!hit)return;
  selected=hit.id;const before=snapshot();
  mutateLayers(()=>{});
  gesture={id:e.pointerId,stage,p,f,corner,before,original:{...layer()},moved:false};
  stage.setPointerCapture(e.pointerId);e.preventDefault();overlay(stage,f);
});
app.addEventListener('pointermove',e=>{
  if(!gesture||gesture.id!==e.pointerId)return;
  const {stage,p,f,corner,original}=gesture, next=point(e,stage,f);
  const dx=next.x-p.x,dy=next.y-p.y,l=layer();
  if(!gesture.moved&&Math.hypot(dx,dy)<.03)return;
  gesture.moved=true;
  if(corner){
    const delta=localPoint(dx,dy,original.rotation);
    l.w=Math.max(.05,original.w+2*delta.x*corner[0]);
    l.h=l.lock?l.w*original.h/original.w:Math.max(.05,original.h+2*delta.y*corner[1]);
  }else{
    const snap=n=>Math.abs(n)<.14?0:n;
    l.x=snap(original.x+dx);l.y=snap(original.y+dy);
  }
  l.position='Custom';syncPosition();paint().catch(e=>notify(e.message));
});
function endGesture(e){
  if(!gesture||gesture.id!==e.pointerId)return;
  const {before,moved}=gesture;gesture=null;
  if(e.type==='pointercancel'){d=before;}
  else if(moved){past.push(before);if(past.length>35)past.shift();future=[];changed();}
  render();
}
app.addEventListener('pointerup',endGesture);app.addEventListener('pointercancel',endGesture);
function initialLayer(type,ratio){
  const limit=limits(catalog,config,size,area);
  const w=Math.min(6,limit.w*.8,limit.h*.65*ratio);
  return {id:crypto.randomUUID(),type,w,h:w/ratio,x:0,y:0,rotation:0,lock:true,position:positions[area]?.[0]||areaNames[area]};
}
function positionLayer(l,value){
  if(value==='Custom')return;
  const limit=limits(catalog,config,size,area),ext=extent(l,d.method);
  const maxX=Math.max(0,(limit.w-ext.w)/2),maxY=Math.max(0,(limit.h-ext.h)/2);
  l.x=value==='Left Chest'?maxX:value==='Right Chest'?-maxX:0;
  l.y=/Chest|Upper|Neck/.test(value)?-maxY*(value==='Back Neck'?1:.72):0;
  l.position=value;
}
function setQty(s,value,typing=false){
  if(!Number.isSafeInteger(value)||value<0){render();notify('Enter a whole quantity of zero or more.');return;}
  if(d.qty[s]===value)return;
  remember();
  if(value>0&&!d.qty[s]&&!d.shared&&!d.perSize[s])d.perSize[s]=structuredClone(composition());
  d.qty[s]=value;changed();
  if(!typing){render();return;}
  // Keep the active input (and its caret) while refreshing both pricing and stock feedback.
  const input=app.querySelector('[data-qty="'+s+'"]'),oldCell=input.closest('.quantity');
  const holder=document.createElement('div');holder.innerHTML=quantities();
  const newCell=holder.querySelector('[data-qty="'+s+'"]').closest('.quantity');
  const replacement=newCell.querySelector('input');
  input.disabled=replacement.disabled;
  replacement.replaceWith(input);oldCell.replaceWith(newCell);
  if(!input.disabled)input.focus({preventScroll:true});
  const q=quote(catalog,config,d);app.querySelector('.tiers').parentElement.outerHTML=discounts(q);
  if($('#size-designs'))$('#size-designs').outerHTML=sizeDesigns();
  updateEstimate(q);
}
function updateEstimate(q){
  $('[data-summary]').outerHTML=summary(q);
  if(page==='studio'){
    $('#errors').textContent=q.errors.join('\n');$('#approve').checked=false;$('#approve').disabled=!!q.errors.length;
    const add=$('[data-act=cart]');add.disabled=true;add.textContent='Add to Cart — '+money(q.total);
    $('[data-act=undo]').disabled=false;$('[data-act=redo]').disabled=true;
  }
}
async function lock(work){
  if(busy)return;busy=true;app.inert=true;
  try{await work();}finally{busy=false;app.inert=false;}
}
async function upload(files,replace){
  const loaded=[];
  for(const file of files){
    if(!['image/png','image/jpeg'].includes(file.type)||file.size>32*1024*1024)throw Error('Choose a PNG or JPEG up to 32 MB.');
    const blob=new Blob([await file.arrayBuffer()],{type:file.type});
    const img=await image(url(blob));
    if(img.naturalWidth*img.naturalHeight>24000000)throw Error('Choose an image up to 24 megapixels.');
    const id=crypto.randomUUID();
    loaded.push({id,blob,name:file.name,px:img.naturalWidth,py:img.naturalHeight});
  }
  if(!loaded.length)return;
  edit(()=>mutateLayers(list=>{
    for(const asset of loaded){
      assets[asset.id]=asset;
      const old=replace?layer():null;
      const entry=old||initialLayer('image',asset.px/asset.py);
      if(old){delete old.processed;if(old.lock)old.h=old.w*asset.py/asset.px;}
      Object.assign(entry,{asset:asset.id,px:asset.px,py:asset.py});
      if(!old)list.push(entry);selected=entry.id;
    }
  }));
}
function assetSubset(){
  const keep={};
  for(const comp of [d.areas,...Object.values(d.perSize)]){
    for(const l of Object.values(comp).flat())for(const key of [l.asset,l.processed,l.font]){
      if(key&&assets[key])keep[key]=assets[key];
    }
  }
  return keep;
}
function navigate(to){page=to;render();window.scrollTo(0,0);}
function persistDesign(){
  clearTimeout(saveTimer);
  const draft={design:gesture?.before||snapshot(),assets:assetSubset(),size,area,page:page==='cart'?'studio':page};
  const write=pendingWrite.then(async()=>{
    await writeDraft(timeKey,draft,storedDesign);
    storedDesign=draft.design;
    savedRevision=draft.design.revision;
  });
  pendingWrite=write.catch(()=>{});
  return write;
}
async function save(){await persistDesign();notify('Design saved on this device.');}
function cartPage(){
  return `<div class="title"><h1>Cart</h1>${btn('Return to Design Studio','return')}</div>${cart.map(order=>`<article class="card"><h2>${esc(order.model)} · ${esc(colorLabel(order.color))} · ${methodNames[order.method]}</h2><p>Design ${esc(order.designId)} · Revision ${order.revision}</p>${order.lines.map(line=>`<section class="cart-line"><b>${esc(sizeLabel(line.size))} × ${line.quantity}</b> · ${money(line.unitCents)} / item${line.areas.map(a=>`<div>${areaNames[a.area]}<div class="cart-files">${a.files.map(f=>`<a href="${url(f.blob)}" download="${esc(f.name)}">${esc(f.label)}</a>`).join('')}</div></div>`).join('')}</section>`).join('')}${summary(order.quote)}<a href="${url(order.metadata)}" download="design-${esc(order.designId)}.json">Download order details</a></article>`).join('')}`;
}
async function checkout(){
  const q=quote(catalog,config,d);
  if(!approved||approved.revision!==d.revision||q.errors.length)throw Error(q.errors[0]||'Review the artwork first.');
  const lines=[];
  for(const line of q.lines){
    const areas=[], lineFiles=[];
    for(const [a,ls] of Object.entries(layersFor(d,line.size))){
      if(!ls.length)continue;
      notify('Preparing '+sizeLabel(line.size)+' '+areaNames[a]+' files…');
      const f=await frame(catalog,config,d,line.size,a);
      const prefix=[model,d.color,line.size,a,d.id,d.revision].join('-').replaceAll(' ','-');
      const files=[], originals=[...new Set(ls.filter(l=>l.type==='image').map(l=>l.asset))];
      for(const id of originals)files.push({kind:'original',id,name:id+'-'+assets[id].name,blob:assets[id].blob,label:'Original · '+assets[id].name});
      for(const id of new Set(ls.map(l=>l.font).filter(id=>assets[id]))){
        const font=assets[id];files.push({kind:'font',id,name:id+'-'+(font.filename||font.name),blob:font.blob,label:'Font · '+font.name});
      }
      files.push({kind:'proof',name:prefix+'-proof.png',blob:await blobOf(await proof(f,ls,assets,d.method)),label:'Garment proof'});
      if(d.method==='dtf')files.push({kind:'production',name:prefix+'-300dpi.png',blob:await production(ls,assets),label:'Production PNG'});
      lineFiles.push(...files.map(file=>({...file,area:a})));
      areas.push({area:a,placement:ls.map(l=>({...l,fontName:assets[l.font]?.name||builtins[l.font]||l.font,originalName:assets[l.asset]?.name})),bounds:bounds(ls,d.method)});
    }
    lines.push({variantId:line.variantId,quantity:line.quantity,files:lineFiles,
      properties:{size:line.size,productId:model,color:d.color,method:d.method,instructions:d.note,areas}});
  }
  await submitOrder({lines,designId:d.id,revision:d.revision,approval:approved,quote:q});
}
async function submitOrder(order){
  // TODO Shopify: upload order files, then post variants, quantities and file properties to /cart/add.js.
  const {designId,revision,approval,quote:estimate}=order;
  const {productId,color,method,instructions}=order.lines[0].properties;
  const design={id:designId,revision,color,method,shared:false,qty:{},perSize:{}};
  const manifest={}, lines=[];
  for(const {variantId,quantity,properties,files} of order.lines){
    const {size}=properties;
    design.qty[size]=quantity;
    design.perSize[size]={};
    manifest[variantId]={};
    const areas=properties.areas.map(placement=>{
      const area=placement.area, areaFiles=files.filter(file=>file.area===area);
      design.perSize[size][area]=placement.placement;
      manifest[variantId][area]={
        proof:areaFiles.find(file=>file.kind==='proof')?.name,
        production:areaFiles.find(file=>file.kind==='production')?.name,
        originals:areaFiles.filter(file=>file.kind==='original').map(file=>file.id)
      };
      return {...placement,files:areaFiles};
    });
    const pricing=estimate.lines.find(line=>line.variantId===variantId);
    lines.push({...pricing,...properties,areas,designId,revision,approval,discountPercent:estimate.percent});
  }
  const response=await request('order',{settings:await record('settings-'+productId),design,approved:approval,files:manifest,total:estimate.total});
  const cartOrder={...response,model:productId,color,method,revision,designId,note:instructions,approval,lines};
  const metadata={...cartOrder,lines:lines.map(line=>({...line,areas:line.areas.map(a=>({...a,files:a.files.map(({blob,...f})=>f)}))}))};
  cartOrder.metadata=new Blob([JSON.stringify(metadata,null,2)],{type:'application/json'});
  cart=await record('cart',cartOrder,true);navigate('cart');notify('Added to cart.');
}
function showInfo(id,full=false){
  const m=config.methods[id];
  modal(`<h2>${full?'Artwork Guidelines':'About '+methodNames[id]}</h2>${m.image?`<img alt="${esc(methodNames[id])} print example" src="${esc(m.image)}">`:''}<p>${esc(m.description)}</p>${full?`<h3>Artwork Requirements</h3><p>${esc(config.guidelines)}</p><h3>Important Artwork Notice</h3><p>${esc(config.notice)}</p>`:''}`);
}
async function action(name,value,el){
  const l=layer();
  switch(name){
    case 'customize': case 'return':navigate('studio');break;
    case 'back':navigate('product');break;
    case 'qty':setQty(el.dataset.size,(d.qty[el.dataset.size]||0)+Number(value));break;
    case 'colors':allColors=!allColors;render();break;
    case 'color':
      if(d.color!==value)edit(()=>{d.color=value;if(reason(config,d.method,value)){const valid=Object.keys(methodNames).find(id=>!reason(config,id,value));if(valid)d.method=valid;}});
      break;
    case 'method':if(!reason(config,value,d.color)&&d.method!==value)edit(()=>d.method=value);break;
    case 'position':if(layer())edit(()=>mutateLayers(()=>positionLayer(layer(),value)));break;
    case 'view':modelView=value==='model';render();break;
    case 'chart':{
      const measurements=catalog.garmentMeasurements??catalog.sizes;
      const rows=sizes.map(s=>`<tr><td>${esc(sizeLabel(s))}</td><td>${measurements[s].chestIn}</td><td>${measurements[s].lengthIn??'Pending'}</td></tr>`);
      modal(`<h2>Size Chart</h2><p>Garment measurements in inches</p><table><tr><th>Size</th><th>${catalog.garmentMeasurements?'Laid-flat chest width':'Chest width'}</th><th>${catalog.garmentMeasurements?'Body length':'Length'}</th></tr>${rows.join('')}</table>`);
      break;
    }
    case 'guidelines':showInfo(d.method,true);break;
    case 'info':showInfo(value);break;
    case 'clearPending':if(!config.areas.includes(area)||!catalog.colors[d.color][area])edit(()=>mutateLayers(list=>list.splice(0)));break;
    case 'editSize':size=value;selected=null;render();break;
    case 'area':area=value;selected=null;zoom=1;render();break;
    case 'select':selected=value;render();break;
    case 'text':{
      const font=Object.keys(availableFonts())[0];
      if(!font)throw Error('No studio fonts are currently available.');
      edit(()=>mutateLayers(list=>{
      if(library[font])assets[font]=library[font];
      const entry={...initialLayer('text',4),text:'Your text',color:'#183c40',font,align:'center'};
      list.push(entry);selected=entry.id;
    }));$('[data-field=text]').focus();$('[data-field=text]').select();break;}
    case 'center':case 'reset':case 'duplicate':case 'delete':case 'restore':
      if(l)edit(()=>mutateLayers(list=>{
        const obj=layer();
        if(name==='delete')list.splice(list.indexOf(obj),1);
        if(name==='duplicate'){const copy={...obj,id:crypto.randomUUID()};list.push(copy);selected=copy.id;}
        if(name==='center')Object.assign(obj,{x:0,y:0,position:'Custom'});
        if(name==='restore')delete obj.processed;
        if(name==='reset'){const defaults=initialLayer(obj.type,obj.type==='image'?obj.px/obj.py:4);Object.assign(obj,{...defaults,id:obj.id});}
      }));break;
    case 'background':await lock(async()=>{
      const source=assets[l.asset],blob=await removeBackground(source.blob), id=crypto.randomUUID();
      modal(`<h2>Remove Background</h2><div class="comparison"><figure><figcaption>Original</figcaption><img alt="Original artwork" src="${url(source.blob)}"></figure><figure><figcaption>After removal</figcaption><img alt="Artwork with transparent background" src="${url(blob)}"></figure></div>${btn('Use transparent version','accept-bg','id="accept-bg"')}`);
      $('#accept-bg').onclick=()=>{edit(()=>mutateLayers(()=>{assets[id]={id,name:source.name,blob};layer().processed=id;}));dialog.close();};
    });break;
    case 'zoomIn':case 'zoomOut':zoom=Math.min(3,Math.max(.5,zoom+(name==='zoomIn'?.25:-.25)));$('#zoom-level').textContent=Math.round(zoom*100)+'%';await paint();break;
    case 'fullscreen':setExpanded(!$('.mock').classList.contains('expanded'));break;
    case 'undo':case 'redo':{
      const [from,to]=name==='undo'?[past,future]:[future,past];if(!from.length)break;
      const revision=d.revision;to.push(snapshot());d=from.pop();d.revision=revision;changed();render();break;
    }
    case 'save':await lock(save);break;
    case 'cart':await lock(checkout);break;
    case 'viewcart':navigate('cart');break;
  }
}
function handle(fn){Promise.resolve().then(fn).catch(e=>notify(e.message||String(e)));}
app.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b&&!busy)handle(()=>action(b.dataset.act,b.dataset.value,b));});
app.addEventListener('change',e=>handle(async()=>{
  const el=e.target;
  if(el.dataset.qty){setQty(el.dataset.qty,Number(el.value));return;}
  if(el.dataset.file){await lock(()=>upload([...el.files],el.dataset.file==='replace'));el.value='';return;}
  if(el.id==='size'||el.name==='preview-size'){
    size=el.value;selected=null;render();
    if(el.name==='preview-size')app.querySelector('[name="preview-size"]:checked').focus({preventScroll:true});
    return;
  }
  if(el.id==='shared'){
    if(el.checked&&Object.keys(d.perSize).length){
      el.checked=false;
      modal(`<h2>Apply this size to all sizes?</h2><p>The ${esc(sizeLabel(size))} layout will be used for every size. Undo restores the individual layouts.</p><button id="confirm-shared">Use this layout for all sizes</button>`);
      $('#confirm-shared').onclick=()=>{edit(()=>{d.areas=structuredClone(composition());d.perSize={};d.shared=true;});dialog.close();};
    }else edit(()=>{if(!el.checked)d.perSize=Object.fromEntries(sizes.filter(s=>d.qty[s]||s===size).map(s=>[s,structuredClone(d.areas)]));d.shared=el.checked;});
    return;
  }
  if(el.id==='approve'){approved=el.checked?{revision:d.revision,text:approvalText}:null;render();return;}
  if(el.id==='note'){if(el.value!==d.note)edit(()=>d.note=el.value);return;}
  if(el.id==='font-points'){
    const n=el.valueAsNumber,l=layer();
    if(l?.type==='text'&&Number.isFinite(n)&&n>0&&n<=7200){
      const ratio=n/fontPoints(l);edit(()=>mutateLayers(()=>{l.w*=ratio;l.h*=ratio;}));
    }else render();
    return;
  }
  const key=el.dataset.field;if(!key||['text','color','outlineColor'].includes(key))return;
  if(el.type==='range'){el.dataset.started='';return;}
  if(el.type==='number'){
    if(!validMeasurement(el)){el.value=Number((layer()[key]??(key==='leading'?1:0)).toFixed(3));notify('Enter a valid print measurement.');}
    return;
  }
  const value=el.type==='checkbox'?el.checked:el.value;
  edit(()=>mutateLayers(()=>{
    const l=layer();
    if(key==='outlineEnabled'&&value){l.outlinePt??=2;l.outlineColor??='#ffffff';}
    if(key==='arc'&&value!=='straight')l.arcDegrees??=defaultArcDegrees;
    if(key==='font'&&library[value])assets[value]=library[value];
    l[key]=value;if(['x','y'].includes(key))l.position='Custom';
  }));
}));
function validMeasurement(el){
  const n=el.valueAsNumber;
  return el.validity.rangeOverflow===false&&el.validity.rangeUnderflow===false&&Number.isFinite(n)&&Math.abs(n)<=1000&&(!['w','h'].includes(el.dataset.field)||n>0);
}
app.addEventListener('focusin',e=>{if(e.target.dataset.field||e.target.id==='note')e.target.dataset.started='';});
app.addEventListener('input',e=>{
  const el=e.target,key=el.dataset.field;
  if(el.dataset.qty){
    const qty=Number(el.value);
    if(Number.isSafeInteger(qty)&&qty>=0)setQty(el.dataset.qty,qty,true);
    return;
  }
  const measurement=key&&['number','range'].includes(el.type);
  if(measurement&&!validMeasurement(el))return;
  if(!measurement&&!['text','color','outlineColor'].includes(key)&&el.id!=='note')return;
  if(!el.dataset.started){remember();el.dataset.started='1';}
  changed();
  if(el.id==='note')d.note=el.value;
  else mutateLayers(()=>{
    const l=layer();
    if(measurement){
      const other=key==='w'?'h':key==='h'?'w':null;
      if(other&&l.lock){
        l[other]*=el.valueAsNumber/l[key];
        $('[data-field='+other+']').value=Number(l[other].toFixed(3));
      }
      l[key]=el.valueAsNumber;
      if(key==='x'||key==='y'){l.position='Custom';syncPosition();}
      if(l.type==='image')$('.controls [data-quality]').textContent=quality(l,currentMethod());
    }else l[key]=el.value;
  });
  updateEstimate(quote(catalog,config,d));
  if($('#outlined-bounds'))$('#outlined-bounds').textContent=outlineBounds(layer());
  if(key==='arcDegrees'){
    $('#bend-value').textContent=el.value+'°';
    el.setAttribute('aria-valuetext',el.value+' degrees');
  }
  if(key==='text'&&$('#arc-controls'))$('#arc-controls').innerHTML=arcControls(layer());
  if(key==='text'){const chip=$('.layers [aria-pressed=true]');if(chip)chip.textContent=el.value||'Text';}
  paint().catch(e=>notify(e.message));
});
for(const type of ['dragover','dragleave','drop'])app.addEventListener(type,e=>{
  const drop=e.target.closest('#drop');if(!drop)return;e.preventDefault();drop.classList.toggle('over',type==='dragover');
  if(type==='drop'&&!busy)handle(()=>lock(()=>upload([...e.dataTransfer.files],false)));
});
document.addEventListener('keydown',e=>{if(e.key==='Escape')setExpanded(false);});
function warnBeforeUnload(e){
  if(isDirty()){e.preventDefault();e.returnValue=true;}
}
function chooseTransfer(target,existing,{blocked,review}){
  if(!existing&&!blocked.length&&!review.length)return 'copy';
  const messages=(blocked.length?blocked:review).map(text=>`<li>${esc(text)}</li>`).join('');
  const close=dialog.querySelector(':scope > form button');
  close.textContent='Cancel';dialog.returnValue='';
  modal(`<h2>${existing?'A saved design exists for '+esc(target):'Switch to '+esc(target)+'?'}</h2>
    <p>Your ${esc(model)} design stays saved on this device.</p>
    ${blocked.length?'<p>The current design cannot be copied with these settings.</p>':messages?'<p>When copying this design:</p>':''}
    ${messages?'<ul>'+messages+'</ul>':''}
    <form method="dialog" class="buttons">
      ${existing?'<button value="open">Open saved '+esc(target)+' design</button>':''}
      ${blocked.length?'':'<button value="copy">'+(existing?'Replace '+esc(target)+' draft with current design':'Copy current design')+'</button>'}
    </form>`);
  return new Promise(resolve=>dialog.addEventListener('close',()=>{
    close.textContent='Close';resolve(dialog.returnValue);
  },{once:true}));
}
async function switchStudioProduct(target){
  const destination=productUrl(target);
  if(new URL(destination).origin!==location.origin)throw Error('Device drafts can only move between studio pages on the same origin.');
  const key='design-'+target;
  const [{catalog:next,config:settings},overrides,existing]=await Promise.all([
    request('catalog',undefined,target),record('settings-'+target),record(key)
  ]);
  const plan=planTransfer(d,size,area,next,Object.assign(settings,overrides));
  const choice=await chooseTransfer(target,existing,plan);
  if(choice!=='open'&&choice!=='copy')return;
  // Drain the source autosave queue before writing a different garment key.
  await persistDesign();
  const draft=choice==='open'?{...existing,page:'studio'}:
    {design:plan.design,assets:assetSubset(),area:plan.area,size:plan.size,page:'studio'};
  await writeDraft(key,draft,existing?.design);
  location.assign(destination);
}
window.addEventListener('beforeunload',warnBeforeUnload);
app.addEventListener('change',e=>{
  if(e.target.id!=='catalog-model')return;
  if(page==='studio'){
    const target=e.target.value;e.target.value=model;
    if(target!==model)handle(()=>lock(()=>switchStudioProduct(target)));
    return;
  }
  if(isDirty()&&!window.confirm('Your latest changes are still unsaved. Leave this product?')){
    e.target.value=model;return;
  }
  window.removeEventListener('beforeunload',warnBeforeUnload);
  location.href=productUrl(e.target.value);
});
try{
  const defaultLimits=structuredClone(config.limits);
  Object.assign(config,await record('settings-'+model));
  library=await record('fonts')||{};
  disabledFonts=await record('disabled-fonts')||[];
  if(isOperator){
    const {operator}=await import('./operator.mjs');await operator({app,config,catalog,defaultLimits,request,library,disabledFonts,esc,notify,model});
  }else{
    const saved=await record(timeKey);
    const settingsLink=document.createElement('a');
    settingsLink.textContent='Studio settings';
    settingsLink.href=operatorUrl(model);
    const footer=document.createElement('footer');footer.className='wrap';
    footer.append(settingsLink);app.after(footer);
    if(saved){storedDesign={id:saved.design.id,revision:saved.design.revision};d=saved.design;savedRevision=d.revision;assets=saved.assets;area=saved.area;size=saved.size;page=saved.page==='studio'?'studio':'product';}
    cart=await record('cart')||[];render();
  }
}catch(e){
  if(!isOperator)render();
  notify('Local storage could not be opened. '+e.message);
}
