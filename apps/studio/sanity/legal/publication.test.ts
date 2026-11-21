import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  buildLegalPublicationBundle,
  canonicalPortableTextHash,
  renderPortableText,
} from "./publication";

const now = new Date("2026-11-20T12:00:00.000Z");

function fixture() {
  const body = [
    {
      _key: "heading-1",
      _type: "block",
      style: "h2",
      markDefs: [],
      children: [{ _key: "title", _type: "span", marks: [], text: "Privacy & security" }],
    },
    {
      _key: "paragraph-1",
      _type: "block",
      style: "normal",
      markDefs: [{ _key: "support", _type: "link", href: "https://example.test/privacy" }],
      children: [
        { _key: "plain", _type: "span", marks: [], text: "We protect " },
        { _key: "strong", _type: "span", marks: ["strong"], text: "member records" },
        { _key: "link", _type: "span", marks: ["support"], text: "contact support" },
      ],
    },
    {
      _key: "item-1",
      _type: "block",
      style: "normal",
      listItem: "bullet",
      markDefs: [],
      children: [{ _key: "one", _type: "span", marks: [], text: "Review your settings." }],
    },
  ];
  const content = renderPortableText(body);
  return {
    body,
    content,
    document: {
      _id: "legalDocument-privacy-test-v1",
      _rev: "revision-1",
      _type: "legalDocument",
      kind: "privacy",
      version: "test-v1",
      title: "DEVELOPMENT TEST FIXTURE Privacy Notice",
      effectiveAt: "2026-11-20T10:00:00.000Z",
      approvedForUse: true,
      approvedAt: "2026-11-20T09:00:00.000Z",
      reviewerId: "synthetic-legal-reviewer",
      approvalReason: "Synthetic test fixture only",
      body,
      contentHash: canonicalPortableTextHash(body),
    },
    config: {
      projectId: "synthetic-project",
      dataset: "synthetic-dataset",
      expectedProjectId: "synthetic-project",
      expectedDataset: "synthetic-dataset",
      authorizedReviewerIds: ["synthetic-legal-reviewer"],
      now,
    },
  };
}

test("Portable Text renders headings, emphasis, links and list order deterministically", () => {
  const { body, content } = fixture();

  assert.equal(
    content,
    "## Privacy & security\n\nWe protect **member records**[contact support](https://example.test/privacy)\n\n- Review your settings.",
  );
  assert.equal(renderPortableText(body), content);
});

test("Sanity and API content hashes are emitted as separate values", () => {
  const { body, content, document, config } = fixture();
  const bundle = buildLegalPublicationBundle(document, config);

  assert.equal(bundle.source.portable_text_sha256, canonicalPortableTextHash(body));
  assert.equal(bundle.content_sha256, createHash("sha256").update(content, "utf8").digest("hex"));
  assert.notEqual(bundle.source.portable_text_sha256.slice("sha256:".length), bundle.content_sha256);
  assert.equal(bundle.source.document_id, "legalDocument-privacy-test-v1");
  assert.equal(bundle.source.dataset, "synthetic-dataset");
});

test("only approved, published, effective, source-matched legal documents export", () => {
  const { document, config } = fixture();
  const attempts: Array<[
    string,
    Partial<typeof document>,
    Partial<typeof config>,
    RegExp,
  ]> = [
    ["draft id", { _id: "drafts.legalDocument-privacy-test-v1" }, {}, /[Dd]raft/],
    ["unapproved", { approvedForUse: false }, {}, /approved/],
    ["future effective", { effectiveAt: "2099-01-01T00:00:00.000Z" }, {}, /effective/],
    ["wrong dataset", {}, { dataset: "staging" }, /dataset/],
    [
      "unauthorized reviewer",
      {},
      { authorizedReviewerIds: ["another-synthetic-reviewer"] },
      /allowlist/,
    ],
    ["hash mismatch", { contentHash: "sha256:" + "0".repeat(64) }, {}, /hash/],
    ["missing reviewer", { reviewerId: "" }, {}, /reviewer|approval/],
  ];

  for (const [label, documentPatch, configPatch, message] of attempts) {
    assert.throws(
      () => buildLegalPublicationBundle({ ...document, ...documentPatch }, { ...config, ...configPatch }),
      message,
      label,
    );
  }
});

test("source revision is required and unsupported inline destinations do not create links", () => {
  const { document, config, body } = fixture();
  assert.throws(
    () => buildLegalPublicationBundle({ ...document, _rev: "" }, config),
    /revision/,
  );

  const unsafe = [
    {
      _type: "block",
      style: "normal",
      markDefs: [{ _key: "bad", _type: "link", href: "javascript:alert(1)" }],
      children: [{ _type: "span", marks: ["bad"], text: "unsafe link" }],
    },
  ];
  assert.equal(renderPortableText(unsafe), "unsafe link");
  assert.equal(canonicalPortableTextHash(body), document.contentHash);
});
