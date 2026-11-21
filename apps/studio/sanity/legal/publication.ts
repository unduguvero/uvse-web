import { createHash } from "node:crypto";

const MAX_CONTENT_BYTES = 1_048_576;
const MAX_PORTABLE_TEXT_BYTES = 2_097_152;
export const LEGAL_RENDERER_VERSION = "uvse-legal-markdown-v1" as const;

type PortableTextSpan = {
  _type: "span";
  text: string;
  marks?: string[];
};

type PortableTextLink = {
  _key: string;
  _type: "link";
  href?: string;
};

type PortableTextBlock = {
  _type: "block";
  style?: string;
  listItem?: string;
  level?: number;
  markDefs?: PortableTextLink[];
  children?: PortableTextSpan[];
};

type SanityLegalDocument = {
  _id: string;
  _rev: string;
  _type: "legalDocument";
  kind: "privacy" | "terms";
  version: string;
  title: string;
  effectiveAt: string;
  approvedForUse: boolean;
  approvedAt: string;
  reviewerId: string;
  approvalReason: string;
  body: PortableTextBlock[];
  contentHash: string;
};

type SourceConfiguration = {
  projectId: string;
  dataset: string;
  expectedProjectId: string;
  expectedDataset: string;
  authorizedReviewerIds: readonly string[];
  now: Date;
};

export type LegalPublicationBundle = {
  schema: "uvse.sanity-legal-publication.v1";
  source: {
    system: "sanity";
    project_id: string;
    dataset: string;
    document_id: string;
    revision: string;
    kind: "privacy" | "terms";
    version: string;
    title: string;
    effective_at: string;
    approved_for_use: true;
    approved_at: string;
    reviewer_id: string;
    approval_reason: string;
    portable_text: PortableTextBlock[];
    portable_text_sha256: string;
    renderer_version: typeof LEGAL_RENDERER_VERSION;
  };
  content: string;
  content_sha256: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
    throw new Error(`Legal document ${field} is missing or invalid.`);
  }
  return value;
}

function parseDate(value: unknown, field: string): Date {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ) {
    throw new Error(`Legal document ${field} must be a timezone-aware date.`);
  }
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new Error(`Legal document ${field} is invalid.`);
  return parsed;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
        .map((key) => [key, canonicalize(value[key])]),
    );
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  throw new Error("Portable Text contains a non-JSON value.");
}

export function canonicalPortableTextHash(body: unknown): string {
  if (!Array.isArray(body)) throw new Error("Portable Text body is invalid.");
  const serialized = JSON.stringify(canonicalize(body));
  if (Buffer.byteLength(serialized, "utf8") > MAX_PORTABLE_TEXT_BYTES) {
    throw new Error("Portable Text body exceeds the legal document size limit.");
  }
  return `sha256:${createHash("sha256").update(serialized, "utf8").digest("hex")}`;
}

function safeLink(href: string | undefined): string | undefined {
  if (!href) return undefined;
  try {
    const parsed = new URL(href);
    if (!["https:", "http:", "mailto:"].includes(parsed.protocol)) return undefined;
    return href.replaceAll("\\", "%5C").replaceAll("(", "%28").replaceAll(")", "%29");
  } catch {
    return undefined;
  }
}

function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_{}\[\]<>]/g, "\\$&");
}

function renderSpan(span: PortableTextSpan, definitions: Map<string, PortableTextLink>): string {
  let result = escapeMarkdown(span.text);
  for (const mark of span.marks ?? []) {
    if (mark === "strong") result = `**${result}**`;
    else if (mark === "em") result = `*${result}*`;
    else if (mark === "code") result = `\`${result}\``;
    else {
      const definition = definitions.get(mark);
      const href = definition?._type === "link" ? safeLink(definition.href) : undefined;
      if (href) result = `[${result}](${href})`;
    }
  }
  return result;
}

export function renderPortableText(body: unknown): string {
  if (!Array.isArray(body) || body.length === 0) {
    throw new Error("Legal document must contain Portable Text blocks.");
  }

  const blocks: string[] = [];
  let numberedListIndex = 0;
  for (const item of body) {
    if (!isRecord(item) || item._type !== "block" || !Array.isArray(item.children)) {
      throw new Error("Legal document contains an unsupported Portable Text block.");
    }
    const definitions = new Map<string, PortableTextLink>();
    if (Array.isArray(item.markDefs)) {
      for (const definition of item.markDefs) {
        if (
          isRecord(definition) &&
          typeof definition._key === "string" &&
          definition._type === "link"
        ) {
          definitions.set(definition._key, {
            _key: definition._key,
            _type: "link",
            ...(typeof definition.href === "string" ? { href: definition.href } : {}),
          });
        }
      }
    }

    const spans = item.children.map((child) => {
      if (
        !isRecord(child) ||
        child._type !== "span" ||
        typeof child.text !== "string" ||
        (child.marks !== undefined &&
          (!Array.isArray(child.marks) || !child.marks.every((mark) => typeof mark === "string")))
      ) {
        throw new Error("Legal document contains an unsupported inline Portable Text value.");
      }
      return renderSpan(
        {
          _type: "span",
          text: child.text,
          ...(Array.isArray(child.marks) ? { marks: child.marks as string[] } : {}),
        },
        definitions,
      );
    });
    let text = spans.join("");
    const listItem = typeof item.listItem === "string" ? item.listItem : undefined;
    if (listItem === "number") {
      numberedListIndex += 1;
      text = `${"  ".repeat(Math.max(0, Number(item.level ?? 1) - 1))}${numberedListIndex}. ${text}`;
    } else if (listItem === "bullet") {
      numberedListIndex = 0;
      text = `${"  ".repeat(Math.max(0, Number(item.level ?? 1) - 1))}- ${text}`;
    } else {
      numberedListIndex = 0;
      if (typeof item.style === "string" && /^h[1-6]$/.test(item.style)) {
        text = `${"#".repeat(Number(item.style.slice(1)))} ${text}`;
      } else if (item.style === "blockquote") {
        text = `> ${text}`;
      }
    }
    if (text.trim()) blocks.push(text);
  }
  const content = blocks.join("\n\n");
  if (!content.trim() || Buffer.byteLength(content, "utf8") > MAX_CONTENT_BYTES) {
    throw new Error("Rendered legal text is empty or exceeds the publication size limit.");
  }
  return content;
}

