import { TokenRateLimiter } from "./rate-limiter";

export { TokenRateLimiter };

const GEMINI_ORIGIN = "https://generativelanguage.googleapis.com";

const LIVE_ROUTE_PATTERNS: ReadonlyArray<{ methods: readonly string[]; pattern: RegExp }> = [
  { methods: ["GET"], pattern: /^\/v1beta\/models$/ },
  { methods: ["POST"], pattern: /^\/v1beta\/models\/gemini-(2\.5|3(\.[0-9]+)?)-flash(-lite|-preview)?(-[0-9a-z-]+)?:(generateContent|streamGenerateContent)$/ },
  { methods: ["POST"], pattern: /^\/v1beta\/models\/gemini-embedding-(001|2-preview):(embedContent|batchEmbedContents)$/ },
];

const BATCH_ROUTE_PATTERNS: ReadonlyArray<{ methods: readonly string[]; pattern: RegExp }> = [
  { methods: ["POST", "PUT"], pattern: /^\/upload\/v1beta\/files$/ },
  { methods: ["POST"], pattern: /^\/v1beta\/models\/gemini-embedding-001:asyncBatchEmbedContent$/ },
  { methods: ["GET"], pattern: /^\/v1beta\/batches\/[A-Za-z0-9._-]+$/ },
  { methods: ["GET"], pattern: /^\/v1beta\/files\/[A-Za-z0-9._-]+$/ },
  { methods: ["DELETE"], pattern: /^\/v1beta\/files\/[A-Za-z0-9._-]+$/ },
  { methods: ["GET"], pattern: /^\/download\/v1beta\/files\/[A-Za-z0-9._-]+:download$/ },
];

type AuthRole = "proxy" | "batch";

async function timingSafeTokenEqual(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
}

