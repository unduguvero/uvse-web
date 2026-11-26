import type { Metadata } from "next";
import { PwaRuntime } from "@uvse/pwa-runtime";
import "@uvse/pwa-runtime/styles.css";

export const metadata: Metadata = {
  title: "Undugu Vero Studio",
  description: "Content management for Undugu Vero Social Ecosystem.",
  applicationName: "UVSE Studio",
  appleWebApp: {
    capable: true,
    title: "UVSE Studio",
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
        <PwaRuntime appId="uvse-studio">{children}</PwaRuntime>
      </body>
    </html>
  );
}
