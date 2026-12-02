export type DocumentKind = "national_id_front" | "national_id_back" | "national_id_combined" | "passport" | "kra_pin_certificate";
export type KycStatus = "not_submitted" | "skipped" | "submitted" | "pending_verification" | "verified" | "needs_changes" | "rejected";
export type KycDocument = { id: string; document_type: DocumentKind; page_count: number | null };
export type KycState = {
  status: KycStatus;
  revision: number;
  documents: KycDocument[];
  can_submit: boolean;
  kra_pin_status: string;
  has_kra_pin_certificate: boolean;
};

export const labels: Record<DocumentKind, string> = {
  national_id_front: "National ID front",
  national_id_back: "National ID back",
  national_id_combined: "National ID PDF with both sides",
  passport: "Passport information page",
  kra_pin_certificate: "KRA PIN certificate",
};

export const statuses: Record<KycStatus, string> = {
  not_submitted: "Draft",
  skipped: "Not submitted",
  submitted: "Submitted",
  pending_verification: "Awaiting review",
  verified: "Verified",
  needs_changes: "Changes requested",
  rejected: "Rejected",
};

export class FlowError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function flow<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/flow/${path}`, { ...init, cache: "no-store" });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new FlowError(response.status, body?.error?.message ?? "This request could not be completed.");
  }
  return body as T;
}

export function json(method: "POST" | "PUT", body: object): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "This request could not be completed.";
}
