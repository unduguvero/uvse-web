"use client";

import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { errorMessage, flow, FlowError, json } from "./kyc";

type Context = { reference: { kind: string; id: string }; role: string; organization_name: string | null };
type Preview = { contexts: Context[]; setup_required: boolean; next_cursor: string | null };
type Session = { can_review: boolean; organization_name: string | null };

export function Workspace({ children }: { children: (session: Session) => ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [problem, setProblem] = useState("");

  async function checkSession() {
    try {
      setSession(await flow<Session>("session"));
      setProblem("");
    } catch (error) {
      setSession(null);
      if (!(error instanceof FlowError && error.status === 401)) setProblem(errorMessage(error));
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void flow<Session>("session", { signal: controller.signal }).then(setSession, error => {
      if (controller.signal.aborted) return;
      setSession(null);
      if (!(error instanceof FlowError && error.status === 401)) setProblem(errorMessage(error));
    });
    return () => controller.abort();
  }, []);

  async function signOut() {
    try {
      await flow("logout", { method: "POST" });
      setProblem("");
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setSession(null);
    }
  }

  return <>
    {problem && <p role="alert">{problem}</p>}
    {session === undefined && <p role="status">Checking your session…</p>}
    {session === null && <Login onReady={checkSession} />}
    {session && <>
      <div className="flow-toolbar">
        <span>{session.organization_name}</span>
        <button className="flow-secondary" type="button" onClick={() => void signOut()}>Sign out</button>
      </div>
      {children(session)}
    </>}
  </>;
}

function Login({ onReady }: { onReady: () => Promise<void> }) {
  const [stage, setStage] = useState<"password" | "totp" | "workspace">("password");
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function step(action: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try { await action(); } catch (error) { setProblem(errorMessage(error)); } finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const form = event.currentTarget;
    await step(async () => {
      if (stage === "password") {
        await flow("login", json("POST", { email: values.get("email"), password: values.get("password") }));
        form.reset();
        setStage("totp");
      } else {
        setPreview(await flow<Preview>("login/totp", json("POST", { code: values.get("code") })));
        form.reset();
        setStage("workspace");
      }
    });
  }

  function reset() {
    setStage("password");
    setPreview(undefined);
    setProblem("");
  }

  async function loadMore() {
    if (!preview?.next_cursor) return;
    const page = await flow<Preview>("login/contexts", json("POST", { cursor: preview.next_cursor }));
    setPreview({ ...page, contexts: [...preview.contexts, ...page.contexts] });
  }

  return <section className="flow-section" aria-label="Sign-in">
    {problem && <p role="alert">{problem}</p>}
    {stage !== "workspace" && <form className="flow-form" onSubmit={submit} key={stage}>
      {stage === "password" ? <>
        <label>Email<input name="email" type="email" autoComplete="username" required maxLength={320} /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={1024} /></label>
      </> : <label>Authenticator code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>}
      <button type="submit" disabled={busy}>{stage === "password" ? "Continue" : "Verify code"}</button>
    </form>}
    {stage === "workspace" && preview && <>
      {preview.setup_required ? <p>Finish your account setup or accept updated legal terms in the Undugu mobile app. Then sign in here again.</p> : <>
        <h2>Choose a workspace</h2>
        {preview.contexts.length === 0 && <p>No active workspace is available for this account.</p>}
        <ul className="flow-list">
          {preview.contexts.map(context => <li key={context.reference.id}>
            <button className="flow-secondary" type="button" disabled={busy} onClick={() => void step(async () => {
              await flow("login/complete", json("POST", { context: context.reference }));
              await onReady();
            })}>{context.organization_name ?? "Platform workspace"} · {context.role.replaceAll("_", " ")}</button>
          </li>)}
        </ul>
        {preview.next_cursor && <button type="button" disabled={busy} onClick={() => void step(loadMore)}>More workspaces</button>}
      </>}
    </>}
    {stage !== "password" && <button className="flow-secondary" type="button" disabled={busy} onClick={reset}>Start over</button>}
  </section>;
}
