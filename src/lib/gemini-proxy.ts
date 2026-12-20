import { getServerEnv } from "./env";

const USER_AGENT = "asu-research-atlas/1.0";

export interface GeminiToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

export interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: GeminiContent;
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

/**
 * Generates an L2-normalized query embedding via our Cloudflare Worker Gemini proxy.
 * Real GEMINI_API_KEY never leaves Cloudflare Secrets Store.
 */
export async function embedQueryText(text: string): Promise<number[]> {
  const env = getServerEnv();
  const res = await fetch(
    `${env.GEMINI_PROXY_URL}/v1beta/models/${env.GEMINI_EMBEDDING_MODEL}:embedContent`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GEMINI_PROXY_TOKEN}`,
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
      },
      body: JSON.stringify({
        model: `models/${env.GEMINI_EMBEDDING_MODEL}`,
        content: { parts: [{ text }] },
        taskType: "RETRIEVAL_QUERY",
        outputDimensionality: env.GEMINI_EMBEDDING_DIM,
      }),
    }
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Proxy embedding failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as { embedding?: { values?: number[] } };
  const raw = data.embedding?.values;
  if (!raw || raw.length === 0) {
    throw new Error("Empty embedding returned from Gemini proxy");
  }
  const norm = Math.sqrt(raw.reduce((sum, x) => sum + x * x, 0));
  return norm > 0 ? raw.map((x) => x / norm) : raw;
}

export function toPgVectorLiteral(vec: number[]): string {
  return `[${vec.map((v) => Number(v.toPrecision(6))).join(",")}]`;
}

export async function generateGeminiContent(payload: {
  systemInstruction?: string;
  contents: GeminiContent[];
  tools?: GeminiToolDeclaration[];
  temperature?: number;
}): Promise<GeminiGenerateResponse> {
  const env = getServerEnv();
  const body: Record<string, unknown> = {
    contents: payload.contents,
    generationConfig: {
      temperature: payload.temperature ?? 0.2,
      maxOutputTokens: 2048,
    },
  };
  if (payload.systemInstruction) {
    body.systemInstruction = { parts: [{ text: payload.systemInstruction }] };
  }
  if (payload.tools && payload.tools.length > 0) {
    body.tools = [{ functionDeclarations: payload.tools }];
  }

  const res = await fetch(
    `${env.GEMINI_PROXY_URL}/v1beta/models/${env.GEMINI_CHAT_MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GEMINI_PROXY_TOKEN}`,
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
      },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Gemini proxy error (${res.status}): ${txt.slice(0, 300)}`);
  }
  return (await res.json()) as GeminiGenerateResponse;
}
