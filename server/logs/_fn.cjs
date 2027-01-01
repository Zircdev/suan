process.env.DATA_DIR='H:/New RuiHub/server';
process.env.ROOT_DIR='H:/New RuiHub';
const m=require('H:/New RuiHub/deploy/edgeone-function/index.js');
(async()=>{
  const r=await m.fetch(new Request('http://x/api/site/config'));
  console.log('fetch status',r.status, (await r.text()).slice(0,90));
  const r2=await m.fetch(new Request('http://x/finance.html'));
  console.log('static status',r2.status,'len',(await r2.text()).length);
  process.exit(0);
})().catch(e=>{console.error('FAIL',e.message);process.exit(1);});
