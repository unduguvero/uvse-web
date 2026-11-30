"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { errorMessage, flow, json, labels, statuses } from "./kyc";
import type { DocumentKind, KycState } from "./kyc";
import { Workspace } from "./workspace";

type Profile = {
  email: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  phone: string;
  revision: number;
  avatar: { id: string; version: number } | null;
};

export function ClientProfile() {
  return <Workspace>{() => <><ProfileEditor /><KycSubmission /></>}</Workspace>;
}

function ProfileEditor() {
  const [profile, setProfile] = useState<Profile>();
  const [avatarVersion, setAvatarVersion] = useState<number | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function refresh() {
    const result = await flow<{ profile: Profile | null }>("profile");
    if (!result.profile) throw new Error("Your profile is unavailable.");
    setProfile(result.profile);
  }

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void flow<{ profile: Profile | null }>("profile", options).then(result => {
      if (result.profile) setProfile(result.profile);
      else setError("Your profile is unavailable.");
    }, error => { if (!controller.signal.aborted) setError(errorMessage(error)); });
    void flow<{ version: number }>("profile/avatar", options).then(
      result => setAvatarVersion(result.version),
      () => { if (!controller.signal.aborted) setAvatarVersion(null); },
    );
    return () => controller.abort();
  }, []);

  async function change(message: string, action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); setNotice(message); } catch (error) { setError(errorMessage(error)); } finally { setBusy(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    const values = new FormData(event.currentTarget);
    await change("Profile saved.", async () => {
      const updated = await flow<Profile>("profile", json("PUT", {
        first_name: values.get("first_name"), middle_name: values.get("middle_name") || null,
        last_name: values.get("last_name"), phone: values.get("phone"), expected_revision: profile.revision,
      }));
      setProfile(updated);
    });
  }

  async function uploadAvatar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || typeof avatarVersion !== "number") return;
    const form = event.currentTarget;
    const image = new FormData(form).get("image");
    if (!(image instanceof File) || !image.size) return;
    const body = new FormData();
    body.set("expected_revision", String(avatarVersion));
    body.set("image", image, image.type === "image/png" ? "avatar.png" : "avatar.jpg");
    await change("Photo updated.", async () => {
      const result = await flow<{ version: number }>("profile/avatar", { method: "PUT", body });
      setAvatarVersion(result.version);
      await refresh();
      form.reset();
    });
  }

  async function removeAvatar() {
    if (!profile?.avatar || typeof avatarVersion !== "number") return;
    await change("Photo removed.", async () => {
      const result = await flow<{ version: number }>(`profile/avatar?expected_revision=${avatarVersion}`, { method: "DELETE" });
      setAvatarVersion(result.version);
      await refresh();
    });
  }

  return <section className="flow-section" aria-labelledby="profile-details">
    <h2 id="profile-details">Personal details</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!profile && !error && <p role="status">Loading your profile…</p>}
    {profile && <>
      <form className="flow-form" key={profile.revision} onSubmit={save}>
        <label>Email<input type="email" defaultValue={profile.email} disabled /></label>
        <label>First name<input name="first_name" defaultValue={profile.first_name} autoComplete="given-name" maxLength={80} required /></label>
        <label>Middle name (optional)<input name="middle_name" defaultValue={profile.middle_name ?? ""} autoComplete="additional-name" maxLength={80} /></label>
        <label>Last name<input name="last_name" defaultValue={profile.last_name} autoComplete="family-name" maxLength={80} required /></label>
        <label>Phone<input name="phone" type="tel" defaultValue={profile.phone} autoComplete="tel" maxLength={16} required /></label>
        <button disabled={busy} type="submit">Save details</button>
      </form>
      <form className="flow-form" onSubmit={uploadAvatar}>
        {/* The browser must send its same-origin session cookie for this private image. */}
        {profile.avatar && <img src={`/api/flow/profile/avatar/${profile.avatar.id}`} alt="Your profile photo" width={72} height={72} />}
        <label>Profile photo (optional)<input name="image" type="file" accept="image/jpeg,image/png" required /></label>
        <div className="flow-actions">
          <button disabled={busy || typeof avatarVersion !== "number"} type="submit">Upload photo</button>
          {profile.avatar && <button className="flow-secondary" disabled={busy || typeof avatarVersion !== "number"} type="button" onClick={() => void removeAvatar()}>Remove photo</button>}
        </div>
        {avatarVersion === null && <p role="status">Photo changes are currently unavailable.</p>}
      </form>
    </>}
  </section>;
}

