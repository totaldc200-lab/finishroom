#!/usr/bin/env node
// Usage: node tests/tools/profile-export.cjs  (run tests/security-check.cjs once first to fill tests/.cache)
// CPU profile of the main thread during a 1080p HEVC export: which functions hold the longest tasks
const path=require('path'),fs=require('fs');const {chromium}=require('playwright');
const ROOT='/home/user/finishroom',C=ROOT+'/tests/.cache';
const npm=d=>{const m=fs.readdirSync(C+'/npm').find(x=>x===d);return C+'/npm/'+m+'/package/';};
const map={'mediabunny@1.66.5':npm('mediabunny_1.66.5'),'@mediabunny/prores@1.66.5':npm('_mediabunny_prores_1.66.5'),'@suemor/libav-hevc@0.1.1':npm('_suemor_libav-hevc_0.1.1'),'@fontsource/ibm-plex-sans-kr@5.3.0':npm('_fontsource_ibm-plex-sans-kr_5.3.0'),'@fontsource/ibm-plex-mono@5.3.0':npm('_fontsource_ibm-plex-mono_5.3.0')};
(async()=>{const b=await chromium.launch();const p=await b.newPage();
await p.addInitScript(()=>{window.__FR_TEST=true;});
await p.route('**/*',r=>{const u=new URL(r.request().url());
 if(u.hostname==='app.test'){const f=u.pathname==='/'?ROOT+'/index.html':C+'/media/'+path.basename(u.pathname);return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.html')?'text/html':'application/octet-stream'});}
 if(u.hostname==='cdn.jsdelivr.net'){const m=u.pathname.match(/^\/npm\/((?:@[^/]+\/)?[^@/]+@[^/]+)\/(.+)$/);const f=map[m[1]]+m[2];const ct=/\.css$/.test(f)?'text/css':/\.woff2?$/.test(f)?'font/woff2':'text/javascript';return r.fulfill({body:fs.readFileSync(f),contentType:ct,headers:{'access-control-allow-origin':'*'}});}
 return r.abort();});
await p.goto('https://app.test/');await p.waitForFunction(()=>!!window.__fr);
await p.evaluate(()=>window.__fr.load(['/media/hevc-1080p.mp4']));
const cdp=await p.context().newCDPSession(p);await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:1000});await cdp.send('Profiler.start');
await p.evaluate(()=>window.__fr.exportBlob(0));
const {profile}=await cdp.send('Profiler.stop');
const self={};const dt=profile.timeDeltas;const byId={};profile.nodes.forEach(n=>byId[n.id]=n);
profile.samples.forEach((id,i)=>{const n=byId[id];const k=(n.callFrame.functionName||'(anon)')+' @'+(n.callFrame.url.split('/').pop()||'')+':'+n.callFrame.lineNumber;self[k]=(self[k]||0)+(dt[i]||0);});
Object.entries(self).sort((a,b)=>b[1]-a[1]).slice(0,15).forEach(([k,v])=>console.log((v/1000|0)+'ms',k));
await b.close();})();
