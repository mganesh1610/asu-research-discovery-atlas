import { z } from "zod";

const serverEnvSchema = z.object({
  NEXT_PUBLIC_APP_ENV: z.enum(["development", "staging", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  GEMINI_PROXY_URL: z.string().url("GEMINI_PROXY_URL must be a valid Cloudflare Worker URL"),
  GEMINI_PROXY_TOKEN: z.string().min(1, "GEMINI_PROXY_TOKEN is required"),
  GEMINI_EMBEDDING_MODEL: z.string().default("gemini-embedding-001"),
  GEMINI_EMBEDDING_DIM: z.coerce.number().int().min(128).max(3072).default(768),
  GEMINI_CHAT_MODEL: z.string().default("gemini-3.5-flash"),
  CORPUS_VERSION_TAG: z.string().default("public-2026-12-20"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}
