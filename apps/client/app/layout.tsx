import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Undugu Vero Client",
  description: "Undugu Vero client workspace.",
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
