const fs=require('fs');
const MARK='/* ==========================================================';
const files=['H:/New RuiHub/js/market-shop.js','H:/New RuiHub/deploy_static/js/market-shop.js'];
let rep=[];
for(const p of files){
  let s=fs.readFileSync(p,'utf8');
  const i=s.indexOf('CeramicKit 画廊增强');
  if(i>0){
    const j=s.lastIndexOf(MARK,i);
    s=s.slice(0,j).replace(/\s+$/,'')+'\n';
    fs.writeFileSync(p,s,'utf8');
  }
  rep.push(p.replace(/\\/g,'/')+' size:'+fs.statSync(p).size+' galleryLeft:'+s.indexOf('CeramicKit 画廊增强'));
}
console.log(rep.join('\n'));