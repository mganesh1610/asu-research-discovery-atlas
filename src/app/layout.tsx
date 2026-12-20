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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} ${newsreader.variable}`}>
      <body className="antialiased">
        <AtlasShell>{children}</AtlasShell>
      </body>
    </html>
  );
}
