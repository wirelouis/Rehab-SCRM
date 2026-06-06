const { log, requestLog } = require("./logger");

const DEFAULT_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3030",
  "http://127.0.0.1:3030",
];
const CONFIGURED_ORIGINS = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const ALLOWED_ORIGINS =
  process.env.NODE_ENV === "production" ? CONFIGURED_ORIGINS : CONFIGURED_ORIGINS.concat(DEFAULT_ORIGINS);

function corsHeaders(req) {
  const origin = req.headers.origin || "";
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  const headers = {
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Max-Age": "86400",
  };
  if (allowed) headers["Access-Control-Allow-Origin"] = allowed;
  return headers;
}

function sendJson(res, statusCode, payload, req) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    ...(req ? corsHeaders(req) : {}),
  };
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(payload));
}

function readJson(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = "";
    let settled = false;

    function fail(code, message, statusCode) {
      if (settled) return;
      settled = true;
      const err = new Error(message);
      err.code = code;
      err.statusCode = statusCode;
      reject(err);
    }

    req.on("data", (chunk) => {
      if (settled) return;
      body += chunk;
      if (Buffer.byteLength(body, "utf8") > maxBytes) {
        fail("payload_too_large", "请求体过大", 413);
      }
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (e) {
        e.code = "invalid_json";
        e.statusCode = 400;
        reject(e);
      }
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function bearerToken(req) {
  const raw = req.headers.authorization || "";
  return raw.startsWith("Bearer ") ? raw.slice(7) : "";
}

function parseCookies(req) {
  const raw = req.headers.cookie || "";
  const cookies = {};
  raw.split(";").forEach((c) => {
    const parts = c.trim().split("=");
    const key = parts[0];
    const value = parts.slice(1).join("=");
    if (!key) return;
    try {
      cookies[key] = decodeURIComponent(value || "");
    } catch {
      cookies[key] = "";
    }
  });
  return cookies;
}

function cookieToken(req) {
  return parseCookies(req).token || "";
}

function clientIp(req) {
  return req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
}

function parseUrl(req) {
  return new URL(req.url, "http://" + req.headers.host);
}

function matchRoute(method, pathname, routes) {
  for (const route of routes) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(pathname);
    if (match) return { handler: route.handler, params: match.groups || {} };
  }
  return null;
}

function compilePattern(pattern) {
  const re = pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)");
  return new RegExp("^" + re + "$");
}

function createRouter() {
  const routes = [];

  function add(method, pattern, handler) {
    routes.push({ method, pattern: compilePattern(pattern), handler });
  }

  async function handle(req, res) {
    const start = Date.now();
    const url = parseUrl(req);

    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders(req));
      res.end();
      requestLog("OPTIONS", url.pathname, 204, Date.now() - start);
      return;
    }

    const match = matchRoute(req.method, url.pathname, routes);
    if (!match) {
      sendJson(res, 404, { error: "not_found", message: "路由不存在" }, req);
      requestLog(req.method, url.pathname, 404, Date.now() - start);
      return;
    }

    const ctx = { req, res, url, params: match.params, ip: clientIp(req) };
    try {
      await match.handler(ctx);
    } catch (err) {
      if (!res.headersSent) {
        if (err && err.code === "payload_too_large") {
          sendJson(res, 413, { error: "payload_too_large", message: "请求体过大" }, req);
        } else if (err && (err.code === "invalid_json" || err instanceof SyntaxError)) {
          sendJson(res, 400, { error: "bad_json", message: "请求体不是有效 JSON" }, req);
        } else {
          const detail = String((err && (err.stack || err.message)) || err)
            .replace(/\s+/g, " ")
            .slice(0, 1000);
          log("error", `Unhandled request ${req.method} ${url.pathname}: ${detail}`);
          const message =
            process.env.NODE_ENV === "production" ? "服务器内部错误，请查看后端日志。" : String(err.message || err);
          sendJson(res, 500, { error: "server_error", message }, req);
        }
      }
    }
    requestLog(req.method, url.pathname, res.statusCode || 200, Date.now() - start);
  }

  return { add, handle };
}

module.exports = { createRouter, sendJson, readJson, bearerToken, cookieToken, corsHeaders, clientIp };
