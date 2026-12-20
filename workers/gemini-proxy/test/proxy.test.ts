import { describe, it, expect } from "vitest";
import { SELF } from "cloudflare:test";

describe("asu-atlas-gemini-proxy security & routing", () => {
  it("returns health metadata without leaking secrets", async () => {
    const res = await SELF.fetch("https://proxy.local/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.service).toBe("asu-atlas-gemini-proxy");
    expect(JSON.stringify(body)).not.toContain("AIza");
  });

  it("blocks disallowed models with 403", async () => {
    const res = await SELF.fetch(
      "https://proxy.local/v1beta/models/gemini-2.5-pro:generateContent",
      { method: "POST", body: "{}" }
    );
    expect(res.status).toBe(403);
  });

  it("rejects unauthenticated requests to allowed live routes with 401", async () => {
    const res = await SELF.fetch(
      "https://proxy.local/v1beta/models/gemini-2.5-flash:generateContent",
      { method: "POST", body: "{}" }
    );
    expect(res.status).toBe(401);
  });

  it("rejects batch routes without BATCH_TOKEN", async () => {
    const res = await SELF.fetch("https://proxy.local/upload/v1beta/files", {
      method: "POST",
      headers: { Authorization: "Bearer wrong-token" },
      body: "{}",
    });
    expect(res.status).toBe(401);
  });
});
