import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chat with English",
  description: "Your personal AI-powered English learning companion.",
  applicationName: "Chat with English",
  manifest: "/manifest.json",
};
export const viewport: Viewport = {
  themeColor: "#102a50",
  width: "device-width",
  initialScale: 1,
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}