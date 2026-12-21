import http from "node:http";
import crypto from "node:crypto";

const PORT = Number(process.env.PORT || 8080);
const GCP_PROJECT = process.env.GCP_PROJECT_ID || "project-3822820e-fa1c-4b4c-8ee";
const EMBED_LOCATION = process.env.VERTEX_EMBED_LOCATION || "us-central1";
const CHAT_LOCATION = process.env.VERTEX_CHAT_LOCATION || "global";
const PROXY_TOKEN = (process.env.PROXY_TOKEN || "").trim();
const DAILY_CAP = Number.parseInt(process.env.DAILY_CAP_PROXY || "2000", 10);

const EMBED_RE = /^\/v1beta\/models\/(gemini-embedding-(?:001|2-preview)):embedContent$/;
const CHAT_RE =
  /^\/v1beta\/models\/(gemini-(?:2\.5|3(?:\.[0-9]+)?)-flash(?:-lite|-preview)?(?:-[0-9a-z-]+)?):generateContent$/;

let cachedToken = null;
let cachedTokenExpiresAt = 0;

let counterDay = "";
let counterCount = 0;

function sha256(str) {
  return crypto.createHash("sha256").update(str, "utf8").digest();
}

function authorize(req) {
  if (!PROXY_TOKEN) return false;
  const auth = req.headers["authorization"] || "";
  const provided = auth.startsWith("Bearer ")
    ? auth.slice(7).trim()
    : String(req.headers["x-atlas-proxy-token"] || "").trim();
  if (!provided) return false;
  return crypto.timingSafeEqual(sha256(provided), sha256(PROXY_TOKEN));
}

function checkDailyCap() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== counterDay) {
    counterDay = today;
    counterCount = 0;
  }
  if (counterCount >= DAILY_CAP) {
    return { allowed: false, used: counterCount, remaining: 0, day: today };
  }
  counterCount += 1;
  return { allowed: true, used: counterCount, remaining: DAILY_CAP - counterCount, day: today };
}

