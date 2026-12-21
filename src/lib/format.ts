export function formatUsd(amount: number | string | null | undefined): string {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n) || n === 0) return "$0";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function formatNumber(n: number | string | null | undefined): string {
  const num = Number(n ?? 0);
  if (!Number.isFinite(num)) return "0";
  return new Intl.NumberFormat("en-US").format(Math.round(num));
}

export function formatCompact(n: number | string | null | undefined): string {
  const num = Number(n ?? 0);
  if (!Number.isFinite(num)) return "0";
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return String(Math.round(num));
}

export function getInitials(name: string): string {
  const parts = name
    .replace(/\([^)]*\)/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "AS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatDateShort(raw: string | null | undefined): string {
  if (!raw) return "n.d.";
  return String(raw).slice(0, 10);
}

export function matchStatusMeta(status: string | null | undefined): {
  label: string;
  tone: "confirmed" | "possible" | "neutral";
} {
  switch (status) {
    case "confirmed_match":
      return { label: "Confirmed Public Match", tone: "confirmed" };
    case "possible_match":
      return { label: "Possible Match (Unverified)", tone: "possible" };
    case "observed_conflict":
      return { label: "Observed Conflict", tone: "possible" };
    default:
      return { label: "Source Native", tone: "neutral" };
  }
}

export function cleanOrgLabel(
  name: string | null | undefined,
  code?: string | null,
  maxLen = 28
): string {
  if (code && code.trim().length >= 2 && code.trim().length <= 14) {
    return code.trim();
  }
  if (!name) return "ASU Unit";
  const cleaned = name
    .replace(/^Biodesign Center for\s+/i, "Biodesign ")
    .replace(/^Virginia G\. Piper Center for\s+/i, "Biodesign ")
    .replace(/^Swette Center for\s+/i, "Swette ")
    .replace(/^Ira A\. Fulton Schools of Engineering$/i, "Fulton Engineering")
    .replace(/^School of\s+/i, "")
    .replace(/^Department of\s+/i, "")
    .replace(/,\s*Center for$/i, "")
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  const words = cleaned.split(/\s+/);
  let acc = "";
  for (const w of words) {
    if ((acc + " " + w).trim().length > maxLen) break;
    acc = (acc + " " + w).trim();
  }
  return acc.length >= 8 ? `${acc}…` : `${cleaned.slice(0, maxLen - 1)}…`;
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = "text/plain;charset=utf-8"
): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportRowsToCsv(
  filename: string,
  rows: Record<string, unknown>[]
): void {
  if (!rows || rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escapeCsv = (val: unknown) => {
    const s = val === null || val === undefined ? "" : String(val);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    headers.join(","),
    ...rows.map((r) => headers.map((h) => escapeCsv(r[h])).join(",")),
  ];
  downloadTextFile(filename, lines.join("\n"), "text/csv;charset=utf-8");
}
