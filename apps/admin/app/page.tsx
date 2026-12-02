import Image from "next/image";
import Link from "next/link";

export default function HomePage() {
  return (
    <main className="workspace">
      <section className="workspace-card" aria-labelledby="page-title">
        <Image
          alt="Undugu Vero logo"
          height={96}
          priority
          src="/brand/undugu-logo.svg"
          width={96}
        />
        <p className="eyebrow">Undugu Vero Social Ecosystem</p>
        <h1 id="page-title">Admin workspace</h1>
        <p>Review identity verification cases in your assigned workspace.</p>
        <Link className="flow-link" href="/kyc">KYC review</Link>
      </section>
    </main>
  );
}
