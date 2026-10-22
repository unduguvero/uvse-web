import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { markdownToPortableText } from "@portabletext/markdown";
import { createClient } from "@sanity/client";

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET;
const token = process.env.SANITY_STUDIO_API_TOKEN;
const apiVersion = process.env.SANITY_STUDIO_API_VERSION ?? "2025-05-20";

if (!projectId || !dataset || !token) {
  throw new Error(
    "Sanity project, dataset, and server-side write token are required to seed legal drafts.",
  );
}

const workspaceRoot = resolve(import.meta.dirname, "../..");
const client = createClient({
  projectId,
  dataset,
  apiVersion,
  token,
  useCdn: false,
});

const templates = [
  {
    kind: "privacy",
    title: "UnduguVero Privacy Policy",
    filename: "UnduguVero_Privacy_Policy_v1.0.0.md",
  },
  {
    kind: "terms",
    title: "UnduguVero Terms of Service",
    filename: "UnduguVero_Terms_of_Service_v1.0.0.md",
  },
] as const;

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

for (const template of templates) {
  const markdown = await readFile(
    resolve(
      workspaceRoot,
      "assets",
      "legal",
      "templates",
      template.filename,
    ),
    "utf8",
  );
  const body = markdownToPortableText(markdown);
  const contentHash = `sha256:${createHash("sha256")
    .update(JSON.stringify(canonicalize(body)))
    .digest("hex")}`;
  await client.createOrReplace({
    _id: `drafts.legalDocument-${template.kind}-v1.0.0`,
    _type: "legalDocument",
    kind: template.kind,
    version: "1.0.0",
    title: template.title,
    effectiveAt: "2099-01-01T00:00:00.000Z",
    body,
    contentHash,
    approvedForUse: false,
  });
}

console.info("Legal templates imported as unpublished, unapproved drafts.");
