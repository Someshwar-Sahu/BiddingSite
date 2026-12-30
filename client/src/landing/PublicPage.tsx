import React from 'react';
import {GuideView,general} from './GuideView';
import {LandingPage} from './LandingPage';

export function PublicPage({path,portal,search=''}:{path:string;portal:string|null;search?:string}){
  return path==='/help'||path==='/privacy'
    ? <GuideView path={path} guide={general}/>
    : <LandingPage pathname={path} portal={portal} search={search}/>;
}
