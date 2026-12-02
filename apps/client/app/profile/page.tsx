import type { Metadata } from "next";
import Link from "next/link";
import { ClientProfile } from "@uvse/web-kyc/client-profile";

export const metadata: Metadata = { title: "Profile and settings | Undugu Vero Client" };

export default function ProfilePage() {
  return <main className="workspace flow-page">
    <div className="workspace-card">
      <nav aria-label="Member workspace"><Link href="/">Member workspace</Link></nav>
      <h1>Profile and settings</h1>
      <ClientProfile />
    </div>
  </main>;
}
