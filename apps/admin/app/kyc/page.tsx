import type { Metadata } from "next";
import Link from "next/link";
import { AdminReview } from "@uvse/web-kyc/admin-review";

export const metadata: Metadata = { title: "KYC review | Undugu Vero Admin" };

export default function KycReviewPage() {
  return <main className="workspace flow-page">
    <div className="workspace-card">
      <nav aria-label="Admin workspace"><Link href="/">Admin workspace</Link></nav>
      <h1>KYC review</h1>
      <AdminReview />
    </div>
  </main>;
}
