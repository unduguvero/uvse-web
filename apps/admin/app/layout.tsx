import type { Metadata } from "next";
import { PwaRuntime } from "@uvse/pwa-runtime";
import "@uvse/pwa-runtime/styles.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Undugu Vero Admin",
  description: "Undugu Vero administrative workspace.",
  applicationName: "UVSE Admin",
  appleWebApp: {
    capable: true,
    title: "UVSE Admin",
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
        <PwaRuntime appId="uvse-admin">{children}</PwaRuntime>
      </body>
    </html>
  );
}