function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get("Authorization");
  if (auth && auth.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  const alt = request.headers.get("X-Atlas-Proxy-Token")?.trim();
  return alt && alt.length > 0 ? alt : null;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin");
  const allowed = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const headers: Record<string, string> = {
    Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, X-Atlas-Proxy-Token, X-Goog-Upload-Protocol, X-Goog-Upload-Command, X-Goog-Upload-Header-Content-Length, X-Goog-Upload-Header-Content-Type, X-Goog-Upload-Offset",
    "Access-Control-Expose-Headers":
      "X-Goog-Upload-URL, X-Goog-Upload-Status, X-Goog-Upload-Chunk-Granularity, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Day",
  };
  if (origin && allowed.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function matchRoute(method: string, pathname: string): "live" | "batch" | null {
  for (const r of LIVE_ROUTE_PATTERNS) {
    if (r.methods.includes(method) && r.pattern.test(pathname)) return "live";
  }
  for (const r of BATCH_ROUTE_PATTERNS) {
    if (r.methods.includes(method) && r.pattern.test(pathname)) return "batch";
  }
  return null;
}

async function resolveGeminiApiKey(env: Env): Promise<string | null> {
  if (env.GEMINI_API_KEY_SECRET) {
    try {
      const val = await env.GEMINI_API_KEY_SECRET.get();
      if (val && val.trim().length > 0) return val.trim();
    } catch {
      return null;
    }
  }
  return null;
}

async function authenticate(request: Request, env: Env): Promise<AuthRole | null> {
  const provided = extractBearerToken(request);
  if (!provided) return null;

  if (env.BATCH_TOKEN && env.BATCH_TOKEN.length > 0) {
    if (await timingSafeTokenEqual(provided, env.BATCH_TOKEN)) {
      return "batch";
    }
  }
  if (env.PROXY_TOKEN && env.PROXY_TOKEN.length > 0) {
    if (await timingSafeTokenEqual(provided, env.PROXY_TOKEN)) {
      return "proxy";
    }
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      if (url.pathname === "/health" && request.method === "GET") {
        const hasGeminiSecret = Boolean(await resolveGeminiApiKey(env));
        return jsonResponse(
          {
            ok: true,
            service: "asu-atlas-gemini-proxy",
            env: env.APP_ENV,
            hasGeminiSecret,
            hasProxyToken: Boolean(env.PROXY_TOKEN),
            hasBatchToken: Boolean(env.BATCH_TOKEN),
            allowedModels: ["gemini-embedding-001", "gemini-3.5-flash"],
          },
          200,
          cors
        );
      }

      const routeKind = matchRoute(request.method, url.pathname);
      if (!routeKind) {
        return jsonResponse(
          {
            error: "Route or model not allowed by proxy policy",
            allowedModels: ["gemini-embedding-001", "gemini-3.5-flash"],
          },
          403,
          cors
        );
      }

      const role = await authenticate(request, env);
      if (!role) {
        console.warn(
          JSON.stringify({
            message: "unauthorized proxy request",
            env: env.APP_ENV,
            method: request.method,
            path: url.pathname,
          })
        );
        return jsonResponse({ error: "Unauthorized" }, 401, cors);
      }

      if (routeKind === "batch" && role !== "batch") {
        return jsonResponse(
          { error: "Batch API routes require BATCH_TOKEN (YubiKey-protected)" },
          403,
          cors
        );
      }

      // Enforce atomic daily cap via SQLite Durable Object
      const cap =
        role === "batch"
          ? Number.parseInt(env.DAILY_CAP_BATCH || "500", 10)
          : Number.parseInt(env.DAILY_CAP_PROXY || "200", 10);
      const limiterId = env.TOKEN_RATE_LIMITER.idFromName(`${env.APP_ENV}:${role}`);
      const limiterStub = env.TOKEN_RATE_LIMITER.get(limiterId);
      const rl = await limiterStub.consume(`${env.APP_ENV}:${role}`, cap);

      const rateHeaders: Record<string, string> = {
        ...cors,
        "X-RateLimit-Limit": String(rl.limit),
        "X-RateLimit-Remaining": String(rl.remaining),
        "X-RateLimit-Day": rl.day,
      };

      if (!rl.allowed) {
        console.warn(
          JSON.stringify({
            message: "daily rate cap exceeded",
            env: env.APP_ENV,
            role,
            used: rl.used,
            limit: rl.limit,
          })
        );
        return jsonResponse(
          {
            error: "Daily request cap exceeded",
            used: rl.used,
            limit: rl.limit,
            day: rl.day,
          },
          429,
          rateHeaders
        );
      }

      const apiKey = await resolveGeminiApiKey(env);
      if (!apiKey) {
        console.error(
          JSON.stringify({
            message: "missing GEMINI_API_KEY secret in Secrets Store",
            env: env.APP_ENV,
          })
        );
        return jsonResponse({ error: "Upstream secret not configured" }, 503, rateHeaders);
      }

      // Build upstream URL without ever accepting client-supplied ?key=
      const upstreamUrl = new URL(url.pathname + url.search, GEMINI_ORIGIN);
      upstreamUrl.searchParams.delete("key");

      // Forward safe headers + inject write-only x-goog-api-key
      const upstreamHeaders = new Headers();
      const forwardList = [
        "content-type",
        "accept",
        "x-goog-upload-protocol",
        "x-goog-upload-command",
        "x-goog-upload-header-content-length",
        "x-goog-upload-header-content-type",
        "x-goog-upload-offset",
      ];
      for (const h of forwardList) {
        const v = request.headers.get(h);
        if (v !== null) upstreamHeaders.set(h, v);
      }
      upstreamHeaders.set("x-goog-api-key", apiKey);

      const upstreamResp = await fetch(upstreamUrl.toString(), {
        method: request.method,
        headers: upstreamHeaders,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      });

      // Stream response directly without buffering in Worker memory
      const respHeaders = new Headers(upstreamResp.headers);
      respHeaders.delete("set-cookie");
      for (const [k, v] of Object.entries(rateHeaders)) {
        respHeaders.set(k, v);
      }

      // Rewrite Gemini resumable upload URL back through this Worker so client never needs raw key
      const uploadUrl = respHeaders.get("x-goog-upload-url");
      if (uploadUrl && uploadUrl.startsWith(GEMINI_ORIGIN)) {
        const rewritten = new URL(uploadUrl);
        rewritten.searchParams.delete("key");
        respHeaders.set("x-goog-upload-url", `${url.origin}${rewritten.pathname}${rewritten.search}`);
      }

      console.log(
        JSON.stringify({
          message: "proxied gemini request",
          env: env.APP_ENV,
          role,
          routeKind,
          method: request.method,
          path: url.pathname,
          status: upstreamResp.status,
          remaining: rl.remaining,
        })
      );

      return new Response(upstreamResp.body, {
        status: upstreamResp.status,
        statusText: upstreamResp.statusText,
        headers: respHeaders,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(
        JSON.stringify({
          message: "proxy unhandled error",
          env: env.APP_ENV,
          path: url.pathname,
          error: msg,
        })
      );
      return jsonResponse({ error: "Internal proxy error" }, 500, cors);
    }
  },
} satisfies ExportedHandler<Env>;
