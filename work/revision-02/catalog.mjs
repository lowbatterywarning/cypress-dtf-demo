import photographs from './views.json' with {type:'json'};
// Center and scale coordinates refer to the verified source photo, in image fractions.
// Limits and fixture variants are for merchant review; they do not authorize production.
const wearSizes={Small:18,Medium:20.25,Large:22,'X large':24,'2XL':26,'3XL':28};
const products=[
  {model:'18000',brand:'Gildan',title:'Heavy Blend Crewneck Sweatshirt',limit:[9,10],sizes:wearSizes,base:1800},
  {model:'18500',brand:'Gildan',title:'Heavy Blend Hoodie',limit:[8,6],sizes:wearSizes,base:2200},
  {model:'Q800',brand:'Q-Tees',title:'Promotional Tote',limit:[10,10],sizes:{'One Size':20.25},base:600},
  {model:'112FP',brand:'Richardson',title:'Five-Panel Trucker Cap',limit:[3.5,1.8],sizes:{'Adjustable':20.25},base:1000},
  {model:'6886',brand:'Augusta Sportswear',title:'Match-Up Basketball Jersey',limit:[6,9],sizes:wearSizes,base:1600}
];
export function reviseCatalogs(catalogs){
  for(const [id,c] of Object.entries(catalogs)){
    const long=id==='6014';
    c.title=long?'Heavyweight Long Sleeve T-Shirt':'Adult Heavyweight T-Shirt';c.brand='Comfort Colors';
    c.expected=['front','back','left-sleeve','right-sleeve',...(long?['left-cuff','right-cuff']:[])];
    for(const [color,views] of Object.entries(c.colors)){
      if(!long){
        delete views.back;
        const verified=photographs.C1717[color];
        if(verified?.front?.modelView)views.front.modelView=verified.front.modelView;
        if(verified?.back)views.back=verified.back;
      }
      for(const side of c.expected.filter(k=>k.includes('-')))delete views[side];
      if(long&&color==='Watermelon')views.front.modelView={image:'/photos/6014/watermelon.jpg',centerX:.51,centerY:.47,photoWidthIn:43};
    }
    if(!long){
      // Recommended artwork dimensions in inches, independent of operator print limits.
      c.recommendedPrintSizes={
        Small:{fullWidth:10.25,chest:3.8,sleeve:3.8},
        Medium:{fullWidth:10.5,chest:3.8,sleeve:3.8},
        Large:{fullWidth:10.75,chest:4,sleeve:4},
        'X large':{fullWidth:11,chest:4,sleeve:4},
        '2XL':{fullWidth:12,chest:4.2,sleeve:4.2},
        '3XL':{fullWidth:13,fullHeight:13,chest:4.5,sleeve:4.5}
      };
      // Client-supplied laid-flat garment dimensions, in inches. Print limits use c.sizes.
      c.garmentMeasurements={
        Small:{chestIn:18.25,lengthIn:26.6},
        Medium:{chestIn:20.25,lengthIn:28},
        Large:{chestIn:22,lengthIn:29.4},
        'X large':{chestIn:24,lengthIn:30.75},
        '2XL':{chestIn:26,lengthIn:31.6},
        '3XL':{chestIn:27.75,lengthIn:32.5}
      };
      c.sizes={...Object.fromEntries(Object.entries(wearSizes).map(([size,chestIn])=>[size,{chestIn}])),...c.sizes};
      for(const color of c.palette) for(const size of Object.keys(c.sizes)){
        if(!c.variants.some(v=>v.o[0]===color.name&&v.o[1]===size))
          c.variants.push({id:'C1717-'+color.name+'-'+size,o:[color.name,size],stock:100});
      }
    }
  }
  const template=catalogs.C1717;
  for(const p of products){
    const colors=photographs[p.model];
    const hexes={Black:'#242424',Navy:'#203652',White:'#f8f8f6',Natural:'#d6cbb0',Sand:'#baaa93',Gold:'#dfad29',Purple:'#733888','Columbia Blue':'#88b0d0','Dark Green':'#235438',Royal:'#285cac',Maroon:'#74283b',Graphite:'#646870',Orange:'#ee772f',Scarlet:'#b92a35'};
    const palette=Object.entries(colors).map(([name,views])=>({name,src:views.front.image,hex:views.front.swatch??hexes[name.split(' / ')[0]]}));
    const sizes=Object.fromEntries(Object.entries(p.sizes).map(([size,chestIn])=>[size,{chestIn}]));
    const methods={dtf:{rates:{garmentCents:p.base,placements:{front:300}}},embroidery:{rates:{garmentCents:p.base,placements:{front:500}}}};
    catalogs[p.model]={model:p.model,title:p.title,brand:p.brand,fixture:true,currency:template.currency,bulkDiscounts:template.bulkDiscounts,
      methods,sizes,expected:p.model==='112FP'?['front']:['front','back',...(['18000','18500'].includes(p.model)?['left-sleeve','right-sleeve']:[])],
      accessory:['Q800','112FP'].includes(p.model),printLimits:{front:p.limit,back:p.limit},palette,
      colors,variants:palette.flatMap(({name})=>Object.keys(sizes).map(size=>({id:p.model+'-'+name+'-'+size,o:[name,size],stock:100})))};
  }
  for(const c of Object.values(catalogs)){
    c.placementGuides={};
    for(const area of c.expected.filter(a=>a.endsWith('sleeve')||a.endsWith('cuff'))){
      const cuff=area.endsWith('cuff'), short=c.model==='C1717';
      const kind=cuff?'cuff':short?'short-sleeve':'long-sleeve';
      c.printLimits??={};
      c.printLimits[area]=cuff?[2.5,1.5]:short?[4,4]:[3.15,15.75];
      c.placementGuides[area]={
        image:'/revision-photos/guides/'+kind+'.png',
        placement:cuff?'Place 1–2 inches above the cuff seam.':short?'Center on the outer sleeve.':'Run lengthwise down the outer sleeve.',
        provisional:['18000','18500'].includes(c.model)
      };
    }
  }
  const navigation=['C1717','6014','18000','18500','Q800','112FP','6886'].map(id=>({id,title:catalogs[id].title}));
  for(const c of Object.values(catalogs))c.navigation=navigation;
}
