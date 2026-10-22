import { createHash } from "node:crypto";
import { createClient } from "@sanity/client";

const documentId = process.argv[2];
const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET;
const token = process.env.SANITY_STUDIO_API_TOKEN;
const apiVersion = process.env.SANITY_STUDIO_API_VERSION ?? "2025-05-20";

if (!documentId?.startsWith("drafts.") || !projectId || !dataset || !token) {
  throw new Error(
    "Provide a draft document ID and configure the server-side Sanity project, dataset, and write token.",
  );
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}

const client = createClient({
  projectId,
  dataset,
  apiVersion,
  token,
  useCdn: false,
});
const document = await client.getDocument(documentId);
if (
  !document ||
  document._type !== "legalDocument" ||
  document.approvedForUse === true ||
  !Array.isArray(document.body)
) {
  throw new Error("Only an unapproved legal-document draft can be rehashed.");
}

const contentHash = `sha256:${createHash("sha256")
  .update(JSON.stringify(canonicalize(document.body)))
  .digest("hex")}`;
await client.patch(documentId).set({ contentHash }).commit();
console.info(`Updated the canonical hash for draft ${documentId}.`);
