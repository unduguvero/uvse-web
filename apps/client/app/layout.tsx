import type { Metadata } from "next";
import { PwaRuntime } from "@uvse/pwa-runtime";
import "@uvse/pwa-runtime/styles.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Undugu Vero",
  description: "Member workspace for Undugu Vero.",
  applicationName: "UVSE",
  appleWebApp: {
    capable: true,
    title: "UVSE",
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
