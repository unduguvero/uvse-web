import { writeFile } from "node:fs/promises";
import { createClient } from "@sanity/client";

import { buildLegalPublicationBundle } from "./publication";

function optionValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
}

async function main(): Promise<void> {
  const [documentId, ...args] = process.argv.slice(2);
  const outPath = optionValue(args, "--out");
  const projectId = process.env.SANITY_LEGAL_PROJECT_ID;
  const dataset = process.env.SANITY_LEGAL_DATASET;
  const expectedProjectId = process.env.UVSE_EXPECTED_SANITY_PROJECT_ID;
  const expectedDataset = process.env.UVSE_EXPECTED_SANITY_DATASET;
  const authorizedReviewerIds = (process.env.UVSE_SANITY_LEGAL_REVIEWER_IDS ?? "")
    .split(",")
    .map((reviewerId) => reviewerId.trim())
    .filter(Boolean);
  const readToken = process.env.SANITY_LEGAL_READ_API_TOKEN;

  if (
    !documentId ||
    !outPath ||
    !projectId ||
    !dataset ||
    !expectedProjectId ||
    !expectedDataset ||
    authorizedReviewerIds.length === 0
  ) {
    throw new Error("legal_export_configuration_required");
  }
  if (process.env.SANITY_STUDIO_API_TOKEN && !readToken) {
    throw new Error("refusing_to_use_sanity_studio_write_token");
  }
  if (documentId.startsWith("drafts.") || documentId.startsWith("versions.")) {
    throw new Error("sanity_draft_not_publishable");
  }

  const client = createClient({
    projectId,
    dataset,
    apiVersion: process.env.SANITY_LEGAL_API_VERSION ?? "2025-05-20",
    perspective: "published",
    useCdn: false,
    ...(readToken ? { token: readToken } : {}),
  });
  let document: unknown;
  try {
    document = await client.fetch<unknown>(
      '*[_type == "legalDocument" && _id == $documentId][0]',
      { documentId },
    );
  } catch {
    throw new Error("sanity_source_unavailable");
  }

  const bundle = buildLegalPublicationBundle(document, {
    projectId,
    dataset,
    expectedProjectId,
    expectedDataset,
    authorizedReviewerIds,
    now: new Date(),
  });
  await writeFile(outPath, `${JSON.stringify(bundle, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
    flag: "wx",
  });
  process.stdout.write(
    `${JSON.stringify({
      result: "exported_for_operator_review",
      document_type: bundle.source.kind,
      version: bundle.source.version,
      document_id: bundle.source.document_id,
      revision: bundle.source.revision,
      source_hash: bundle.source.portable_text_sha256,
      published_content_hash: bundle.content_sha256,
      effective_at: bundle.source.effective_at,
      output: outPath,
    })}\n`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "legal_export_failed";
  process.stderr.write(`legal_export_failed: ${message}\n`);
  process.exitCode = 1;
});
