import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Undugu Vero Admin",
  description: "Undugu Vero administrative workspace.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
