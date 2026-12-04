import {areaNames,colorLabel,methodNames,sizeLabel,reason,limits,fits,layersFor,stockFor} from './rules.mjs';

// Keep the source in inches. Only a matching garment size and placement can
// receive a size-specific layout; the caller handles conflicts before writing.
export function planTransfer(source,size,area,catalog,config){
  const design=structuredClone(source);
  const sizes=Object.keys(catalog.sizes), blocked=new Set(), review=new Set();
  if(!catalog.colors[design.color]){
    design.color=catalog.palette[0].name;
    review.add(`${colorLabel(source.color)} is unavailable. Use ${colorLabel(design.color)} on ${catalog.model}.`);
  }
  const unavailable=reason(config,design.method,design.color);
  if(unavailable)blocked.add(`${methodNames[design.method]}: ${unavailable}`);
  for(const s of new Set([...Object.keys(design.qty),...Object.keys(design.perSize)])){
    if(!sizes.includes(s)){
      if(design.qty[s]>0||Object.hasOwn(design.perSize,s))
        blocked.add(`Size ${sizeLabel(s)} with a quantity or individual artwork is unavailable.`);
      delete design.qty[s];delete design.perSize[s];
    }else if(design.qty[s]>stockFor(config,catalog.variants.find(v=>v.o[0]===design.color&&v.o[1]===s))){
      review.add(`Review the quantity for ${sizeLabel(s)} against the target garment’s stock.`);
    }
  }
  const views=catalog.colors[design.color];
  for(const comp of [design.areas,...Object.values(design.perSize)]){
    for(const [a,ls] of Object.entries(comp)){
      if(ls.length&&(!config.areas.includes(a)||!views[a]))
        blocked.add(`${areaNames[a]??a} artwork has no enabled photographed placement on ${catalog.model} in ${colorLabel(design.color)}.`);
    }
  }
  const previewSize=sizes.includes(size)?size:sizes[0];
  if(previewSize!==size)review.add(`Preview size ${sizeLabel(size)} is unavailable. Open ${sizeLabel(previewSize)} instead.`);
  const previewArea=config.areas.includes(area)&&views[area]?area:config.areas.find(a=>views[a])??config.areas[0];
  if(area!==previewArea)review.add(`${areaNames[area]??area} is unavailable. Open ${areaNames[previewArea]} instead.`);
  for(const s of new Set([previewSize,...sizes.filter(k=>design.qty[k]>0||design.perSize[k])])){
    for(const [a,ls] of Object.entries(layersFor(design,s))){
      if(config.areas.includes(a)&&ls.some(l=>!fits(l,limits(catalog,config,s,a),design.method)))
        review.add(`Artwork exceeds the ${sizeLabel(s)} ${areaNames[a]} print boundary. Its dimensions and offsets will be kept for editing.`);
    }
  }
  design.id=crypto.randomUUID();design.revision=1;
  return {design,size:previewSize,area:previewArea,blocked:[...blocked],review:[...review]};
}
