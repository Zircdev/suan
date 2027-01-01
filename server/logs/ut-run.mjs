import { startTunnel } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/c628db61ff937621/node_modules/untun/dist/index.mjs';
const t = await startTunnel({ port: 8080 });
console.log('TUNNEL_URL=' + t.getURL());
