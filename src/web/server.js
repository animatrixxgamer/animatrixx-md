/**
 * WEB PANEL SERVER
 * ================
 * A dependency-free HTTP server that serves the dashboard and the JSON API.
 *
 * Why not Express? The bot already installs Baileys, which is heavy. Adding
 * another framework for eight routes is not worth the install risk on a phone
 * or a free host. Node's `http` module plus ~200 lines of routing does it.
 *
 * Layout:
 *   /                → the single-page dashboard (web/ui)
 *   /api/*           → JSON API (web/api.js)
 *   /health          → unauthenticated liveness probe for uptime monitors
 *   /api/events      → Server-Sent Events stream (live status + logs)
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import config from '../../config.js';
import { runtime, installLogCapture, loadMetrics, startMetricsLoop, logLine } from '../lib/runtime.js';
import { createAuth } from './auth.js';
import { buildApi, httpError } from './api.js';
import { loadCommands, commandCount, commandsByCategory } from '../commands/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.join(__dirname, 'ui');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** `/api/chats/:jid` → RegExp + ordered param names. */
function compile(routePath) {
  const names = [];
  const pattern = routePath
    .split('/')
    .map((seg) => {
      if (!seg.startsWith(':')) return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      names.push(seg.slice(1));
      return '([^/]+)';
    })
    .join('/');
  return { re: new RegExp(`^${pattern}$`), names };
}

function clientIp(req, trustProxy) {
  if (trustProxy) {
    const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

async function readBody(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw httpError(413, 'request body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw httpError(400, 'body is not valid JSON');
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
};

/**
 * Start the panel. Safe to call before WhatsApp connects — the dashboard just
 * shows "disconnected" until the socket comes up.
 */
export async function startPanel({ store, port, host } = {}) {
  installLogCapture();
  runtime.store = store;
  loadMetrics();
  startMetricsLoop();

  // Apply settings saved from a previous run before the socket is used.
  const saved = (await store.get('settings:bot')) ?? {};
  if (saved.mode && ['public', 'self', 'group'].includes(saved.mode)) config.bot.mode = saved.mode;
  if (saved.prefix) config.bot.prefix = saved.prefix;
  for (const key of ['autoReact', 'autoRead', 'markOnline']) {
    if (key in saved) config.presence[key] = !!saved[key];
  }

  // The panel can outlive a bot restart, and it may start before `startBot()`
  // has loaded the registry — load it here so the Commands tab is never empty.
  loadCommands();

  runtime.commands = {
    total: commandCount(),
    categories: Object.fromEntries(
      Object.entries(commandsByCategory()).map(([k, v]) => [k, v.length])
    ),
  };

  const panelDir = path.join(path.dirname(config.session.state), '.panel');
  const auth = createAuth({ dataDir: panelDir });
  const routes = buildApi({ auth }).map((r) => ({ ...r, ...compile(r.path) }));

  const trustProxy = process.env.PANEL_TRUST_PROXY === '1';

  const server = http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);

    let url;
    try {
      url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    } catch {
      return sendJson(res, 400, { error: 'bad URL' });
    }
    const pathname = decodeURI(url.pathname);
    const ip = clientIp(req, trustProxy);

    /* ---------------------------- health --------------------------- */
    if (pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        connected: runtime.connected,
        uptimeMs: Date.now() - runtime.startedAt,
      });
    }

    /* ----------------------------- api ----------------------------- */
    if (pathname.startsWith('/api/')) {
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      const match = routes.find((r) => r.method === method && r.re.test(pathname));
      if (!match) return sendJson(res, 404, { error: 'no such endpoint' });

      // Public endpoints skip auth; everything else needs a valid cookie.
      if (!match.public && !auth.authed(req)) {
        return sendJson(res, 401, { error: 'not signed in' });
      }

      // CSRF hardening for state-changing calls: SameSite=Lax already blocks
      // cross-site form posts, this blocks the rest.
      if (!['GET', 'HEAD'].includes(method) && !match.public) {
        if (req.headers['x-amx-panel'] !== '1') {
          return sendJson(res, 403, { error: 'missing X-AMX-Panel header' });
        }
      }

      const params = {};
      match.names.forEach((name, i) => {
        params[name] = decodeURIComponent(match.re.exec(pathname)[i + 1]);
      });

      const cookies = [];
      try {
        const body = ['GET', 'HEAD'].includes(method) ? {} : await readBody(req);
        const result = await match.handler({
          req,
          res,
          params,
          body,
          query: Object.fromEntries(url.searchParams),
          ip,
          setCookie: (c) => cookies.push(c),
        });
        if (match.raw) return; // the handler owns the response
        for (const c of cookies) res.appendHeader('Set-Cookie', c);
        return sendJson(res, 200, result ?? { ok: true });
      } catch (err) {
        const status = err.status ?? 500;
        if (status >= 500) logLine('error', `[panel] ${method} ${pathname} → ${err.message}`);
        for (const c of cookies) res.appendHeader('Set-Cookie', c);
        return sendJson(res, status, { error: err.message ?? 'internal error' });
      }
    }

    /* ---------------------------- static --------------------------- */
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'method not allowed' });
    }

    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const file = path.resolve(UI_DIR, rel);

    // Never serve outside web/ui, no matter what the path says.
    if (file !== UI_DIR && !file.startsWith(UI_DIR + path.sep)) {
      return sendJson(res, 403, { error: 'forbidden' });
    }

    try {
      const data = await fs.readFile(file);
      const noCache = rel === 'index.html' || rel === 'sw.js';
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
        'Content-Length': data.length,
        'Cache-Control': noCache ? 'no-cache' : 'public, max-age=300',
        ...(rel === 'sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
      });
      return res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      // Single-page app: unknown paths fall back to the shell.
      try {
        const shell = await fs.readFile(path.join(UI_DIR, 'index.html'));
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        return res.end(shell);
      } catch {
        return sendJson(res, 404, { error: 'not found' });
      }
    }
  });

  const listenPort = Number(port ?? process.env.PANEL_PORT ?? 3000);
  const listenHost = host ?? process.env.PANEL_HOST ?? '0.0.0.0';

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, listenHost, resolve);
  });

  const shown = listenHost === '0.0.0.0' ? 'localhost' : listenHost;
  const boundPort = server.address()?.port ?? listenPort;
  console.log(`\n  🌐 panel   http://${shown}:${boundPort}`);
  if (auth.disabled) {
    console.log('  🔓 auth    DISABLED (PANEL_NO_AUTH=1) — do not expose this to the internet');
  } else if (auth.generated) {
    console.log(
      `  🔑 password ${auth.password}   (saved to ${path.join(panelDir, 'panel.password')})`
    );
  } else {
    console.log('  🔑 auth    using PANEL_PASSWORD');
  }
  console.log('');

  return { server, auth, port: listenPort };
}
