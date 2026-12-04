export const methodNames = {
  dtf: 'DTF', embroidery: 'Embroidery', sublimation: 'Sublimation',
  puff: 'Puff', glitter: 'Glitter', glitterPuff: '3D Glitter Puff'
};
export const areaNames = {front:'Front', back:'Back', 'left-sleeve':'Left Sleeve', 'right-sleeve':'Right Sleeve', pocket:'Pocket', 'left-cuff':'Left Cuff', 'right-cuff':'Right Cuff'};
export const approvalText = 'I have reviewed my artwork, print size, placement, background, and image quality. I approve the finalized design for production.';
export const sizeLabel = size => ({Small:'S', Medium:'M', Large:'L', 'X large':'XL'})[size] || size;
export const colorLabel = color => color === 'Midnighth' ? 'Midnight' : color;
export function reason(config, method, color) {
  const entry = config.methods[method];
  if (!entry) return 'Unknown print method.';
  if (method === 'sublimation' && (config.polyester < 80 || !entry.colors.includes(color))) return 'Requires an approved white or light color and at least 80% polyester.';
  if (!entry.enabled) return 'Unavailable for this garment.';
  if (entry.colors.length && !entry.colors.includes(color)) return 'Unavailable in this garment color.';
  return '';
}
export function layersFor(design, size) {
  return design.shared ? design.areas : design.perSize[size] || design.areas;
}
export function stockFor(config,variant) {
  return variant ? config.stock?.[variant.o[0]]?.[variant.o[1]] ?? variant.stock : 0;
}
// Thickness is the visible border outside the fill, in typographic points.
export function outlineIn(layer,method){
  return method==='dtf'&&layer.type==='text'&&layer.outlineEnabled ? layer.outlinePt/72 : 0;
}
export const defaultArcDegrees=70;
export function arcRadians(layer,method){
  if(method!=='dtf'||layer.type!=='text'||!['up','down'].includes(layer.arc)||/[\r\n]/.test(layer.text))return 0;
  const degrees=Math.max(1,Math.min(120,layer.arcDegrees??defaultArcDegrees));
  return degrees*Math.PI/180*(layer.arc==='up'?1:-1);
}
// Keep the original design box and add the sagitta of its circular baseline.
// This physical envelope is also available to the server without loading fonts.
export function layerBox(layer,method){
  const sweep=Math.abs(arcRadians(layer,method)),pad=2*outlineIn(layer,method);
  const rise=sweep?2*layer.w*Math.sin(sweep/4)**2/sweep:0;
  return {w:layer.w+pad,h:layer.h+rise+pad};
}
export function extent(layer,method) {
  const {w,h}=layerBox(layer,method);
  const angle = layer.rotation * Math.PI / 180;
  const dx = Math.abs(Math.cos(angle)), dy = Math.abs(Math.sin(angle));
  return {w:dx*w+dy*h, h:dy*w+dx*h};
}
export function bounds(layers,method) {
  const edges = layers.map(layer => {
    const {w,h} = extent(layer,method);
    return [layer.x-w/2, layer.y-h/2, layer.x+w/2, layer.y+h/2];
  });
  const left = Math.min(...edges.map(e => e[0])), top = Math.min(...edges.map(e => e[1]));
  return {left,top,w:Math.max(...edges.map(e => e[2]))-left,h:Math.max(...edges.map(e => e[3]))-top};
}
export function limits(catalog, config, size, area) {
  const garment = catalog.sizes[size];
  const [w,h] = config.limits[area];
  const scale = Math.min(1, garment.chestIn / 20.25);
  return {w:w*scale, h:h*scale};
}
export function fits(layer, limit,method) {
  const {w,h} = extent(layer,method);
  return Math.abs(layer.x)*2+w <= limit.w+.00001 && Math.abs(layer.y)*2+h <= limit.h+.00001;
}
export function quality(layer, method) {
  if (layer.type !== 'image') return '';
  const x = Math.floor(layer.px/layer.w), y = Math.floor(layer.py/layer.h);
  const min = Math.min(x,y);
  const label = min >= method.highPpi ? 'High Quality' : min >= method.lowPpi ? 'Quality Warning / Review Required' : 'Low Resolution — use a smaller print or a larger image';
  return label+' · '+x+' × '+y+' PPI';
}
export function quote(catalog, config, design) {
  const result = {lines:[], errors:[], quantity:0, garments:0, print:0, additional:0, surcharge:0};
  const method = config.methods[design.method];
  const blocked = reason(config, design.method, design.color);
  if (blocked) result.errors.push(blocked);
  for (const [size,qty] of Object.entries(design.qty)) {
    if (!qty) continue;
    const variant = catalog.variants.find(v => v.o[0] === design.color && v.o[1] === size);
    if (!variant || !Number.isSafeInteger(qty) || qty < 0 || qty > stockFor(config,variant)) {
      result.errors.push('Check available stock for '+sizeLabel(size)+'.');
      continue;
    }
    const areas = Object.entries(layersFor(design,size)).filter(([,layers]) => layers.length);
    if (!areas.length) result.errors.push('Add artwork or text for size '+sizeLabel(size)+'.');
    let first = 0, extra = 0;
    for (const [index,[area,layers]] of areas.entries()) {
      if (!config.areas.includes(area) || !catalog.colors[design.color]?.[area]) {
        result.errors.push(sizeLabel(size)+' / '+(areaNames[area]||area)+': placement unavailable. Review the saved artwork for this size before ordering.');
        continue;
      }
      const limit = limits(catalog,config,size,area);
      for (const l of layers) {
        if(design.method==='dtf'&&l.type==='text'&&l.outlineEnabled&&
          (!Number.isFinite(l.outlinePt)||l.outlinePt<=0||!/^#[a-f\d]{6}$/i.test(l.outlineColor)))
          result.errors.push('Choose an outline color and a positive thickness for '+areaNames[area]+'.');
        if (![l.x,l.y,l.w,l.h,l.rotation].every(Number.isFinite) || l.w<=0 || l.h<=0 || !fits(l,limit,design.method))
          result.errors.push(sizeLabel(size)+' '+areaNames[area]+': move or resize the design inside the print boundary.');
        if (l.type === 'text' ? !l.text?.trim() : l.type !== 'image' || !l.asset) result.errors.push('Complete the artwork for '+areaNames[area]+'.');
      }
      const b = bounds(layers,design.method);
      const charge = method.charges[area] + Math.round(b.w*b.h*method.squareInchCents);
      if (index === 0) first = charge;
      else extra += charge;
    }
    const surcharge = config.surcharges[size] || 0;
    const base = method.baseCents + (config.colorCents[design.color] || 0);
    result.quantity += qty;
    result.garments += qty*base;
    result.print += qty*first;
    result.additional += qty*extra;
    result.surcharge += qty*surcharge;
    result.lines.push({variantId:variant.id, size, quantity:qty, unitCents:base+first+extra+surcharge});
  }
  if (!result.quantity) result.errors.push('Choose at least one item.');
  const tier = config.tiers.filter(t => t.min<=result.quantity).at(-1);
  result.percent = tier?.percent || 0;
  result.subtotal = result.garments+result.surcharge+result.print+result.additional;
  result.savings = Math.round(result.subtotal*result.percent/100);
  result.total = result.subtotal-result.savings;
  let cumulative=0,allocated=0;
  for(const line of result.lines){
    line.subtotal=line.unitCents*line.quantity;
    cumulative+=line.subtotal;
    const totalDiscount=Math.round(cumulative*result.percent/100);
    line.savings=totalDiscount-allocated;
    line.total=line.subtotal-line.savings;
    allocated=totalDiscount;
  }
  result.errors = [...new Set(result.errors)];
  return result;
}
