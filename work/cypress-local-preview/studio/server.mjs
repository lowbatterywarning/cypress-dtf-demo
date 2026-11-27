import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { areaNames, methodNames, quote, approvalText } from './rules.mjs';

const descriptions = {
  dtf:'DTF printing is ideal for full-color designs, logos, photographs, and detailed artwork. It can be applied to most cotton, polyester, and blended fabrics. Please upload high-resolution artwork, preferably a transparent PNG at 300 DPI at the intended print size. Remove all unwanted backgrounds before ordering.',
  embroidery:'Embroidery works best with simple logos, bold lettering, and solid colors. Avoid extremely small text, thin lines, gradients, and intricate details. Artwork must be digitized before production. Colors are limited to available thread colors. Minor design adjustments may be required, and additional digitizing fees may apply.',
  sublimation:'Sublimation is available only on approved white or light-colored garments containing at least 80% polyester. For the best results, 100% polyester is recommended. This method is not suitable for standard cotton or dark-colored garments. White ink is not available.',
  puff:'Puff printing creates a raised, three-dimensional effect. Single-color designs only. Please use bold fonts, thick lines, and simple shapes. Thin lines, gradients, photographs, small lettering, and intricate details are not supported.',
  glitter:'Glitter printing adds a sparkling finish to your design. Simple shapes, bold lettering, and clearly defined edges are recommended. Avoid extremely thin lines and small details. Upload high-resolution artwork with a transparent background.',
  glitterPuff:'3D Glitter Puff combines a raised texture with a sparkling finish. Use single-color designs with bold lettering, thick lines, and simple shapes. Avoid gradients, photographs, small lettering, and intricate details.'
};
const artwork = 'Please upload high-resolution artwork, preferably a transparent PNG at 300 DPI at the intended print size. Low-resolution artwork may result in blurry or pixelated prints.';
export function defaults(catalog) {
  const areas = Object.keys(catalog.colors[Object.keys(catalog.colors)[0]]).filter(a=>areaNames[a]);
  const limits = Object.fromEntries(areas.map(a=>[a, a.endsWith('cuff')?[2.5,1.35]:a.endsWith('sleeve')?(catalog.model==='6014'?[3.15,12]:[4,4]):[10,12]]));
  const methods = Object.fromEntries(Object.keys(methodNames).map(id=>{
    const entry = catalog.methods[id], rates = entry?.rates || {};
    const base = rates.garmentCents ?? 1200;
    const charges = Object.fromEntries(areas.map(a=>[a, rates.placements?.[a] ?? (a==='front' && rates.frontWithGarmentCents!=null ? Math.max(0,rates.frontWithGarmentCents-base) : a.includes('sleeve')?400:300)]));
    return [id,{enabled:!!entry, description:descriptions[id], guidance:descriptions[id].split('. ')[0]+'.', image:'', colors:[],
      baseCents:base, charges, squareInchCents:0, highPpi:300, lowPpi:150}];
  }));
  return {methods, areas, limits, tiers:catalog.bulkDiscounts, polyester:0, colorCents:{},stock:{},
    surcharges:Object.fromEntries(Object.keys(catalog.sizes).map(s=>[s,s==='3XL'?475:0])),
    guidelines:artwork, notice:'Your artwork will be produced as finalized in the Design Studio. Please make sure all unwanted backgrounds are removed before placing your order. Any remaining background may be included in the final print.',
    disclaimer:'Digital mockups are provided for visual reference only. Minor variations in print size, placement, and color may occur depending on the garment size, material, and production process.'};
}
function validate(c,catalog) {
  const check=(valid,msg)=>{if(!valid) throw Error(msg);};
  const amount=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000;
  const nonempty=s=>typeof s==='string'&&!!s.trim();
  const areas=Object.keys(catalog.colors[Object.keys(catalog.colors)[0]]);
  check(Object.keys(c.limits).every(key=>areas.includes(key)), 'Unknown print area.');
  check(Array.isArray(c.areas)&&c.areas.length&&c.areas.every(a=>areas.includes(a)), 'Choose supported print areas.');
  for(const a of areas) check(Array.isArray(c.limits[a])&&c.limits[a].length===2&&c.limits[a].every((n,i)=>Number.isFinite(n)&&n>0&&n<=defaults(catalog).limits[a][i]),'Print limits must fit the configured garment area: '+a);
  check(c.tiers?.[0]?.min===1&&c.tiers[0].percent===0&&c.tiers.every((t,i)=>Number.isSafeInteger(t.min)&&(!i||t.min>c.tiers[i-1].min)&&Number.isFinite(t.percent)&&t.percent>=0&&t.percent<=100&&(!i||t.percent>=c.tiers[i-1].percent)), 'Check increasing discount tiers starting at 1 / 0%.');
  for(const id of Object.keys(methodNames)){
    const m=c.methods[id];
    check(m&&typeof m.enabled==='boolean'&&nonempty(m.description)&&nonempty(m.guidance),'Add a description and artwork requirements for '+methodNames[id]+'.');
    check(!m.image||/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(m.image),'Choose a PNG, JPEG or WebP example photo.');
    check(Array.isArray(m.colors)&&m.colors.every(color=>catalog.colors[color]),'Check allowed colors.');
    check(amount(m.baseCents)&&amount(m.squareInchCents)&&areas.every(a=>amount(m.charges[a])),'Enter nonnegative rates in cents.');
    check(Number.isInteger(m.lowPpi)&&m.lowPpi>0&&Number.isInteger(m.highPpi)&&m.highPpi>=m.lowPpi,'Check PPI thresholds.');
  }
  check(Object.entries(c.surcharges).every(([s,n])=>catalog.sizes[s]&&amount(n))&&Object.entries(c.colorCents).every(([k,n])=>catalog.colors[k]&&amount(n)),'Check garment surcharges.');
  check(Object.entries(c.stock||{}).every(([color,entries])=>catalog.colors[color]&&Object.entries(entries).every(([size,n])=>catalog.sizes[size]&&amount(n))),'Check stock by color and size.');
  check(Number.isFinite(c.polyester)&&c.polyester>=0&&c.polyester<=100,'Enter fabric polyester percentage.');
  check([c.guidelines,c.notice,c.disclaimer].every(nonempty),'Complete the customer guidance.');
}
async function body(req) {
  const chunks=[]; let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if(size>6000000) throw Error('Request too large. Use a smaller method photo.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}
export function isLocalOperator(req) {
  return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host);
}

export async function studioApi(catalogs, directory, publicOrigin) {
  const site = publicOrigin === undefined ? null : new URL(publicOrigin);
  if (site && (site.protocol !== 'https:' || site.origin !== publicOrigin)) {
    throw Error('CYPRESS_STUDIO_PUBLIC_ORIGIN must be an exact HTTPS origin.');
  }
  const settings={};
  const fonts = new Map();
  let hiddenFonts = [];
  for(const [id,catalog] of Object.entries(catalogs)){
    if (site) { settings[id]=defaults(catalog); continue; }
    try { settings[id]=JSON.parse(await readFile(path.join(directory,id+'.json'),'utf8')); validate(settings[id],catalog); }
    catch(e){if(e.code!=='ENOENT')throw e; settings[id]=defaults(catalog);}
  }
  return async (req,res)=>{
    const send=(status,data)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data));
    const [, ,model,action]=req.url.split('?')[0].split('/');
    const catalog=catalogs[model];
    if(!catalog)return send(404,{error:'Unknown product.'});
    try{
      if(req.method==='GET'&&action==='catalog')return send(200,{catalog,config:settings[model],hosted:!!site});
      if(site && action==='fonts' && req.method==='GET')return send(200,{fonts:[...fonts.values()],hiddenFonts});
      if(action==='settings' && !site && !isLocalOperator(req))return send(404,{error:'Unknown operation.'});
      const validOrigin = site
        ? req.headers.origin === site.origin && req.headers.host === site.host
        : req.headers.origin === 'http://' + req.headers.host;
      if(req.method!=='POST'||!validOrigin)return send(403,{error:'Open the product page to make changes.'});
      const data=await body(req);
      if(site && action==='fonts'){
        const {add,remove,hidden}=data;
        if(add){
          if(fonts.size>=12 || !/^Font[a-f0-9]{32}$/.test(add.id) || fonts.has(add.id) ||
             typeof add.filename!=='string' || add.filename.length>150 || !/\.(ttf|otf)$/i.test(add.filename) ||
             typeof add.bytes!=='string' || add.bytes.length>4000000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(add.bytes))
            throw Error('Choose a TTF or OTF under 3 MB. The demo supports 12 uploaded fonts.');
          const signature=Buffer.from(add.bytes.slice(0,8),'base64').readUInt32BE();
          if(![0x00010000,0x4f54544f].includes(signature))throw Error('Invalid font file.');
          fonts.set(add.id,{id:add.id,filename:add.filename,bytes:add.bytes});
        }else if(remove)fonts.delete(remove);
        else if(Array.isArray(hidden)&&hidden.length<=4&&hidden.every(f=>['Poppins','Georgia','Courier New','Whisper'].includes(f)))hiddenFonts=hidden;
        else throw Error('Invalid font settings.');
        return send(200,{ok:true});
      }
      if(action==='settings'){
        validate(data,catalog);
        if(site){settings[model]=data;return send(200,{ok:true});}
        await mkdir(directory,{recursive:true});
        const dest=path.join(directory,model+'.json'), tmp=dest+'.'+randomUUID();
        await writeFile(tmp,JSON.stringify(data)); await rename(tmp,dest); settings[model]=data;
        return send(200,{ok:true});
      }
      if(action==='order'){
        const {design,approved,files}=data;
        const q=quote(catalog,settings[model],design);
        if(q.errors.length)throw Error(q.errors[0]);
        if(approved?.revision!==design.revision||approved?.text!==approvalText||!design.id||!Number.isSafeInteger(design.revision))throw Error('Review and approve this design revision.');
        if(q.total!==data.total)throw Error('Pricing changed. Reload and review the order.');
        for(const line of q.lines){
          const areas=design.shared?design.areas:design.perSize[line.size]||design.areas;
          for(const [a,layers] of Object.entries(areas)){
            if(!layers.length)continue;
            const f=files[line.variantId]?.[a];
            if(!f?.proof||design.method==='dtf'&&!f.production||layers.some(l=>l.type==='image'&&!f.originals?.includes(l.asset))) throw Error('Generate the required files for '+line.size+' '+a+'.');
          }
        }
        return send(200,{id:randomUUID(), approvedAt:new Date().toISOString(),quote:q});
      }
      return send(404,{error:'Unknown operation.'});
    }catch(error){return send(400,{error:error.message});}
  };
}
