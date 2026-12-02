"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { errorMessage, flow, json, labels, statuses } from "./kyc";
import type { KycState } from "./kyc";
import { Workspace } from "./workspace";

type Case = { subject_id: string; status: KycState["status"]; updated_at: string; document_count: number };
type Details = KycState & { national_id_number: string | null; passport_number: string | null; kra_pin: string | null };
type ReviewScope = { id: string; name: string };
type ReviewScopePage = { organizations: ReviewScope[]; next_cursor: string | null };

const KRA_PIN_CHECKER = "https://itax.kra.go.ke/KRA-Portal/pinChecker.htm?actionCode=loadPage";

export function AdminReview() {
  return <Workspace>{session => session.can_review ? <ScopedReview workspaceName={session.organization_name} /> :
    <p role="status">This workspace has no KYC review permission.</p>}</Workspace>;
}

function ScopedReview({ workspaceName }: { workspaceName: string | null }) {
  const [page, setPage] = useState<ReviewScopePage>();
  const [organization, setOrganization] = useState("");
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void flow<ReviewScopePage>("queue/scopes", { signal: controller.signal }).then(
      result => { if (!controller.signal.aborted) setPage(result); },
      error => { if (!controller.signal.aborted) setProblem(errorMessage(error)); },
    );
    return () => controller.abort();
  }, []);

  async function loadScopes() {
    setLoading(true);
    setProblem("");
    try {
      const cursor = page?.next_cursor;
      const result = await flow<ReviewScopePage>(cursor ? `queue/scopes?cursor=${cursor}` : "queue/scopes");
      setPage({ organizations: [...(page?.organizations ?? []), ...result.organizations], next_cursor: result.next_cursor });
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  return <>
    {page && (page.organizations.length > 0 || page.next_cursor) &&
      <div className="flow-form">
        <label>Review organization
          <select value={organization} onChange={event => setOrganization(event.target.value)}>
            <option value="">{workspaceName ?? "Current workspace"}</option>
            {page.organizations.map(scope => <option key={scope.id} value={scope.id}>{scope.name}</option>)}
          </select>
        </label>
      </div>}
    {problem && <p role="alert">Could not load review organizations. {problem}</p>}
    {(page?.next_cursor || problem) && <button type="button" className="flow-secondary" disabled={loading} onClick={() => void loadScopes()}>
      {problem ? "Retry loading organizations" : "Load more organizations"}
    </button>}
    <Queue key={organization} organization={organization} />
  </>;
}

function Queue({ organization }: { organization: string }) {
  const [cases, setCases] = useState<Case[]>();
  const [selected, setSelected] = useState<string>();
  const [details, setDetails] = useState<Details>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const queuePath = organization ? `queue?organization_id=${organization}` : "queue";
  async function refresh() { setCases((await flow<{ cases: Case[] }>(queuePath)).cases); }
  useEffect(() => {
    const controller = new AbortController();
    void flow<{ cases: Case[] }>(queuePath, { signal: controller.signal }).then(
      result => setCases(result.cases),
      error => { if (!controller.signal.aborted) setError(errorMessage(error)); },
    );
    return () => controller.abort();
  }, [queuePath]);

  async function change(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); } catch (error) { setError(errorMessage(error)); } finally { setBusy(false); }
  }

  async function open(subject: string) {
    setDetails(undefined);
    setSelected(subject);
    setDetails(await flow<Details>(`queue/${subject}`));
  }

  async function decision(event: FormEvent<HTMLFormElement>, taxReview: boolean) {
    event.preventDefault();
    if (!selected || !details) return;
    const values = new FormData(event.currentTarget);
    await change(async () => {
      const state = await flow<KycState>(`queue/${selected}/${taxReview ? "kra-pin-review" : "review"}`, json("POST", {
        expected_revision: details.revision,
        decision: values.get("decision"),
        reason_code: values.get("reason"),
        ...(taxReview && { manual_check_completed: values.get("manual_check") === "on" }),
      }));
      setNotice(taxReview ? "Manual KRA check recorded." : "Identity review recorded.");
      setDetails(undefined);
      if (taxReview && state.status === "pending_verification") await open(selected);
      else setSelected(undefined);
      await refresh();
    });
  }

  return <section className="flow-section" aria-labelledby="review-queue">
    <div className="flow-toolbar">
      <h2 id="review-queue">Pending identity checks</h2>
      <button type="button" className="flow-secondary" disabled={busy} onClick={() => void change(async () => {
        await refresh();
        if (selected) await open(selected);
      })}>Refresh queue</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!cases && !error && <p role="status">Loading cases…</p>}
    {cases?.length === 0 && <p>No pending cases in this organization.</p>}
    <ul className="flow-list">
      {cases?.map(item => <li key={item.subject_id} className="flow-toolbar">
        <span>Case {item.subject_id.slice(0, 8)} · {item.document_count} {item.document_count === 1 ? "document" : "documents"}<br />
          <time dateTime={item.updated_at}>{new Date(item.updated_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</time></span>
        <button className="flow-secondary" type="button" disabled={busy} aria-pressed={selected === item.subject_id} onClick={() => void change(() => open(item.subject_id))}>Open case {item.subject_id.slice(0, 8)}</button>
      </li>)}
    </ul>
    {details && <section className="flow-section" aria-label="Identity review details">
      <div className="flow-toolbar"><h3>Case {selected?.slice(0, 8)}</h3>
        <button type="button" className="flow-secondary" disabled={busy} onClick={() => { setDetails(undefined); setSelected(undefined); }}>Close case</button></div>
      <p>Status <strong>{statuses[details.status]}</strong></p>
      <dl>
        {details.national_id_number && <><dt>National ID number</dt><dd>{details.national_id_number}</dd></>}
        {details.passport_number && <><dt>Passport number</dt><dd>{details.passport_number}</dd></>}
        {details.kra_pin && <><dt>KRA PIN</dt><dd>{details.kra_pin}</dd></>}
      </dl>
      <ul className="flow-list">
        {details.documents.map(document => <li key={document.id}>
          <a href={`/api/flow/documents/${document.id}`} target="_blank" rel="noreferrer">View {labels[document.document_type]}</a>
          {document.page_count ? ` · ${document.page_count} ${document.page_count === 1 ? "page" : "pages"}` : ""}
        </li>)}
      </ul>
      {details.kra_pin_status === "pending_verification" && details.has_kra_pin_certificate &&
        <form className="flow-form" onSubmit={event => void decision(event, true)}>
          <h4>Manual KRA PIN check</h4>
          <p>Check the PIN and certificate manually using the <a href={KRA_PIN_CHECKER} target="_blank" rel="noreferrer">official KRA PIN Checker</a>.</p>
          <label className="flow-check"><input name="manual_check" type="checkbox" required />I completed the manual check</label>
          <label>KRA check result<select name="decision" defaultValue="" required>
            <option value="" disabled>Choose a result</option>
            <option value="verified">Verified</option><option value="needs_changes">Needs changes</option>
          </select></label>
          <label htmlFor="kra-reason">KRA check reason</label>
          <select id="kra-reason" name="reason" defaultValue="" required>
            <option value="" disabled>Choose a reason</option>
            <option value="kra_pin_matches">PIN and certificate match</option>
            <option value="kra_pin_mismatch">PIN or certificate does not match</option>
          </select>
          <button type="submit" disabled={busy}>Record KRA check</button>
        </form>}
      {details.status === "pending_verification" && <form className="flow-form" onSubmit={event => void decision(event, false)}>
        <h4>Identity decision</h4>
        <label htmlFor="identity-decision">Identity result</label>
        <select id="identity-decision" name="decision" defaultValue="" required>
          <option value="" disabled>Choose a decision</option>
          <option value="verified" disabled={!['not_provided', 'verified'].includes(details.kra_pin_status)}>Verified</option>
          <option value="needs_changes">Needs changes</option><option value="rejected">Rejected</option>
        </select>
        <label htmlFor="identity-reason">Identity decision reason</label>
        <select id="identity-reason" name="reason" defaultValue="" required>
          <option value="" disabled>Choose a reason</option>
          <option value="identity_matches">Identifier and evidence match</option>
          <option value="evidence_incomplete">Evidence is incomplete</option>
          <option value="evidence_unreadable">Evidence cannot be read</option>
          <option value="identity_mismatch">Identifier and evidence do not match</option>
        </select>
        <button type="submit" disabled={busy}>Record identity decision</button>
      </form>}
    </section>}
  </section>;
}
