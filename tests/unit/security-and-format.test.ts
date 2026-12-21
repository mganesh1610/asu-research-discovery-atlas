import { describe, it, expect } from "vitest";
import {
  cleanOrgLabel,
  formatCompact,
  formatNumber,
  formatUsd,
  getInitials,
  matchStatusMeta,
} from "@/lib/format";
import { toPgVectorLiteral } from "@/lib/gemini-proxy";
import { runReadOnlyAnalyticsSql } from "@/lib/db";

describe("format utilities", () => {
  it("formats large USD grant figures cleanly", () => {
    expect(formatUsd(8_376_620_000)).toBe("$8.38B");
    expect(formatUsd(197_040_000)).toBe("$197.04M");
    expect(formatUsd(74_561)).toBe("$74.6K");
    expect(formatUsd(0)).toBe("$0");
  });

  it("formats numbers, initials, org labels, and provenance badges accurately", () => {
    expect(formatNumber(139149)).toBe("139,149");
    expect(formatCompact(7_620_000)).toBe("7.62M");
    expect(getInitials("Amanda (Urbina) Hunter")).toBe("AH");
    expect(cleanOrgLabel("Biodesign Center for Applied Structural Discovery", "ASD")).toBe("ASD");
    expect(
      cleanOrgLabel("School of Sustainable Engineering and the Built Environment", null, 24)
    ).toBe("Sustainable Engineering…");
    expect(matchStatusMeta("confirmed_match").tone).toBe("confirmed");
    expect(matchStatusMeta("possible_match").tone).toBe("possible");
  });

  it("serializes pgvector literals cleanly", () => {
    expect(toPgVectorLiteral([0.1, -0.25, 0.5])).toBe("[0.1,-0.25,0.5]");
  });
});

describe("read-only SQL guardrail parser", () => {
  it("blocks DDL, DML, and multi-statement queries before hitting Postgres", async () => {
    await expect(runReadOnlyAnalyticsSql("DROP TABLE public_atlas.people")).rejects.toThrow();
    await expect(runReadOnlyAnalyticsSql("DELETE FROM public_atlas.grants")).rejects.toThrow();
    await expect(
      runReadOnlyAnalyticsSql("SELECT 1; DROP TABLE public_atlas.people")
    ).rejects.toThrow();
    await expect(
      runReadOnlyAnalyticsSql("SELECT * FROM public_atlas.people; UPDATE public_atlas.people SET slug='x'")
    ).rejects.toThrow();
  });
});
