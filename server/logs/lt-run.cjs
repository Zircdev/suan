const localtunnel = require('C:/Users/Administrator/AppData/Local/npm-cache/_npx/75ac80b86e83d4a2/node_modules/localtunnel');
(async () => {
  const t = await localtunnel({ port: 8080, local_host: '127.0.0.1', subdomain: 'instand' });
  console.log('LT_URL=' + t.url);
  setInterval(() => {}, 1 << 30);
})().catch(e => { console.error('LT_ERR ' + e.message); process.exit(1); });
