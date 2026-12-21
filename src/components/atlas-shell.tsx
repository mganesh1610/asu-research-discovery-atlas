"use client";

import React, { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import {
  Compass,
  Users,
  Network,
  BookOpen,
  BarChart3,
  Shield,
  Award,
  Sparkles,
  Search,
  ChevronLeft,
  ChevronRight,
  Microscope,
  Trophy,
  Menu,
  X,
  Sun,
  Moon,
} from "lucide-react";
import { clsx } from "clsx";
import { SmokedGlassAiDrawer, type AiChatScope } from "./smoked-glass-ai-drawer";

export type AtlasTheme = "light" | "dark";

interface AtlasUiContextValue {
  openAiDrawer: (opts?: { prompt?: string; scope?: AiChatScope }) => void;
  openCommandPalette: () => void;
  theme: AtlasTheme;
  toggleTheme: () => void;
  setTheme: (next: AtlasTheme) => void;
}

const AtlasUiContext = createContext<AtlasUiContextValue>({
  openAiDrawer: () => {},
  openCommandPalette: () => {},
  theme: "light",
  toggleTheme: () => {},
  setTheme: () => {},
});

export function useAtlasUi() {
  return useContext(AtlasUiContext);
}

// External theme store subscribed to html.dark + custom "atlas-theme-change" event
const themeListeners = new Set<() => void>();

function subscribeTheme(cb: () => void) {
  themeListeners.add(cb);
  return () => {
    themeListeners.delete(cb);
  };
}

function getClientThemeSnapshot(): AtlasTheme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function getServerThemeSnapshot(): AtlasTheme {
  return "light";
}

function applyDocumentTheme(next: AtlasTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (next === "dark") {
    root.classList.add("dark");
    root.classList.remove("light");
    root.style.colorScheme = "dark";
    meta?.setAttribute("content", "dark");
  } else {
    root.classList.remove("dark");
    root.classList.add("light");
    root.style.colorScheme = "only light";
    meta?.setAttribute("content", "only light");
  }
  try {
    localStorage.setItem("atlas-theme-mode", next);
    localStorage.removeItem("atlas-theme");
  } catch {
    // ignore storage errors
  }
  themeListeners.forEach((fn) => fn());
}

interface SearchHit {
  kind: string;
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  metric: string;
}

const EXPLORE_NAV = [
  { href: "/", label: "Discover", icon: Compass },
  { href: "/scholars", label: "Scholars", icon: Users, badge: "2,433" },
  { href: "/network", label: "Units Network", icon: Network, badge: "322" },
];

const INDEX_NAV = [
  { href: "/publications", label: "Publications", icon: BookOpen, badge: "139.1K" },
  { href: "/funding", label: "Funding Runway", icon: BarChart3, badge: "$8.38B" },
  { href: "/technologies", label: "Skysong IP", icon: Shield, badge: "1,405" },
  { href: "/network#excellence", label: "Faculty Excellence", icon: Award, badge: "2,053" },
];

const MOBILE_TABS = [
  { href: "/", label: "Discover", icon: Compass },
  { href: "/scholars", label: "Scholars", icon: Users },
  { href: "/network", label: "Units", icon: Network },
  { href: "/funding", label: "Funding", icon: BarChart3 },
];

export function AtlasShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const theme = useSyncExternalStore(subscribeTheme, getClientThemeSnapshot, getServerThemeSnapshot);

  const [cmdOpen, setCmdOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [aiScope, setAiScope] = useState<AiChatScope | undefined>(undefined);
  const [aiPrompt, setAiPrompt] = useState<string | undefined>(undefined);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchMs, setSearchMs] = useState<number | null>(null);

  const toggleTheme = () => {
    applyDocumentTheme(theme === "dark" ? "light" : "dark");
  };

  // Global keyboard shortcuts: Cmd/Ctrl+K (Omni-search), Cmd/Ctrl+J (AI Drawer), Cmd/Ctrl+Shift+L (Theme)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setAiOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        applyDocumentTheme(getClientThemeSnapshot() === "dark" ? "light" : "dark");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Sub-30ms live Postgres omni-search
  useEffect(() => {
    if (!cmdOpen || q.trim().length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q.trim())}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        setHits(data.results || []);
        setSearchMs(data.elapsedMs ?? null);
      } catch {
        // ignore abort
      }
    }, 90);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, cmdOpen]);

  const visibleHits = q.trim().length < 2 ? [] : hits;
  const visibleSearchMs = q.trim().length < 2 ? null : searchMs;

  function openAiDrawer(opts?: { prompt?: string; scope?: AiChatScope }) {
    if (opts?.scope) setAiScope(opts.scope);
    if (opts?.prompt) setAiPrompt(opts.prompt);
    setAiOpen(true);
  }

  function handleHitSelect(hit: SearchHit) {
    setCmdOpen(false);
    setQ("");
    if (hit.kind === "researcher") router.push(`/scholars/${hit.slug}`);
    else if (hit.kind === "grant") router.push(`/grants/${hit.id}`);
    else if (hit.kind === "technology") router.push(`/technologies?q=${encodeURIComponent(hit.title.split(" — ")[0])}`);
    else router.push(`/publications?q=${encodeURIComponent(hit.title.slice(0, 60))}`);
  }

  const routeLabel =
    pathname === "/"
      ? "discover"
      : pathname.replace(/^\//, "").split("/")[0] || "discover";

  return (
    <AtlasUiContext.Provider
      value={{
        openAiDrawer,
        openCommandPalette: () => setCmdOpen(true),
        theme,
        toggleTheme,
        setTheme: applyDocumentTheme,
      }}
    >
      <div className="min-h-screen bg-[#f8f7f4] text-[#171717] transition-colors">
        {/* Floating Apple 27 Liquid Glass Sidebar (Desktop) */}
        <aside className="liquid-glass fixed left-3 top-3 bottom-3 z-30 hidden w-[236px] flex-col justify-between rounded-2xl p-3 lg:flex">
          <div className="space-y-4 overflow-y-auto pr-0.5">
            {/* Brand mark */}
            <Link href="/" className="block rounded-xl px-2 py-1.5 transition hover:bg-black/[0.04] dark:hover:bg-white/[0.06]">
              <div className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rotate-45 bg-[#171717] dark:bg-[#f06a93]" />
                <span className="text-[13px] font-semibold tracking-tight text-neutral-950 dark:text-white">
                  asu-public-atlas
                </span>
              </div>
              <div className="mt-0.5 pl-4 font-mono text-[9px] uppercase tracking-widest text-neutral-500">
                GLASS BLUEPRINT · PG18
              </div>
            </Link>

            {/* Explore */}
            <nav className="space-y-0.5">
              <div className="px-2 pb-1 font-mono text-[9px] uppercase tracking-widest text-neutral-400">
                Explore
              </div>
              {EXPLORE_NAV.map((item) => {
                const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={clsx(
                      "flex items-center justify-between rounded-xl px-2.5 py-2 text-[12.5px] font-medium transition",
                      active
                        ? "bg-[#171717] text-white shadow-sm dark:bg-[#f2efe9] dark:text-[#0a0b0e]"
                        : "text-neutral-700 hover:bg-black/[0.05] hover:text-neutral-950 dark:hover:bg-white/[0.06]"
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                    </span>
                    {item.badge ? (
                      <span
                        className={clsx(
                          "font-mono text-[10px] tabular-nums",
                          active ? "text-neutral-300 dark:text-neutral-600" : "text-neutral-400"
                        )}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>

            {/* Public Index */}
            <nav className="space-y-0.5">
              <div className="px-2 pb-1 font-mono text-[9px] uppercase tracking-widest text-neutral-400">
                Public Index
              </div>
              {INDEX_NAV.map((item) => {
                const baseHref = item.href.split("#")[0];
                const active = pathname === baseHref && !item.href.includes("#");
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={clsx(
                      "flex items-center justify-between rounded-xl px-2.5 py-1.5 text-[12.5px] font-medium transition",
                      active
                        ? "bg-[#171717] text-white shadow-sm dark:bg-[#f2efe9] dark:text-[#0a0b0e]"
                        : "text-neutral-700 hover:bg-black/[0.05] hover:text-neutral-950 dark:hover:bg-white/[0.06]"
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                    </span>
                    <span
                      className={clsx(
                        "font-mono text-[10px] tabular-nums",
                        active ? "text-neutral-300 dark:text-neutral-600" : "text-neutral-400"
                      )}
                    >
                      {item.badge}
                    </span>
                  </Link>
                );
              })}
            </nav>

            {/* Intelligence */}
            <nav className="space-y-0.5">
              <div className="px-2 pb-1 font-mono text-[9px] uppercase tracking-widest text-neutral-400">
                Intelligence
              </div>
              <Link
                href="/ai"
                className={clsx(
                  "flex items-center justify-between rounded-xl px-2.5 py-1.5 text-[12.5px] font-medium transition",
                  pathname === "/ai"
                    ? "bg-[#171717] text-white shadow-sm dark:bg-[#f2efe9] dark:text-[#0a0b0e]"
                    : "text-neutral-700 hover:bg-black/[0.05] hover:text-neutral-950 dark:hover:bg-white/[0.06]"
                )}
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-[#8c1d40]" />
                  Atlas AI Studio
                </span>
                <span className="font-mono text-[10px] text-neutral-400">⌘J</span>
              </Link>
            </nav>

            {/* Dedicated Hubs */}
            <div className="space-y-1.5">
              <div className="px-2 font-mono text-[9px] uppercase tracking-widest text-neutral-400">
                Dedicated Hubs
              </div>
              <Link
                href="/biodesign"
                className={clsx(
                  "flex items-center justify-between rounded-xl border px-2.5 py-2 text-xs font-medium transition",
                  pathname === "/biodesign"
                    ? "border-[#1f6b36]/40 bg-[#1f6b36]/12 text-[#1f6b36]"
                    : "border-[#1f6b36]/20 bg-[#1f6b36]/[0.06] text-[#1f6b36] hover:bg-[#1f6b36]/12"
                )}
              >
                <span className="flex items-center gap-2">
                  <Microscope className="h-3.5 w-3.5" />
                  Biodesign Institute
                </span>
                <span className="font-mono text-[10px] font-semibold">177</span>
              </Link>
              <Link
                href="/funding?tab=leaderboard"
                className="flex items-center justify-between rounded-xl border border-[#8c1d40]/20 bg-[#8c1d40]/[0.06] px-2.5 py-2 text-xs font-medium text-[#8c1d40] transition hover:bg-[#8c1d40]/12"
              >
                <span className="flex items-center gap-2">
                  <Trophy className="h-3.5 w-3.5" />
                  Remaining Funds
                </span>
                <span className="font-mono text-[10px] font-semibold">TOP</span>
              </Link>
            </div>

            {/* Verified Public Snapshots */}
            <div className="space-y-1 px-2 pt-1 font-mono text-[10px] text-neutral-500">
              <div className="text-[9px] uppercase tracking-widest text-neutral-400">
                Verified Snapshots
              </div>
              <div className="flex justify-between">
                <span className="text-[#8c1d40]">● Elsevier Pure</span>
                <span>2026-10-08</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#0f52ba]">● Skysong IP</span>
                <span>2026-12-02</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#1f6b36]">● Excellence</span>
                <span>2026-12-02</span>
              </div>
            </div>
          </div>

          {/* Sidebar Footer: Segmented Theme Switch + Public Firewall Badge */}
          <div className="mt-2 space-y-2">
            <div className="grid grid-cols-2 rounded-xl border border-black/10 bg-[#faf9f6] p-0.5 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => applyDocumentTheme("light")}
                className={clsx(
                  "flex items-center justify-center gap-1.5 rounded-lg py-1 font-medium transition",
                  theme === "light"
                    ? "bg-[#171717] text-white shadow-xs"
                    : "text-neutral-500 hover:text-neutral-900"
                )}
              >
                <Sun className="h-3 w-3" />
                Paper
              </button>
              <button
                type="button"
                onClick={() => applyDocumentTheme("dark")}
                className={clsx(
                  "flex items-center justify-center gap-1.5 rounded-lg py-1 font-medium transition",
                  theme === "dark"
                    ? "bg-[#f2efe9] text-[#0a0b0e] shadow-xs"
                    : "text-neutral-500 hover:text-neutral-900"
                )}
                data-keep-light={theme === "dark" ? "true" : undefined}
              >
                <Moon className="h-3 w-3" />
                Obsidian
              </button>
            </div>

            <div className="rounded-xl border border-[#1f6b36]/20 bg-[#1f6b36]/[0.06] p-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold text-[#1f6b36]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1f6b36] dark:bg-[#52c478]" />
                PUBLIC FIREWALL ACTIVE
              </div>
              <p className="mt-1 text-[10px] leading-snug text-neutral-600">
                Nexus Roster, Biodesign DB user IDs &amp; private emails excluded.
              </p>
            </div>
          </div>
        </aside>

        {/* Main Viewport */}
        <div className="flex min-h-screen flex-col lg:pl-[260px]">
          {/* Floating Glass Header Bar */}
          <header className="sticky top-0 z-20 flex items-center justify-between gap-2.5 bg-[#f8f7f4]/85 px-4 py-3 backdrop-blur-md lg:px-6">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMobileMenu((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-black/10 bg-white lg:hidden"
                aria-label="Toggle navigation"
              >
                {mobileMenu ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
              <div className="hidden items-center rounded-full border border-black/10 bg-white/90 p-0.5 shadow-xs sm:flex">
                <button
                  onClick={() => router.back()}
                  className="rounded-full p-1.5 text-neutral-500 hover:bg-black/5 hover:text-neutral-900 dark:hover:bg-white/10"
                  aria-label="Back"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => router.forward()}
                  className="rounded-full p-1.5 text-neutral-500 hover:bg-black/5 hover:text-neutral-900 dark:hover:bg-white/10"
                  aria-label="Forward"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <span className="font-mono text-xs font-medium text-neutral-600">{routeLabel}</span>
            </div>

            {/* Glass Command Capsule (⌘K) */}
            <button
              onClick={() => setCmdOpen(true)}
              className="flex h-9 w-full max-w-[420px] items-center justify-between rounded-full border border-black/10 bg-white/90 px-3.5 text-xs text-neutral-500 shadow-xs transition hover:border-black/20 hover:bg-white"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 text-neutral-400" />
                <span className="truncate">Search 2,433 scholars, 139K papers, $8.38B grants, or IP...</span>
              </span>
              <kbd className="ml-2 rounded border border-black/10 bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-600">
                ⌘K
              </kbd>
            </button>

            {/* Right Actions: Scope Quick Pill + Theme Toggle + Smoked Glass Atlas AI Launcher */}
            <div className="flex shrink-0 items-center gap-2">
              <div className="hidden shrink-0 items-center whitespace-nowrap rounded-full border border-black/10 bg-white/90 p-0.5 text-[11px] font-medium xl:flex">
                <Link
                  href="/"
                  data-keep-light={pathname === "/" && theme === "dark" ? "true" : undefined}
                  className={clsx(
                    "rounded-full px-3 py-1 transition",
                    pathname === "/"
                      ? "bg-[#171717] text-white dark:bg-[#f2efe9] dark:text-[#0a0b0e]"
                      : "text-neutral-600 hover:text-neutral-950"
                  )}
                >
                  All Public
                </Link>
                <Link
                  href="/biodesign"
                  data-keep-light={pathname === "/biodesign" && theme === "dark" ? "true" : undefined}
                  className={clsx(
                    "rounded-full px-3 py-1 transition",
                    pathname === "/biodesign"
                      ? "bg-[#171717] text-white dark:bg-[#f2efe9] dark:text-[#0a0b0e]"
                      : "text-neutral-600 hover:text-neutral-950"
                  )}
                >
                  Biodesign
                </Link>
                <Link
                  href="/funding"
                  data-keep-light={pathname === "/funding" && theme === "dark" ? "true" : undefined}
                  className={clsx(
                    "rounded-full px-3 py-1 transition",
                    pathname === "/funding"
                      ? "bg-[#171717] text-white dark:bg-[#f2efe9] dark:text-[#0a0b0e]"
                      : "text-neutral-600 hover:text-neutral-950"
                  )}
                >
                  Runway
                </Link>
              </div>

              {/* Persistent Light / Dark Mode Toggle Button */}
              <button
                type="button"
                data-slot="theme-toggle"
                onClick={toggleTheme}
                title={`Switch to ${theme === "dark" ? "Light (Sonoran Paper)" : "Dark (Obsidian Blueprint)"} mode (⌘⇧L)`}
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
                className="flex h-9 items-center gap-1.5 rounded-full border border-black/10 bg-white/90 px-3 font-mono text-[11px] font-medium text-neutral-700 shadow-xs transition hover:border-black/25 hover:bg-white"
              >
                {theme === "dark" ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-[#f5b041]" />
                    <span className="hidden sm:inline">Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-[#8c1d40]" />
                    <span className="hidden sm:inline">Dark</span>
                  </>
                )}
              </button>

              <button
                onClick={() => setAiOpen(true)}
                className="flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-[#111214] px-4 text-xs font-medium text-white shadow-sm transition hover:bg-[#23252a] dark:border dark:border-white/15 dark:bg-[#1b1e26]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#f06a93]" />
                <span>Atlas AI</span>
                <span className="hidden font-mono text-[10px] text-neutral-400 sm:inline">⌘J</span>
              </button>
            </div>
          </header>

          {/* Mobile Drawer Nav */}
          {mobileMenu ? (
            <div className="border-b border-black/10 bg-white px-4 py-3 lg:hidden">
              <div className="grid grid-cols-2 gap-2 text-xs font-medium">
                {[
                  ...EXPLORE_NAV,
                  ...INDEX_NAV,
                  { href: "/biodesign", label: "Biodesign (177)", icon: Microscope },
                  { href: "/ai", label: "Atlas AI Studio", icon: Sparkles },
                ].map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenu(false)}
                    className="flex items-center gap-2 rounded-lg border border-black/10 px-3 py-2 hover:bg-neutral-50"
                  >
                    <item.icon className="h-3.5 w-3.5 text-[#8c1d40]" />
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          <main className="flex-1 px-4 pb-24 pt-2 lg:px-6 lg:pb-16">{children}</main>
        </div>

        {/* Floating iOS 27 × Geist Mobile Bottom Liquid Glass Tab Bar + AI Orb (Figma Screen 04 · 78:4) */}
        <div className="fixed inset-x-0 bottom-3 z-30 flex items-center justify-center gap-2.5 px-4 lg:hidden">
          <nav
            aria-label="Mobile primary navigation"
            className="liquid-glass flex flex-1 max-w-[330px] items-center justify-between rounded-full p-1.5"
          >
            {MOBILE_TABS.map((tab) => {
              const active = tab.href === "/" ? pathname === "/" : pathname.startsWith(tab.href);
              const Icon = tab.icon;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  data-keep-light={active && theme === "dark" ? "true" : undefined}
                  className={clsx(
                    "flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[10px] font-medium transition",
                    active
                      ? "bg-[#171717] text-white dark:bg-[#f2efe9] dark:text-[#0a0b0e]"
                      : "text-neutral-600"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </Link>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => setAiOpen(true)}
            aria-label="Open Atlas AI"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#111214] text-[#f06a93] shadow-lg ring-1 ring-white/15"
          >
            <Sparkles className="h-5 w-5" />
          </button>
        </div>

        {/* Smoked Glass AI Drawer */}
        <SmokedGlassAiDrawer
          key={`${aiScope?.personId || "global"}-${aiPrompt || ""}`}
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          scope={aiScope}
          initialPrompt={aiPrompt}
        />

        {/* Global ⌘K Omni-Search Command Palette */}
        {cmdOpen ? (
          <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-20 backdrop-blur-xs"
            onClick={() => setCmdOpen(false)}
          >
            <div
              className="w-[min(640px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-black/15 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <Command shouldFilter={false}>
                <div className="flex items-center border-b border-black/10 px-4">
                  <Search className="mr-2.5 h-4 w-4 text-neutral-400" />
                  <Command.Input
                    value={q}
                    onValueChange={setQ}
                    placeholder="Type a researcher, DOI, Skysong case ID, or research topic..."
                    autoFocus
                    className="h-12 flex-1 bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-400"
                  />
                  {visibleSearchMs !== null ? (
                    <span className="rounded-full bg-[#1f6b36]/10 px-2 py-0.5 font-mono text-[10px] font-medium text-[#1f6b36]">
                      {visibleSearchMs} ms
                    </span>
                  ) : null}
                </div>
                <Command.List className="max-h-[420px] overflow-y-auto p-2">
                  {q.trim().length < 2 ? (
                    <div className="p-4 text-xs text-neutral-500">
                      Try searching{" "}
                      {["nanotechnology", "Westerhoff", "Vel Murugan", "PFAS", "CRISPR"].map(
                        (s) => (
                          <button
                            key={s}
                            onClick={() => setQ(s)}
                            className="mr-1.5 rounded-full border border-black/10 bg-neutral-50 px-2.5 py-1 font-mono text-[11px] text-neutral-700 hover:bg-neutral-100"
                          >
                            {s}
                          </button>
                        )
                      )}
                    </div>
                  ) : visibleHits.length === 0 ? (
                    <div className="p-4 text-center text-xs text-neutral-500">
                      No matching public records. Press Enter to ask Atlas AI instead.
                    </div>
                  ) : (
                    ["researcher", "technology", "grant", "publication"].map((kind) => {
                      const group = visibleHits.filter((h) => h.kind === kind);
                      if (group.length === 0) return null;
                      const headingMap: Record<string, string> = {
                        researcher: "RESEARCHERS",
                        technology: "TECHNOLOGIES",
                        grant: "GRANTS",
                        publication: "PUBLICATIONS",
                      };
                      return (
                        <Command.Group
                          key={kind}
                          heading={headingMap[kind] ?? kind.toUpperCase()}
                          className="mb-2 px-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:text-neutral-400"
                        >
                          {group.map((h) => (
                            <Command.Item
                              key={`${h.kind}-${h.id}`}
                              value={`${h.kind}-${h.id}-${h.title}`}
                              onSelect={() => handleHitSelect(h)}
                              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs hover:bg-neutral-100 aria-selected:bg-neutral-100"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-medium text-neutral-900">
                                  {h.title}
                                </div>
                                <div className="truncate text-[11px] text-neutral-500">
                                  {h.subtitle}
                                </div>
                              </div>
                              <span className="shrink-0 font-mono text-[10px] text-[#8c1d40]">
                                {h.metric}
                              </span>
                            </Command.Item>
                          ))}
                        </Command.Group>
                      );
                    })
                  )}
                </Command.List>
                <div className="flex items-center justify-between border-t border-black/10 bg-neutral-50 px-4 py-2 font-mono text-[10px] text-neutral-500">
                  <span>PostgreSQL 18 GIN FTS + pg_trgm · Public Scope Only</span>
                  <button
                    onClick={() => {
                      const prompt = q.trim();
                      setCmdOpen(false);
                      openAiDrawer({ prompt: prompt || undefined });
                    }}
                    className="font-semibold text-[#8c1d40] hover:underline"
                  >
                    Ask Atlas AI about &ldquo;{q.trim() || "..."}&rdquo; →
                  </button>
                </div>
              </Command>
            </div>
          </div>
        ) : null}
      </div>
    </AtlasUiContext.Provider>
  );
}
