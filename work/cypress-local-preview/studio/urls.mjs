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
export const isOperator=location.pathname===new URL(routes.operatorPage,document.baseURI).pathname;
export const apiUrl=(model,action)=>resource(routes.apiBase,encodeURIComponent(model)+'/'+action);
export const previewUrl=file=>resource(routes.previewBase,file);