function KycSubmission() {
  const [state, setState] = useState<KycState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [changing, setChanging] = useState(false);

  async function refresh() { setState(await flow<KycState>("kyc")); }
  useEffect(() => {
    const controller = new AbortController();
    void flow<KycState>("kyc", { signal: controller.signal }).then(setState, error => {
      if (!controller.signal.aborted) setError(errorMessage(error));
    });
    return () => controller.abort();
  }, []);

  async function change(message: string, action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); setNotice(message); } catch (error) { setError(errorMessage(error)); } finally { setBusy(false); }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const file = values.get("evidence");
    const kind = values.get("kind");
    if (!(file instanceof File) || !file.size || typeof kind !== "string" || !Object.hasOwn(labels, kind)) return;
    const replace = values.get("replace") === "on";
    await change("Evidence uploaded.", async () => {
      setState(await flow<KycState>(`kyc/documents/${kind}?expected_revision=${state.revision}&replace_submission=${replace}`, {
        method: "PUT", headers: { "Content-Type": file.type }, body: file,
      }));
      form.reset();
    });
  }

  async function remove(id: string) {
    if (!state) return;
    await change("Evidence removed.", async () => {
      setState(await flow<KycState>(`kyc/documents/${id}?expected_revision=${state.revision}`, { method: "DELETE" }));
    });
  }

  const combined = state?.documents.some(document => document.document_type === "national_id_combined");
  const passport = state?.documents.some(document => document.document_type === "passport");
  const submitted = state && ["submitted", "pending_verification", "verified"].includes(state.status);
  const canEdit = !submitted || changing;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state) return;
    const values = new FormData(event.currentTarget);
    await change("Identity verification submitted for review.", async () => {
      setState(await flow<KycState>("kyc/submit", json("POST", {
        expected_revision: state.revision,
        document_set_type: passport ? "passport" : "national_id",
        ...(passport ? { passport_number: values.get("identity") } : { national_id_number: values.get("identity") }),
        confirm_combined_sides: combined && values.get("both_sides") === "on",
        ...(state.has_kra_pin_certificate ? { kra_pin: values.get("kra_pin") } : {}),
      })));
      setChanging(false);
    });
  }

  return <section className="flow-section" aria-labelledby="kyc-title">
    <h2 id="kyc-title">Identity verification (KYC)</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!state && !error && <p role="status">Loading verification status…</p>}
    {state && <>
      <div className="flow-toolbar">
        <p>Status <strong>{statuses[state.status]}</strong></p>
        <button className="flow-secondary" type="button" disabled={busy} onClick={() => void change("Verification status refreshed.", refresh)}>Refresh status</button>
      </div>
      {!canEdit && <button className="flow-secondary" type="button" onClick={() => setChanging(true)}>Update evidence</button>}
      {submitted && changing && <p>Changing the evidence returns the case to a draft. Submit it again when it is ready.</p>}
      <ul className="flow-list">
        {state.documents.map(document => <li key={document.id} className="flow-toolbar">
          <span>{labels[document.document_type]}{document.page_count ? ` · ${document.page_count} ${document.page_count === 1 ? "page" : "pages"}` : ""}</span>
          {canEdit && <button className="flow-secondary" aria-label={`Remove ${labels[document.document_type]}`} type="button" disabled={busy} onClick={() => void remove(document.id)}>Remove</button>}
        </li>)}
      </ul>
      {canEdit && <>
        <p>Use your passport information page or both sides of your National ID. A combined National ID PDF may show both sides on one page or one side on each of two pages. The KRA PIN and corresponding certificate are optional together.</p>
        <form className="flow-form" onSubmit={upload}>
          <label>Evidence type<select name="kind" defaultValue="national_id_combined">
            {(Object.keys(labels) as DocumentKind[]).map(kind => <option key={kind} value={kind}>{labels[kind]}</option>)}
          </select></label>
          <label>File<input name="evidence" type="file" accept="application/pdf,image/jpeg,image/png" required /></label>
          {state.documents.some(document => document.document_type !== "kra_pin_certificate") && <label className="flow-check"><input type="checkbox" name="replace" />Replace the current identity document set if it conflicts with this file</label>}
          <button disabled={busy} type="submit">Upload evidence</button>
        </form>
        {state.can_submit && <form className="flow-form" key={state.revision} onSubmit={submit}>
          <label>{passport ? "Passport number" : "National ID number"}<input name="identity" inputMode={passport ? "text" : "numeric"} pattern={passport ? undefined : "[0-9]+"} maxLength={32} autoComplete="off" required /></label>
          {combined && <label className="flow-check"><input type="checkbox" name="both_sides" required />Both sides of the National ID are visible in the PDF</label>}
          {state.has_kra_pin_certificate && <label>KRA PIN<input name="kra_pin" pattern="[Aa][0-9]{9}[A-Za-z]" maxLength={11} autoComplete="off" required /></label>}
          <button disabled={busy} type="submit">Submit for review</button>
        </form>}
      </>}
    </>}
  </section>;
}
