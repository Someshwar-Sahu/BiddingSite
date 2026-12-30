import {createRoot,hydrateRoot} from 'react-dom/client';
import {PublicPage} from './PublicPage';
import './website.css';

const root=document.getElementById('root')!;
const {path,portal}=root.dataset;
if(path && portal){
  const sale=path==='/bid-example' && new URLSearchParams(location.search).get('type')==='sale';
  const view=<PublicPage path={path} portal={portal} search={location.search}/>;
  if(sale)createRoot(root).render(view);
  else hydrateRoot(root,view);
}
