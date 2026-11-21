"use client";

import { useEffect, useRef, useState } from "react";

type LoginChallenge = { challenge_token: string };
type LoginProof = {
  proof_token: string;
  preview: { contexts: ApiContext[]; missing_gates: string[] };
};
type ApiContext = {
  reference: { kind: string; id: string };
  role: string;
  organization_id: string | null;
  organization_name: string | null;
  organization_kind: string | null;
  capabilities: string[];
};
type ApiSession = {
  access_token: string;
  session_id: string;
  expires_at: string;
};
type LoginCompleteSession = ApiSession & { refresh_token: string };
type PendingCase = {
  subject_id: string;
  organization_id: string;
  status: string;
  revision: number;
  document_count: number;
  updated_at: string;
};
type KycDetails = {
  status: string;
  revision: number;
  organization_id: string | null;
  document_set_type: string | null;
  documents: Array<{
    id: string;
    document_type: string;
    media_type: string;
    byte_length: number;
    page_count: number | null;
    created_at: string;
  }>;
  national_id_number: string | null;
  passport_number: string | null;
  kra_pin: string | null;
  kra_pin_status: string;
  has_kra_pin_certificate: boolean;
};
type KycDecision = "verified" | "needs_changes" | "rejected";

const KRA_PIN_CHECKER_URL = "https://itax.kra.go.ke/KRA-Portal/pinChecker.htm?actionCode=loadPage";
const inputStyle: React.CSSProperties = {
  width: "100%",
  minHeight: 40,
  boxSizing: "border-box",
  border: "1px solid #cbd5d1",
  borderRadius: 8,
  padding: "8px 12px",
  color: "#18352d",
  background: "#fff",
};
const primaryButton: React.CSSProperties = {
  minHeight: 40,
  border: 0,
  borderRadius: 8,
  padding: "8px 14px",
  color: "#fff",
  background: "#165b48",
  fontWeight: 650,
  cursor: "pointer",
};
const secondaryButton: React.CSSProperties = {
  ...primaryButton,
  color: "#18352d",
  background: "#e9f1ed",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function responseJson<T>(response: Response): Promise<T> {
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    throw new Error(
      error && typeof error.message === "string"
        ? error.message
        : "The KYC service could not complete this request.",
    );
  }
  return payload as T;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "The KYC service could not complete this request.";
}

function hasReviewCapability(context: ApiContext) {
  return context.capabilities.includes("kyc.review") && context.organization_id !== null;
}

function documentLabel(kind: string) {
  return kind.replaceAll("_", " ");
}

