// ESA 边缘函数入口：托管 Instand / suan 静态站点，并代理 /api 到后端服务
// 仅使用 Web 标准 API（Request / Response / fetch / URL），不依赖 Node 内置模块。

const SITE_NAME = 'Instand';
const API_PREFIX = '/api/';

// 不允许通过静态资源暴露的目录与文件（包含后端源码、用户数据与构建配置）
const BLOCKED_PREFIXES = [
  '/server/',
  '/deploy/',
  '/_restore/',
  '/deploy_static/',
  '/apk/',
  '/.git/'
];

const BLOCKED_FILES = new Set([
  '/esa.jsonc',
  '/package.json',
  '/package-lock.json',
  '/Dockerfile',
  '/README.md'
]);

// 后端默认地址：可在 ESA 控制台环境变量 BACKEND_URL 中覆盖
const DEFAULT_BACKEND = '';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin'
};

const DEFAULT_SITE_CONFIG = {
  siteName: SITE_NAME,
  noticeText: '',
  noticeEnabled: false,
  maintainMode: false,
  festivalMode: false
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization'
};

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: Object.assign(
      { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      SECURITY_HEADERS,
      CORS_HEADERS,
      extraHeaders
    )
  });
}

function applySecurityHeaders(response) {
  if (!response || typeof response.headers === 'undefined') return response;
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function isBlockedPath(pathname) {
  if (BLOCKED_FILES.has(pathname)) return true;
  for (const prefix of BLOCKED_PREFIXES) {
    if (pathname.startsWith(prefix)) return true;
  }
  return false;
}

function readBackendCandidates(env) {
  const configured = (env && env.BACKEND_URL ? String(env.BACKEND_URL) : '').trim();
  const candidates = [];
  if (configured) {
    for (const item of configured.split(',')) {
      const value = item.trim().replace(/\/+$/, '');
      if (value) candidates.push(value);
    }
  }
  if (DEFAULT_BACKEND) candidates.push(DEFAULT_BACKEND);
  return candidates;
}

async function proxyToBackend(request, env) {
  const candidates = readBackendCandidates(env);
  if (candidates.length === 0) {
    return jsonResponse(
      {
        ok: false,
        error: '后端服务未配置',
        hint: '请在 ESA 控制台设置环境变量 BACKEND_URL，或将 server/server.js 部署为独立的 Node 服务'
      },
      503
    );
  }

  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete('Host');

  let lastError = 'unknown';
  for (const base of candidates) {
    const target = base + url.pathname + url.search;
    try {
      const init = {
        method: request.method,
        headers,
        redirect: 'manual'
      };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = await request.arrayBuffer();
      }
      const response = await fetch(target, init);
      return applySecurityHeaders(response);
    } catch (err) {
      lastError = err && err.message ? err.message : String(err);
    }
  }

  return jsonResponse(
    { ok: false, error: '后端服务暂时不可用', detail: lastError },
    502
  );
}

function handleApi(request, env, pathname) {
  if (pathname === '/api/health' || pathname === '/api/ping') {
    return jsonResponse({ ok: true, status: 'ok', site: SITE_NAME, ts: Date.now() });
  }

  if (pathname === '/api/site/config' && request.method === 'GET') {
    if (!readBackendCandidates(env).length) {
      return jsonResponse(DEFAULT_SITE_CONFIG);
    }
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  return proxyToBackend(request, env);
}

function serveAssets(request, env) {
  if (!env || !env.Assets || typeof env.Assets.fetch !== 'function') {
    return jsonResponse(
      { ok: false, error: '静态资源未配置', hint: '请在 esa.jsonc 中配置 assets.directory' },
      404
    );
  }
  return env.Assets.fetch(request, { redirect: 'manual' }).then(applySecurityHeaders);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const pathname = url.pathname;

      if (isBlockedPath(pathname)) {
        return jsonResponse({ ok: false, error: 'Not Found' }, 404);
      }

      if (pathname.startsWith(API_PREFIX)) {
        return handleApi(request, env, pathname);
      }

      return serveAssets(request, env);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: 'Internal Server Error', detail: err && err.message ? err.message : String(err) },
        500
      );
    }
  }
};
