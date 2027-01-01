const fs=require('fs');
const p='H:/New RuiHub/server/server.js';
let lines=fs.readFileSync(p,'utf8').split(/\r?\n/);
const map={
 103:'site-config.json',125:'stats.json',197:'admin-logs.json',210:'ec-flow.json',
 321:'forum.json',336:'tasks.json',628:'messages.json',629:'messages-archive.json',
 801:'market.json',1137:'shop.json',1190:'finance.json',1894:'checkins.json',
 1963:'wishes.json',2499:'materials.json',2518:'problems.json',3020:'custom-apis.json',
 3636:'tasks.json',3637:'forum.json',3638:'wishes.json',3639:'messages.json'
};
for(const [ln,f] of Object.entries(map)){
  const i=Number(ln)-1;
  if(!lines[i].includes('path.join(DATA_DIR,')){ console.log('SKIP line',ln,lines[i]); continue; }
  lines[i]=lines[i].replace(/path\.join\(DATA_DIR, ''\)/, "path.join(DATA_DIR, '"+f+"')");
}
fs.writeFileSync(p,lines.join('\r\n'),'utf8');
console.log('fixed');