async function getAccessToken() {
  const now = Date.now();
  if (cachedToken && now < cachedTokenExpiresAt - 120_000) {
    return cachedToken;
  }
  const res = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    { headers: { "Metadata-Flavor": "Google" } }
  );
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Metadata token fetch failed (${res.status}): ${txt.slice(0, 200)}`);
  }
  const data = await res.json();
  cachedToken = data.access_token;
  cachedTokenExpiresAt = now + Number(data.expires_in || 3600) * 1000;
  return cachedToken;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on("data", (c) => {
      bytes += c.length;
      if (bytes > 2 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, {
        ok: true,
        service: "asu-atlas-vertex-proxy",
        provider: "vertex-ai-keyless",
        project: GCP_PROJECT,
        embedLocation: EMBED_LOCATION,
        chatLocation: CHAT_LOCATION,
        hasProxyToken: Boolean(PROXY_TOKEN),
      });
    }

    if (req.method !== "POST") {
      return sendJson(res, 405, { error: "Method not allowed" });
    }

    const embedMatch = url.pathname.match(EMBED_RE);
    const chatMatch = url.pathname.match(CHAT_RE);
    if (!embedMatch && !chatMatch) {
      return sendJson(res, 403, { error: "Route or model not allowed by Vertex proxy policy" });
    }

    if (!authorize(req)) {
      return sendJson(res, 401, { error: "Unauthorized" });
    }

    const cap = checkDailyCap();
    const rateHeaders = {
      "X-RateLimit-Limit": String(DAILY_CAP),
      "X-RateLimit-Remaining": String(cap.remaining),
      "X-RateLimit-Day": cap.day,
    };
    if (!cap.allowed) {
      return sendJson(res, 429, { error: "Daily request cap exceeded", ...cap }, rateHeaders);
    }

    const body = await readJsonBody(req);
    const token = await getAccessToken();

    if (embedMatch) {
      const model = embedMatch[1];
      const parts = body?.content?.parts || [];
      const text = parts.map((p) => p?.text || "").join("\n").trim();
      const taskType = body?.taskType || "RETRIEVAL_QUERY";
      const outputDimensionality = Number(body?.outputDimensionality || 768);

      const endpoint = `https://${EMBED_LOCATION}-aiplatform.googleapis.com/v1/projects/${GCP_PROJECT}/locations/${EMBED_LOCATION}/publishers/google/models/${model}:predict`;
      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          instances: [{ content: text, task_type: taskType }],
          parameters: { outputDimensionality },
        }),
      });
      const rawText = await upstream.text();
      if (!upstream.ok) {
        return sendJson(res, upstream.status, { error: rawText.slice(0, 500) }, rateHeaders);
      }
      const vertexJson = JSON.parse(rawText);
      const values = vertexJson?.predictions?.[0]?.embeddings?.values;
      if (!Array.isArray(values)) {
        return sendJson(res, 502, { error: "Unexpected Vertex embedding response" }, rateHeaders);
      }
      return sendJson(res, 200, { embedding: { values } }, rateHeaders);
    }

    // Chat generateContent (1:1 schema match on Vertex AI)
    const model = chatMatch[1];
    const host =
      CHAT_LOCATION === "global"
        ? "aiplatform.googleapis.com"
        : `${CHAT_LOCATION}-aiplatform.googleapis.com`;
    const endpoint = `https://${host}/v1/projects/${GCP_PROJECT}/locations/${CHAT_LOCATION}/publishers/google/models/${model}:generateContent`;

    // Tune thinkingBudget + maxOutputTokens so reasoning tokens never starve cited markdown output
    const outgoingBody = { ...body };
    const genCfg = { ...(outgoingBody.generationConfig || {}) };
    genCfg.maxOutputTokens = Math.max(Number(genCfg.maxOutputTokens || 2048), 4096);
    if (!genCfg.thinkingConfig) {
      genCfg.thinkingConfig = { thinkingBudget: 512 };
    }
    outgoingBody.generationConfig = genCfg;

    // On tool-free final synthesis turns, collapse all gathered tool results + the original user
    // question into a single clean user prompt so Gemini writes pure executive cited Markdown
    // without ever echoing pseudo tool-call syntax.
    if ((!outgoingBody.tools || outgoingBody.tools.length === 0) && Array.isArray(outgoingBody.contents)) {
      const hasToolParts = outgoingBody.contents.some(
        (c) => Array.isArray(c?.parts) && c.parts.some((p) => p?.functionCall || p?.functionResponse)
      );
      if (hasToolParts) {
        const firstUserText =
          outgoingBody.contents[0]?.parts?.map((p) => p?.text || "").join("\n").trim() || "";
        const evidenceBlocks = [];
        for (const c of outgoingBody.contents) {
          for (const p of c?.parts || []) {
            if (p?.functionResponse) {
              const payload = JSON.stringify(p.functionResponse.response || {});
              evidenceBlocks.push(
                `### Evidence from ${p.functionResponse.name}\n${payload.slice(0, 6000)}`
              );
            }
          }
        }
        outgoingBody.contents = [
          {
            role: "user",
            parts: [
              {
                text: `${firstUserText}\n\nADDITIONAL VERIFIED DATABASE EVIDENCE:\n${evidenceBlocks.join("\n\n")}\n\nWrite a concise, executive-ready Markdown answer citing the retrieved evidence inline as [1], [2], etc. Do not call any tools or mention internal SQL queries.`,
              },
            ],
          },
        ];
      }
    }

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(outgoingBody),
    });
    const rawText = await upstream.text();
    res.writeHead(upstream.status, {
      "Content-Type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
      ...rateHeaders,
    });
    res.end(rawText);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("vertex-proxy error:", message);
    return sendJson(res, 500, { error: "Internal Vertex proxy error" });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`asu-atlas-vertex-proxy listening on :${PORT} (project=${GCP_PROJECT})`);
});
