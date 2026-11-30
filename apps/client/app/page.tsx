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
        <h1 id="page-title">Member workspace</h1>
        <p>Manage your personal details and identity verification.</p>
        <Link className="flow-link" href="/profile">Profile and settings</Link>
      </section>
    </main>
  );
}
