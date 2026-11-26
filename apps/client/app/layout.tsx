import type { Metadata } from "next";
import { PwaRuntime } from "@uvse/pwa-runtime";
import "@uvse/pwa-runtime/styles.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Undugu Vero Client",
  description: "Undugu Vero client workspace.",
  applicationName: "UVSE Client",
  appleWebApp: {
    capable: true,
    title: "UVSE Client",
    statusBarStyle: "default",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <PwaRuntime appId="uvse-client">{children}</PwaRuntime>
      </body>
    </html>
  );
}
