const t=async(u)=>{const c=new AbortController();const to=setTimeout(()=>c.abort(),20000);try{const r=await fetch(u,{signal:c.signal});const b=await r.text();console.log(String(r.status).padEnd(4),u,'len',b.length);}catch(e){console.log('ERR ',u,e.message);}finally{clearTimeout(to);}};
(async()=>{
const B='https://instand.serveousercontent.com';
await t(B+'/');
await t(B+'/finance.html');
await t(B+'/chat.html');
await t(B+'/api/finance/list?username=Zircdev');
await t(B+'/api/site/endpoints');
await t('https://tvv3hmpqa8ute.space.mcode.cn/finance.html');
})();
