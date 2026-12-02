// Set window.CYPRESS_STUDIO before loading the studio module.
// Page URLs may include query parameters. Asset and API URLs denote directories.
const routes={
  productPage:'/', operatorPage:'/operator', apiBase:'/studio-api/', previewBase:'/preview/',
  ...window.CYPRESS_STUDIO
};
function productLink(page,model){
  const url=new URL(page,document.baseURI);
  url.searchParams.set('product',model);
  return url.href;
}
function resource(base,file){
  const dir=new URL(base,document.baseURI);
  if(!dir.pathname.endsWith('/'))dir.pathname+='/';
  return new URL(file,dir).href;
}
export const productUrl=model=>productLink(routes.productPage,model);
export const operatorUrl=model=>productLink(routes.operatorPage,model);
const operatorPage=new URL(routes.operatorPage,document.baseURI);
const currentPage=new URL(location.href);
// productLink replaces the product parameter on either page when switching garments.
export const isOperator=currentPage.origin===operatorPage.origin&&currentPage.pathname===operatorPage.pathname&&
  [...operatorPage.searchParams].every(([key,value])=>key==='product'||currentPage.searchParams.has(key,value));
export const apiUrl=(model,action)=>resource(routes.apiBase,encodeURIComponent(model)+'/'+action);
export const previewUrl=file=>resource(routes.previewBase,file);
