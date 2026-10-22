import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Undugu Vero Studio",
  description: "Content management for Undugu Vero Social Ecosystem.",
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
