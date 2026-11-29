import {
  COOKIE_MAX_AGE,
  configuredCookieDomain,
  normalizeCookieDomain,
} from './appearance';
import type { ThemeMode } from './appearance';

/**
 * Returns a self-contained IIFE (no imports, wrapped in try/catch) to inline in
 * `<head>` so the first paint already has the chosen palette. It mirrors
 * `applyAppearance` plus the one-shot legacy localStorage migration. It is
 * one-shot: live changes (OS scheme, other tabs) are handled by `useAppearance`.
 *
 * Server-safe: this file must not become a Client Component.
 */
export function getAppearanceInitScript({
  defaultMode = 'dark',
  cookieDomain = configuredCookieDomain(),
}: { defaultMode?: ThemeMode; cookieDomain?: string } = {}): string {
  const domain = normalizeCookieDomain(cookieDomain);
  const domainAttr = domain ? `; Domain=${domain}` : '';
  const fallback: ThemeMode =
    defaultMode === 'light' || defaultMode === 'system' ? defaultMode : 'dark';
  return `(function(){try{
var d=document,r=d.documentElement,c=d.cookie;
function g(n){var m=c.split(';');for(var i=0;i<m.length;i++){var p=m[i],e=p.indexOf('=');if(e>-1&&p.slice(0,e).trim()===n){try{return decodeURIComponent(p.slice(e+1).trim())}catch(x){return p.slice(e+1).trim()}}}}
var t=g('dss-theme'),p=g('dss-palette');
if(t!=='light'&&t!=='dark'&&t!=='system'){
t=undefined;
try{var k=['dss-theme-mode','uatf-landing-theme','dss-docs-theme'];for(var i=0;i<k.length;i++){var v=localStorage.getItem(k[i]);if(v==='auto'||v==='os')v='system';if(v==='light'||v==='dark'||v==='system'){t=v;d.cookie='dss-theme='+v+'; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${domainAttr}';break}}}catch(x){}
if(!t)t=${JSON.stringify(fallback)};
}
if(p!=='pizarra'&&p!=='indigo')p='pizarra';
var dark=t==='system'?window.matchMedia('(prefers-color-scheme: dark)').matches:t==='dark';
r.classList.toggle('dark',dark);
r.setAttribute('data-palette',p);
r.setAttribute('data-dss-default-mode',${JSON.stringify(fallback)});
r.style.colorScheme=dark?'dark':'light';
}catch(e){}})();`;
}
