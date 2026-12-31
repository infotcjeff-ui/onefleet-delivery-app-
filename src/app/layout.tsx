import type { Metadata } from "next";
import "./globals.css";
import "@/styles/theme.css";
import { AuthGate } from "@/components/layout/auth-gate";

export const metadata: Metadata = {
  title: "OneFleet | 系統管理員",
  description: "OneFleet 系統管理員入口",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-512x512.png", sizes: "512x512", type: "image/png" }],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-Hant"><body><AuthGate>{children}</AuthGate></body></html>;
}