function parseDocument(document: unknown): SanityLegalDocument {
  if (!isRecord(document)) throw new Error("Sanity legal document was not found.");
  const id = requiredString(document._id, "published document ID", 128);
  if (id.startsWith("drafts.") || id.startsWith("versions.")) {
    throw new Error("Draft or release-version legal documents cannot be exported.");
  }
  if (document._type !== "legalDocument") throw new Error("Sanity source is not a legal document.");
  if (document.kind !== "privacy" && document.kind !== "terms") {
    throw new Error("Legal document kind is not supported.");
  }
  const version = requiredString(document.version, "version", 64);
  const title = requiredString(document.title, "title", 200);
  if (version.trim() !== version || title.trim() !== title) {
    throw new Error("Legal document version and title must not have surrounding whitespace.");
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(version)) {
    throw new Error("Legal document version is invalid.");
  }
  if (document.approvedForUse !== true) throw new Error("Legal document is not approved for use.");
  const reviewerId = requiredString(document.reviewerId, "reviewer ID", 200);
  const approvalReason = requiredString(document.approvalReason, "approval reason", 500);
  if (!reviewerId.trim() || !approvalReason.trim()) {
    throw new Error("Legal document approval metadata is required.");
  }
  if (!Array.isArray(document.body) || document.body.length === 0) {
    throw new Error("Legal document body is missing.");
  }
  const body = document.body as PortableTextBlock[];
  const contentHash = requiredString(document.contentHash, "canonical hash", 71);
  if (!/^sha256:[0-9a-f]{64}$/.test(contentHash)) {
    throw new Error("Legal document canonical hash is invalid.");
  }
  if (canonicalPortableTextHash(body) !== contentHash) {
    throw new Error("Legal document canonical Portable Text hash does not match its body.");
  }
  return {
    _id: id,
    _rev: requiredString(document._rev, "published revision", 128),
    _type: "legalDocument",
    kind: document.kind,
    version,
    title,
    effectiveAt: requiredString(document.effectiveAt, "effective date", 64),
    approvedForUse: true,
    approvedAt: requiredString(document.approvedAt, "approval date", 64),
    reviewerId: reviewerId.trim(),
    approvalReason: approvalReason.trim(),
    body,
    contentHash,
  };
}

export function buildLegalPublicationBundle(
  rawDocument: unknown,
  config: SourceConfiguration,
): LegalPublicationBundle {
  if (
    !config.projectId ||
    !config.dataset ||
    config.projectId !== config.expectedProjectId ||
    config.dataset !== config.expectedDataset
  ) {
    throw new Error("Sanity source project or dataset does not match the expected legal source.");
  }
  if (!Number.isFinite(config.now.getTime())) throw new Error("Legal export clock is invalid.");
  const document = parseDocument(rawDocument);
  if (!config.authorizedReviewerIds.includes(document.reviewerId)) {
    throw new Error("Legal document reviewer is not in the configured approval allowlist.");
  }
  const effectiveAt = parseDate(document.effectiveAt, "effective date");
  const approvedAt = parseDate(document.approvedAt, "approval date");
  if (approvedAt > config.now || approvedAt > effectiveAt) {
    throw new Error("Legal document approval metadata is invalid or not yet effective.");
  }
  if (effectiveAt > config.now) throw new Error("Legal document is not yet effective.");

  const content = renderPortableText(document.body);
  const bundle: LegalPublicationBundle = {
    schema: "uvse.sanity-legal-publication.v1",
    source: {
      system: "sanity",
      project_id: config.projectId,
      dataset: config.dataset,
      document_id: document._id,
      revision: document._rev,
      kind: document.kind,
      version: document.version,
      title: document.title,
      effective_at: new Date(document.effectiveAt).toISOString(),
      approved_for_use: true,
      approved_at: new Date(document.approvedAt).toISOString(),
      reviewer_id: document.reviewerId,
      approval_reason: document.approvalReason,
      portable_text: document.body,
      portable_text_sha256: canonicalPortableTextHash(document.body),
      renderer_version: LEGAL_RENDERER_VERSION,
    },
    content,
    content_sha256: createHash("sha256").update(content, "utf8").digest("hex"),
  };
  return bundle;
}
