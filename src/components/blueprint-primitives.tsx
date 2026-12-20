"use client";

import React from "react";
import { clsx } from "clsx";

export function GeistGauge({
  value,
  max,
  label,
  sublabel,
  size = 86,
  accent = "#f06a93",
  trackColor = "rgba(255,255,255,0.14)",
  textColor = "#ffffff",
}: {
  value: number;
  max: number;
  label: string;
  sublabel?: string;
  size?: number;
  accent?: string;
  trackColor?: string;
  textColor?: string;
}) {
  const stroke = 6;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  const dash = circ * pct;

  return (
    <div
      data-slot="gauge"
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={trackColor}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={accent}
          strokeWidth={stroke}
          strokeDasharray={`${dash} ${circ}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">
        <span
          className="font-mono text-base font-semibold tabular-nums"
          style={{ color: textColor }}
        >
          {label}
        </span>
        {sublabel ? (
          <span className="font-mono text-[9px] uppercase tracking-wider text-neutral-400">
            {sublabel}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function StatusDot({
  tone = "confirmed",
  label,
  className,
}: {
  tone?: "confirmed" | "possible" | "ip" | "maroon" | "neutral";
  label?: string;
  className?: string;
}) {
  const dotClass = {
    confirmed: "bg-[#1f6b36]",
    possible: "bg-[#d97706]",
    ip: "bg-[#0f52ba]",
    maroon: "bg-[#8c1d40]",
    neutral: "bg-neutral-400",
  }[tone];

  return (
    <span className={clsx("inline-flex items-center gap-1.5 text-xs", className)}>
      <span className={clsx("h-1.5 w-1.5 rounded-full shrink-0", dotClass)} />
      {label ? <span>{label}</span> : null}
    </span>
  );
}

export function SourcePill({
  source,
  captured,
}: {
  source: string;
  captured?: string;
}) {
  const map: Record<string, { name: string; color: string }> = {
    asu_pure: { name: "Elsevier Pure", color: "bg-[#8c1d40]/10 text-[#8c1d40] border-[#8c1d40]/20" },
    skysong_innovations: { name: "Skysong IP", color: "bg-[#0f52ba]/10 text-[#0f52ba] border-[#0f52ba]/20" },
    asu_faculty_excellence: {
      name: "Faculty Excellence",
      color: "bg-[#1f6b36]/10 text-[#1f6b36] border-[#1f6b36]/20",
    },
  };
  const meta = map[source] || {
    name: source,
    color: "bg-neutral-100 text-neutral-700 border-neutral-200",
  };
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium",
        meta.color
      )}
    >
      <span>{meta.name}</span>
      {captured ? <span className="opacity-70">{captured.slice(0, 10)}</span> : null}
    </span>
  );
}

export function SimpleMarkdown({ text, dark = false }: { text: string; dark?: boolean }) {
  const lines = text.split("\n");
  return (
    <div className={clsx("space-y-2 text-[13px] leading-relaxed", dark ? "text-neutral-200" : "text-neutral-800")}>
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith("### ")) {
          return (
            <h4 key={i} className={clsx("pt-1 text-xs font-semibold uppercase tracking-wider", dark ? "text-[#f06a93]" : "text-[#8c1d40]")}>
              {trimmed.slice(4)}
            </h4>
          );
        }
        if (trimmed.startsWith("## ")) {
          return (
            <h3 key={i} className={clsx("pt-1 text-sm font-semibold", dark ? "text-white" : "text-neutral-900")}>
              {trimmed.slice(3)}
            </h3>
          );
        }
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className={dark ? "text-[#f06a93]" : "text-[#8c1d40]"}>•</span>
              <span>{renderInline(trimmed.slice(2), dark)}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(trimmed, dark)}</p>;
      })}
    </div>
  );
}

function renderInline(line: string, dark: boolean): React.ReactNode {
  // Highlight **bold** and [1] citation markers
  const parts = line.split(/(\*\*[^*]+\*\*|\[\d+\])/g);
  return parts.map((p, idx) => {
    if (p.startsWith("**") && p.endsWith("**")) {
      return (
        <strong key={idx} className={dark ? "font-semibold text-white" : "font-semibold text-neutral-950"}>
          {p.slice(2, -2)}
        </strong>
      );
    }
    if (/^\[\d+\]$/.test(p)) {
      return (
        <span
          key={idx}
          className={clsx(
            "mx-0.5 inline-flex items-center rounded px-1 py-0 font-mono text-[10px] font-semibold",
            dark
              ? "bg-[#f06a93]/20 text-[#f06a93] border border-[#f06a93]/30"
              : "bg-[#8c1d40]/10 text-[#8c1d40] border border-[#8c1d40]/20"
          )}
        >
          {p}
        </span>
      );
    }
    return <React.Fragment key={idx}>{p}</React.Fragment>;
  });
}
