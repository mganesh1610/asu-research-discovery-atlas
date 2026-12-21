import type { Metadata } from "next";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import "./globals.css";
import { AtlasShell } from "@/components/atlas-shell";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
});

export const metadata: Metadata = {
  title: "ASU Research Discovery Atlas — Glass Blueprint",
  description:
    "Public research intelligence across 2,433 ASU scholars, 139,149 publications, $8.38B in sponsored grants, 1,405 Skysong IP cases, and 2,053 Faculty Excellence honors powered by PostgreSQL 18, pgvector, and Gemini.",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('atlas-theme-mode');var root=document.documentElement;var meta=document.querySelector('meta[name="color-scheme"]');if(t==='dark'){root.classList.add('dark');root.classList.remove('light');root.style.colorScheme='dark';if(meta)meta.setAttribute('content','dark');}else{root.classList.remove('dark');root.classList.add('light');root.style.colorScheme='only light';if(meta)meta.setAttribute('content','only light');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      style={{ colorScheme: "only light" }}
      className={`${geist.variable} ${geistMono.variable} ${newsreader.variable} light`}
    >
      <head>
        <meta name="color-scheme" content="only light" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="antialiased">
        <AtlasShell>{children}</AtlasShell>
      </body>
    </html>
  );
}
