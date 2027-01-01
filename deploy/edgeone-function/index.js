// Instand 后端 · 云函数入口（EdgeOne Makers / 腾讯云 CloudBase / Vercel Edge 通用）
//
// server.js 零第三方依赖，纯 Node http 服务。这里把它当作模块加载，
// 用 fetch Request -> Node req/res 的桥接跑在云函数运行时里。
//
// 数据目录：process.env.DATA_DIR（云端应指向持久化 KV / 挂载卷）
// 环境变量：PORT(可选) / DATA_DIR / ROOT_DIR / HOST

const { Readable } = require('stream');
const path = require('path');
const http = require('http');

const ROOT = process.env.ROOT_DIR || path.resolve(__dirname, '..', '..');
process.env.ROOT_DIR = ROOT;
process.env.DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'server');

const { server, PORT, HOST } = require(path.join(ROOT, 'server', 'server.js'));

// 在云函数里监听一个本地端口，把 fetch 请求转发进去
let listenPort = 0;
function ensureListening() {
  if (server.listening) return Promise.resolve(server.address().port);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, '127.0.0.1', () => {
      listenPort = server.address().port;
      resolve(listenPort);
    });
  });
}

function fetchToNode(request, port) {
  return new Promise((resolve, reject) => {
    const url = new URL(request.url);
    const headers = {};
    request.headers.forEach((v, k) => { headers[k] = v; });
    const body = (request.method === 'GET' || request.method === 'HEAD')
      ? undefined
      : (request.body ? Readable.fromWeb(request.body) : undefined);
    const req = http.request({
      hostname: '127.0.0.1', port, method: request.method, path: url.pathname + url.search, headers
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const outHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (v === undefined) continue;
          if (Array.isArray(v)) v.forEach(x => outHeaders.append(k, x));
          else outHeaders.set(k, String(v));
        }
        resolve(new Response(buf, { status: res.statusCode, headers: outHeaders }));
      });
    });
    req.on('error', reject);
    if (body) { body.pipe(req); } else { req.end(); }
  });
}

module.exports = {
  async fetch(request) {
    const port = await ensureListening();
    return fetchToNode(request, port);
  },
  // EdgeOne Makers / Vercel Node 风格
  async handler(req, res) {
    const port = await ensureListening();
    const url = `http://127.0.0.1:${port}${req.url}`;
    const body = req.body ? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body)) : undefined;
    const out = await new Promise((resolve, reject) => {
      const r = http.request(url, { method: req.method, headers: req.headers || {} }, (rs) => {
        const chunks = [];
        rs.on('data', c => chunks.push(c));
        rs.on('end', () => resolve({ status: rs.statusCode, headers: rs.headers, body: Buffer.concat(chunks) }));
      });
      r.on('error', reject);
      if (body) r.write(body);
      r.end();
    });
    res.statusCode = out.status;
    for (const [k, v] of Object.entries(out.headers || {})) res.setHeader(k, v);
    res.end(out.body);
  }
};

module.exports.ensureListening = ensureListening;
module.exports.fetchToNode = fetchToNode;
