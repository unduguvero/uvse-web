import Image from "next/image";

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
        <p>
          The web administration experience is being prepared. Your assigned
          organization scope will determine the tools available here.
        </p>
        <p className="status" role="status">
          Web migration in progress
        </p>
      </section>
    </main>
  );
}
