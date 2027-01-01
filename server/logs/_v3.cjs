const t=async(u)=>{try{const c=new AbortController();const to=setTimeout(()=>c.abort(),15000);const r=await fetch(u,{signal:c.signal});const b=await r.text();console.log(String(r.status).padEnd(4),u,'len',b.length);clearTimeout(to);}catch(e){console.log('ERR ',u,e.message);}};
(async()=>{
await t('https://instand.serveousercontent.com/');
await t('https://instand.serveousercontent.com/finance.html');
await t('https://instand.serveousercontent.com/api/finance/list?username=Zircdev');
await t('https://tvv3hmpqa8ute.space.mcode.cn/');
await t('https://tvv3hmpqa8ute.space.mcode.cn/finance.html');
})();
