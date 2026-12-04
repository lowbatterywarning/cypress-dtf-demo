import {arcRadians,bounds,layerBox,limits,outlineIn} from './rules.mjs';

export function database() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('cypress-design-studio-revision-02',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('records');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
export async function record(key, value, append=false) {
  const db=await database();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('records',value===undefined?'readonly':'readwrite');
      const store=tx.objectStore('records');
      const request=append||value===undefined?store.get(key):store.put(value,key);
      let items;
      if(append)request.onsuccess=()=>{items=[...(request.result||[]),value];store.put(items,key);};
      tx.oncomplete=()=>resolve(append?items:request.result);
      tx.onabort=()=>reject(tx.error||Error('Could not access local storage.'));
    });
  } finally {db.close();}
}
// Compare and write in one transaction. A late autosave from another tab
// must not resurrect a design that the customer has explicitly replaced.
export async function writeDraft(key,draft,expected){
  const db=await database();
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('records','readwrite'),store=tx.objectStore('records');
      const read=store.get(key);
      read.onsuccess=()=>{
        const current=read.result?.design;
        if(current?.id!==expected?.id||current?.revision!==expected?.revision){tx.abort();return;}
        store.put(draft,key);
      };
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error??Error('The saved draft changed in another tab. Review it before continuing.'));
    });
  }finally{db.close();}
}
export const canvas=(w,h)=>{
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(w)); c.height=Math.max(1,Math.round(h)); return c;
};
export const blobOf=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Image export failed.')),'image/png'));
const images=new Map(), urls=new WeakMap(), fonts=new Map();
export function url(blob){
  if(!urls.has(blob))urls.set(blob,URL.createObjectURL(blob));
  return urls.get(blob);
}
export function image(src) {
  if(!images.has(src)){
    const img=new Image(); img.src=src;
    images.set(src,img.decode().then(()=>img).catch(()=>{images.delete(src);throw Error('Could not read the image. Choose a PNG or JPEG.');}));
  }
  return images.get(src);
}
export async function loadFont(asset) {
  if(!fonts.has(asset.id)){
    const face=new FontFace(asset.id,'url('+url(asset.blob)+')');
    fonts.set(asset.id,face.load().then(loaded=>document.fonts.add(loaded)).catch(e=>{fonts.delete(asset.id);throw e;}));
  }
  await fonts.get(asset.id);
}
export const builtins={'Poppins':'Poppins', 'Georgia':'Crimson Text', 'Courier New':'Courier Prime', 'Whisper':'Whisper'};
export async function frame(catalog,config,design,size,area,onModel=false) {
  const productView=catalog.colors[design.color][area];
  const view=onModel?productView.modelView:productView, photo=await image(view.image);
  const width=800, height=width*photo.naturalHeight/photo.naturalWidth;
  const garment=catalog.sizes[size];
  const limit=limits(catalog,config,size,area);
  const measured=catalog.garmentMeasurements?.[size];
  if(view.underarmX && measured){
    const [left,right]=view.underarmX;
    const photoScale=width/photo.naturalWidth;
    const inch=(right-left)*photoScale/measured.chestIn;
    // Keep a shared design's origin the same physical distance below the collar,
    // even when a smaller size has a tighter allowed print boundary.
    const y=view.collarY*height+(3+config.limits[area][1]/2)*inch;
    return {photo,width,height,inch,x:(left+right)/2*photoScale,y,limit};
  }
  const inch=width/(view.photoWidthIn ? view.photoWidthIn*(garment.sleevePreviewScale||1) : garment.chestIn/view.chestFraction);
  const centerX=view.centerX??view.fabric.reduce((sum,p)=>sum+p[0],0)/view.fabric.length;
  const centerY=view.centerY ?? (view.collarY!=null ? (view.collarY*height+(3+limit.h/2)*inch)/height : (Math.min(...view.fabric.map(p=>p[1]))+Math.max(...view.fabric.map(p=>p[1])))/2);
  return {photo,width,height,inch,x:width*centerX,y:height*centerY,limit};
}
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
function curvedLayout(ctx,l,method,sweep){
  ctx.textAlign='left';ctx.letterSpacing='0px';
  const lines=Array.from(graphemes.segment(l.text),part=>part.segment);
  const runs=lines.map(letter=>ctx.measureText(letter));
  const gap=100*(l.tracking??0);
  const advance=Math.max(1,runs.reduce((total,r)=>total+r.width+gap,0)-gap);
  const radius=advance/Math.abs(sweep),direction=Math.sign(sweep);
  let cursor=0,left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  const positions=runs.map(r=>{
    const half=r.width/2,angle=((cursor+half)/advance-.5)*sweep;
    cursor+=2*half+gap;
    const cos=Math.cos(angle),sin=Math.sin(angle);
    const x=direction*radius*sin-half*cos,y=direction*radius*(1-cos)-half*sin;
    for(const u of [-r.actualBoundingBoxLeft,r.actualBoundingBoxRight]){
      for(const v of [-r.actualBoundingBoxAscent,r.actualBoundingBoxDescent]){
        const px=x+u*cos-v*sin,py=y+u*sin+v*cos;
        left=Math.min(left,px);right=Math.max(right,px);
        top=Math.min(top,py);bottom=Math.max(bottom,py);
      }
    }
    return {x,y,angle};
  });
  const font=ctx.measureText('Mg'),pad=2*outlineIn(l,method);
  const height=layerBox(l,method).h-pad;
  const scale=Math.min(l.w/Math.max(advance,right-left),l.h/(font.fontBoundingBoxAscent+font.fontBoundingBoxDescent||125),height/Math.max(1,bottom-top));
  const offset=l.align==='left'?-l.w/(2*scale)-left:l.align==='right'?l.w/(2*scale)-right:-(left+right)/2;
  for(const p of positions){p.x+=offset;p.y-=(top+bottom)/2;}
  return {lines,positions,scale};
}
export function textLayout(ctx,l,method) {
    const lines=l.text.split('\n');
    ctx.font='100px "'+(builtins[l.font]||l.font)+'"';
    ctx.letterSpacing=((l.tracking??0)*100)+"px";
    ctx.textAlign=l.align;ctx.textBaseline='alphabetic';
    const sweep=arcRadians(l,method);
    if(sweep&&l.text.length)return curvedLayout(ctx,l,method,sweep);
    const runs=lines.map(t=>ctx.measureText(t));
    let width=Math.max(1,...runs.map(r=>r.width));
    // Use the same font metrics and line box in the editor, proof and print.
    const metric=ctx.measureText('Mg');
    const ascent=metric.fontBoundingBoxAscent||100, descent=metric.fontBoundingBoxDescent||25;
    const lineHeight=(ascent+descent)*(l.leading??1);
    const height=ascent+descent+lineHeight*(lines.length-1);
    let top=-height/2,bottom=height/2;
    const baselines=lines.map((_,i)=>(i-(lines.length-1)/2)*lineHeight+(ascent-descent)/2);
    const outlined=outlineIn(l,method)>0;
    if(outlined){
      // Italics, script capitals and accents can extend past their advance or line box.
      runs.forEach((r,i)=>{
        width=Math.max(width,r.actualBoundingBoxLeft+r.actualBoundingBoxRight);
        top=Math.min(top,baselines[i]-r.actualBoundingBoxAscent);
        bottom=Math.max(bottom,baselines[i]+r.actualBoundingBoxDescent);
      });
    }
    const scale=Math.min(l.w/width,l.h/(bottom-top)),half=l.w/(2*scale);
    const anchor=l.align==='center'?0:l.align==='left'?-half:half;
    const positions=runs.map((r,i)=>({
      x:outlined?Math.max(-half+r.actualBoundingBoxLeft,Math.min(anchor,half-r.actualBoundingBoxRight)):anchor,
      y:baselines[i]-(top+bottom)/2
    }));
    return {lines,positions,scale};
}
export async function drawLayer(ctx,l,assets,method) {
  const bitmap=l.type==='image'?await image(url(assets[l.processed||l.asset].blob)):null;
  if(!bitmap){
    if(assets[l.font]) await loadFont(assets[l.font]);
    else if(builtins[l.font]) await document.fonts.load('100px "'+builtins[l.font]+'"');
  }
  ctx.save(); ctx.translate(l.x,l.y); ctx.rotate(l.rotation*Math.PI/180);
  if(bitmap)ctx.drawImage(bitmap,-l.w/2,-l.h/2,l.w,l.h);
  else{
    const {lines,positions,scale}=textLayout(ctx,l,method);
    ctx.fillStyle=l.color;
    ctx.scale(scale,scale);
    const border=outlineIn(l,method);
    const paint=operation=>lines.forEach((line,i)=>{
      const {x,y,angle}=positions[i];
      if(angle===undefined){ctx[operation](line,x,y);return;}
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx[operation](line,0,0);ctx.restore();
    });
    if(border){
      ctx.lineWidth=2*border/scale;ctx.lineJoin='round';ctx.strokeStyle=l.outlineColor;
      paint('strokeText');
    }
    paint('fillText');
  }
  ctx.restore();
}
export async function proof(frame,layers,assets,method) {
  const c=canvas(frame.width,frame.height), ctx=c.getContext('2d');
  ctx.drawImage(frame.photo,0,0,c.width,c.height);
  ctx.translate(frame.x,frame.y);ctx.scale(frame.inch,frame.inch);
  for(const l of layers)await drawLayer(ctx,l,assets,method);
  return c;
}
export async function production(layers,assets) {
  const b=bounds(layers,'dtf');
  const pixels=layers.some(l=>outlineIn(l,'dtf')||arcRadians(l,'dtf'))?Math.ceil:Math.round;
  const c=canvas(pixels(b.w*300),pixels(b.h*300)), ctx=c.getContext('2d');
  ctx.scale(300,300); ctx.translate(-b.left,-b.top);
  for(const l of layers) await drawLayer(ctx,l,assets,'dtf');
  return setPngDensity(await blobOf(c),300);
}
// Replace only the edge-connected, nearly uniform background. Enclosed details survive.
export async function removeBackground(blob) {
  const img=await image(url(blob));
  const w=img.naturalWidth,h=img.naturalHeight,c=canvas(w,h),ctx=c.getContext('2d');
  ctx.drawImage(img,0,0);
  const pixels=ctx.getImageData(0,0,w,h), d=pixels.data;
  const corners=[0,w-1,(h-1)*w,h*w-1].map(i=>Array.from(d.slice(i*4,i*4+4)));
  const close=(a,b)=>a.every((n,i)=>Math.abs(n-b[i])<=22);
  const bg=corners.map(value=>({value,count:corners.filter(other=>close(value,other)).length})).sort((a,b)=>b.count-a.count)[0];
  if(bg.value[3]===0 || bg.count<2)throw Error('No consistent edge background found. Use a transparent PNG.');
  const seen=new Uint8Array(w*h), queue=new Uint32Array(w*h); let head=0,tail=0;
  function add(i){
    if(seen[i])return;
    seen[i]=1;
    const j=i*4;
    if(!bg.value.every((v,k)=>Math.abs(d[j+k]-v)<=22))return;
    d[j+3]=0;queue[tail++]=i;
  }
  for(let x=0;x<w;x++){add(x);add((h-1)*w+x);}
  for(let y=0;y<h;y++){add(y*w);add((y+1)*w-1);}
  while(head<tail){
    const i=queue[head++];
    if(i%w)add(i-1);if(i%w<w-1)add(i+1);if(i>=w)add(i-w);if(i+w<w*h)add(i+w);
  }
  if(tail===w*h)throw Error('The whole image matches the background. Keep the original or upload another image.');
  ctx.putImageData(pixels,0,0);return blobOf(c);
}
  async function setPngDensity(blob, dpi) {
    // Canvas supplies its own density. Replace pHYs, or insert it after IHDR.
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const density = new Uint8Array(21);
    const header = new DataView(density.buffer);
    header.setUint32(0, 9);
    density.set([112, 72, 89, 115], 4); // pHYs
    const pixelsPerMeter = Math.round(dpi / .0254);
    header.setUint32(8, pixelsPerMeter);
    header.setUint32(12, pixelsPerMeter);
    density[16] = 1;
    let crc = 0xffffffff;
    for (const byte of density.subarray(4, 17)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    header.setUint32(17, crc ^ 0xffffffff);
    for (let offset = 33; offset + 12 <= bytes.length;) {
      const end = offset + view.getUint32(offset) + 12;
      const type = view.getUint32(offset + 4);
      if (type === 0x70485973) {
        return new Blob([bytes.subarray(0, offset), density, bytes.subarray(end)], { type: 'image/png' });
      }
      if (type === 0x49444154) break; // IDAT
      offset = end;
    }
    return new Blob([bytes.subarray(0, 33), density, bytes.subarray(33)], { type: 'image/png' });
  }