export function KycReviewTool() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [proof, setProof] = useState<LoginProof | null>(null);
  const [contexts, setContexts] = useState<ApiContext[]>([]);
  const [selectedContext, setSelectedContext] = useState<ApiContext | null>(null);
  const [session, setSession] = useState<ApiSession | null>(null);
  const [cases, setCases] = useState<PendingCase[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [details, setDetails] = useState<KycDetails | null>(null);
  const [documentUrl, setDocumentUrl] = useState<string | null>(null);
  const [documentMediaType, setDocumentMediaType] = useState<string | null>(null);
  const [kraAttested, setKraAttested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const credentialsRef = useRef<ApiSession | null>(null);
  const documentUrlRef = useRef<string | null>(null);

  const hasDocument = Boolean(details?.documents.length);
  const hasKraEvidence = Boolean(details?.kra_pin || details?.has_kra_pin_certificate);
  const canVerifyIdentity =
    !details?.kra_pin || details.kra_pin_status === "verified";

  async function callJson<T>(path: string, body: unknown, accessToken?: string) {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
    return responseJson<T>(await fetch(`/api/uvse/kyc/${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
    }));
  }

  async function loadQueue(currentSession = session, context = selectedContext) {
    if (!currentSession || !context?.organization_id) return;
    const query = new URLSearchParams({ organization_id: context.organization_id, limit: "50" });
    const response = await fetch(`/api/uvse/kyc/admin/kyc/pending?${query}`, {
      headers: { Authorization: `Bearer ${currentSession.access_token}` },
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
    });
    const payload = await responseJson<{ cases: PendingCase[] }>(response);
    setCases(payload.cases);
  }

  async function loadDetails(subjectId: string, currentSession = session) {
    if (!currentSession) return;
    const response = await fetch(`/api/uvse/kyc/admin/kyc/${subjectId}`, {
      headers: { Authorization: `Bearer ${currentSession.access_token}` },
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
    });
    const result = await responseJson<KycDetails>(response);
    setDetails(result);
    setSelectedSubject(subjectId);
    setKraAttested(false);
    clearDocument();
  }

  function clearDocument() {
    if (documentUrlRef.current) URL.revokeObjectURL(documentUrlRef.current);
    documentUrlRef.current = null;
    setDocumentUrl(null);
    setDocumentMediaType(null);
  }

  async function startLogin() {
    setBusy(true);
    setError(null);
    try {
      const result = await callJson<LoginChallenge>("auth/login", {
        email: email.trim(),
        password,
        audience: "admin",
      });
      setChallengeToken(result.challenge_token);
      setPassword("");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function proveTotp() {
    if (!challengeToken) return;
    setBusy(true);
    setError(null);
    try {
      const result = await callJson<LoginProof>("auth/login/totp", {
        audience: "admin",
        challenge_token: challengeToken,
        code: totpCode,
      });
      const eligible = result.preview.contexts.filter(hasReviewCapability);
      setProof(result);
      setContexts(eligible);
      setChallengeToken(null);
      setTotpCode("");
      if (eligible.length === 0) setError("This Admin account has no current KYC review context.");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function completeLogin() {
    if (!proof || !selectedContext) return;
    setBusy(true);
    setError(null);
    try {
      const completed = await callJson<LoginCompleteSession>("auth/login/complete", {
        audience: "admin",
        proof_token: proof.proof_token,
        context: selectedContext.reference,
        legal_acceptances: [],
      });
      const result: ApiSession = {
        access_token: completed.access_token,
        session_id: completed.session_id,
        expires_at: completed.expires_at,
      };
      credentialsRef.current = result;
      setSession(result);
      setProof(null);
      setContexts([]);
      await loadQueue(result, selectedContext);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    const active = credentialsRef.current;
    setBusy(true);
    setError(null);
    clearDocument();
    setDetails(null);
    setCases([]);
    setSelectedSubject(null);
    credentialsRef.current = null;
    setSession(null);
    setProof(null);
    setContexts([]);
    setSelectedContext(null);
    setEmail("");
    setPassword("");
    setTotpCode("");
    if (active) {
      try {
        await callJson<void>(`auth/sessions/${active.session_id}/revoke`, { audience: "admin" }, active.access_token);
      } catch {
        setError("Your Studio view was cleared, but the API session could not be revoked. Sign out from your other sessions too.");
      }
    }
    setBusy(false);
  }

  async function viewDocument(assetId: string) {
    if (!session) return;
    setBusy(true);
    setError(null);
    clearDocument();
    try {
      const response = await fetch(`/api/uvse/kyc/kyc/admin/documents/${assetId}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
      });
      if (!response.ok) {
        await responseJson<never>(response);
        return;
      }
      const mediaType = response.headers.get("Content-Type")?.split(";", 1)[0]?.trim();
      if (!mediaType || !["application/pdf", "image/jpeg", "image/png"].includes(mediaType))
        throw new Error("This private document cannot be previewed.");
      const blob = await response.blob();
      if (blob.size === 0 || blob.size > 10 * 1024 * 1024)
        throw new Error("This private document exceeds the preview size limit.");
      const url = URL.createObjectURL(blob);
      documentUrlRef.current = url;
      setDocumentUrl(url);
      setDocumentMediaType(mediaType);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function submitDecision(decision: KycDecision) {
    if (!session || !details || !selectedSubject) return;
    setBusy(true);
    setError(null);
    try {
      await callJson(`admin/kyc/${selectedSubject}/review`, {
        decision,
        expected_revision: details.revision,
        reason_code:
          decision === "verified"
            ? "identity_documents_match"
            : decision === "needs_changes"
              ? "identity_documents_need_changes"
              : "identity_documents_rejected",
      }, session.access_token);
      await Promise.all([loadQueue(), loadDetails(selectedSubject)]);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function submitKraDecision(decision: "verified" | "needs_changes") {
    if (!session || !details || !selectedSubject || !kraAttested) return;
    setBusy(true);
    setError(null);
    try {
      await callJson(`admin/kyc/${selectedSubject}/kra-pin-review`, {
        decision,
        expected_revision: details.revision,
        reason_code: decision === "verified" ? "kra_pin_checker_active" : "kra_pin_checker_mismatch",
        manual_check_completed: true,
      }, session.access_token);
      await loadDetails(selectedSubject);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => () => {
    credentialsRef.current = null;
    if (documentUrlRef.current) URL.revokeObjectURL(documentUrlRef.current);
  }, []);

  const reviewerContexts = contexts;

  return (
    <main style={{ minHeight: "100%", padding: 24, color: "#18352d", background: "#f5f8f6" }}>
      <div style={{ maxWidth: 1040, margin: "0 auto", display: "grid", gap: 18 }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <p style={{ margin: 0, color: "#397d67", fontSize: 12, fontWeight: 700, letterSpacing: 1.2 }}>UNDUGU VERO · PRIVATE REVIEW</p>
            <h1 style={{ margin: "6px 0 0", fontSize: 26 }}>KYC document review</h1>
          </div>
          {session ? <button disabled={busy} onClick={() => void signOut()} style={secondaryButton}>Sign out and revoke session</button> : null}
        </header>

        {error ? <div role="alert" style={{ padding: 12, borderRadius: 8, color: "#802222", background: "#ffeded" }}>{error}</div> : null}

        {!session && !challengeToken && !proof ? (
          <section style={{ maxWidth: 420, padding: 20, display: "grid", gap: 14, border: "1px solid #d9e3de", borderRadius: 16, background: "#fff" }}>
            <h2 style={{ margin: 0, fontSize: 20 }}>Sign in with your Admin account</h2>
            <p style={{ margin: 0, color: "#61776c" }}>FastAPI Admin login and authenticator verification are required. Sanity roles alone do not grant access.</p>
            <label style={{ display: "grid", gap: 6 }}>Email address<input autoComplete="username" onChange={(event) => setEmail(event.currentTarget.value)} style={inputStyle} type="email" value={email} /></label>
            <label style={{ display: "grid", gap: 6 }}>Password<input autoComplete="current-password" onChange={(event) => setPassword(event.currentTarget.value)} style={inputStyle} type="password" value={password} /></label>
            <button disabled={busy || !email.trim() || !password} onClick={() => void startLogin()} style={primaryButton}>{busy ? "Checking credentials…" : "Continue securely"}</button>
          </section>
        ) : null}

        {challengeToken ? (
          <section style={{ maxWidth: 420, padding: 20, display: "grid", gap: 14, border: "1px solid #d9e3de", borderRadius: 16, background: "#fff" }}>
            <h2 style={{ margin: 0, fontSize: 20 }}>Verify with your authenticator</h2>
            <label style={{ display: "grid", gap: 6 }}>6-digit code<input autoComplete="one-time-code" inputMode="numeric" maxLength={6} onChange={(event) => setTotpCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))} style={inputStyle} value={totpCode} /></label>
            <button disabled={busy || totpCode.length !== 6} onClick={() => void proveTotp()} style={primaryButton}>{busy ? "Verifying…" : "Verify code"}</button>
          </section>
        ) : null}

        {proof ? (
          <section style={{ maxWidth: 620, padding: 20, display: "grid", gap: 14, border: "1px solid #d9e3de", borderRadius: 16, background: "#fff" }}>
            <h2 style={{ margin: 0, fontSize: 20 }}>Choose an authorized review scope</h2>
            {proof.preview.missing_gates.length > 0 ? <p style={{ margin: 0, color: "#785a16" }}>The API reports additional account requirements. Complete them in the main Undugu Vero app before continuing.</p> : null}
            {reviewerContexts.map((context) => (
              <label key={`${context.reference.kind}:${context.reference.id}`} style={{ display: "flex", alignItems: "center", gap: 10, padding: 12, border: "1px solid #d9e3de", borderRadius: 10 }}>
                <input checked={selectedContext?.reference.id === context.reference.id && selectedContext.reference.kind === context.reference.kind} name="kyc-context" onChange={() => setSelectedContext(context)} type="radio" />
                <span><strong>{context.organization_name ?? context.role}</strong><br /><small>{context.role} · {context.organization_kind ?? "organization"}</small></span>
              </label>
            ))}
            {reviewerContexts.length === 0 ? <p>No active API context has the `kyc.review` capability.</p> : null}
            <button disabled={busy || !selectedContext || proof.preview.missing_gates.length > 0} onClick={() => void completeLogin()} style={primaryButton}>{busy ? "Opening review scope…" : "Open KYC review"}</button>
          </section>
        ) : null}

        {session ? (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(240px, 0.8fr) minmax(360px, 1.6fr)", gap: 16, alignItems: "start" }}>
            <section style={{ padding: 16, display: "grid", gap: 10, border: "1px solid #d9e3de", borderRadius: 16, background: "#fff" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Pending reviews</h2>
                <button disabled={busy} onClick={() => void loadQueue()} style={secondaryButton}>Refresh</button>
              </div>
              <p style={{ margin: 0, color: "#61776c", fontSize: 13 }}>{selectedContext?.organization_name ?? "Selected organization scope"}</p>
              {cases.length === 0 ? <p style={{ color: "#61776c" }}>No submitted documents in this scope.</p> : cases.map((item) => (
                <button key={item.subject_id} disabled={busy} onClick={() => void loadDetails(item.subject_id)} style={{ ...secondaryButton, display: "grid", textAlign: "left" }}>
                  <strong>{item.document_count} private document{item.document_count === 1 ? "" : "s"}</strong>
                  <small>{item.status.replaceAll("_", " ")} · updated {new Date(item.updated_at).toLocaleDateString()}</small>
                </button>
              ))}
            </section>

            <section style={{ minHeight: 280, padding: 16, display: "grid", gap: 12, border: "1px solid #d9e3de", borderRadius: 16, background: "#fff" }}>
              {!details ? <p style={{ color: "#61776c" }}>Select a pending case to load private review details.</p> : (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                    <div><h2 style={{ margin: 0, fontSize: 18 }}>Private identity package</h2><small>Scoped case · revision {details.revision} · {details.status.replaceAll("_", " ")}</small></div>
                    <button disabled={busy || !selectedSubject} onClick={() => selectedSubject && void loadDetails(selectedSubject)} style={secondaryButton}>Reload</button>
                  </div>
                  <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "minmax(130px, 0.5fr) 1fr", gap: "8px 12px" }}>
                    <dt>Identity document type</dt><dd style={{ margin: 0 }}>{details.document_set_type ?? "Not selected"}</dd>
                    {details.national_id_number ? <><dt>National ID number</dt><dd style={{ margin: 0 }}>{details.national_id_number}</dd></> : null}
                    {details.passport_number ? <><dt>Passport number</dt><dd style={{ margin: 0 }}>{details.passport_number}</dd></> : null}
                    {details.kra_pin ? <><dt>KRA PIN</dt><dd style={{ margin: 0 }}>{details.kra_pin} · {details.kra_pin_status.replaceAll("_", " ")}</dd></> : null}
                    <dt>KRA certificate</dt><dd style={{ margin: 0 }}>{details.has_kra_pin_certificate ? "Provided" : "Not provided"}</dd>
                  </dl>

                  <div style={{ display: "grid", gap: 6 }}>
                    <strong>Private documents</strong>
                    {details.documents.map((document) => (
                      <button key={document.id} disabled={busy} onClick={() => void viewDocument(document.id)} style={{ ...secondaryButton, textAlign: "left" }}>
                        View {documentLabel(document.document_type)} · {document.media_type === "application/pdf" ? `PDF${document.page_count ? ` · ${document.page_count} pages` : ""}` : document.media_type}
                      </button>
                    ))}
                    {documentUrl && documentMediaType === "application/pdf" ? <iframe title="Private KYC document preview" src={documentUrl} sandbox="allow-same-origin" style={{ width: "100%", height: 480, border: "1px solid #d9e3de", borderRadius: 8 }} /> : null}
                    {documentUrl && documentMediaType?.startsWith("image/") ? <img alt="Private KYC document preview" src={documentUrl} style={{ maxWidth: "100%", maxHeight: 480, objectFit: "contain", border: "1px solid #d9e3de", borderRadius: 8 }} /> : null}
                    {documentUrl ? <button onClick={clearDocument} style={secondaryButton}>Close private preview</button> : null}
                  </div>

                  {hasKraEvidence && details.kra_pin_status === "pending_verification" ? (
                    <div style={{ padding: 12, display: "grid", gap: 8, borderRadius: 10, background: "#fff8e6" }}>
                      <strong>Manual KRA PIN check</strong>
                      <p style={{ margin: 0 }}>Open the official KRA PIN Checker and compare its result with the submitted PIN and certificate.</p>
                      <a href={KRA_PIN_CHECKER_URL} target="_blank" rel="noreferrer">Open official KRA PIN Checker</a>
                      <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><input checked={kraAttested} onChange={(event) => setKraAttested(event.currentTarget.checked)} type="checkbox" />I checked this PIN manually in the official checker.</label>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button disabled={busy || !kraAttested} onClick={() => void submitKraDecision("verified")} style={primaryButton}>Record PIN verified</button>
                        <button disabled={busy || !kraAttested} onClick={() => void submitKraDecision("needs_changes")} style={secondaryButton}>Record mismatch</button>
                      </div>
                    </div>
                  ) : null}

                  {hasDocument ? (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button disabled={busy || !canVerifyIdentity} onClick={() => void submitDecision("verified")} style={primaryButton}>Verify identity documents</button>
                      <button disabled={busy} onClick={() => void submitDecision("needs_changes")} style={secondaryButton}>Request changes</button>
                      <button disabled={busy} onClick={() => void submitDecision("rejected")} style={secondaryButton}>Reject package</button>
                    </div>
                  ) : null}
                  {details.kra_pin && details.kra_pin_status !== "verified" ? <small>Identity verification stays disabled until the supplied KRA PIN has a manual review outcome.</small> : null}
                  <small>Access is audited by FastAPI. This tool does not create Sanity documents or public asset URLs.</small>
                </>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </main>
  );
}
