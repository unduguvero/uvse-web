import { defineArrayMember, defineField, defineType } from "sanity";

export const legalDocumentType = defineType({
  name: "legalDocument",
  title: "Legal document",
  type: "document",
  fields: [
    defineField({
      name: "kind",
      title: "Document kind",
      type: "string",
      options: {
        layout: "radio",
        list: [
          { title: "Privacy notice", value: "privacy" },
          { title: "Terms of use", value: "terms" },
        ],
      },
      readOnly: ({ document }) => document?.approvedForUse === true,
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "version",
      title: "Version",
      description: "Publish revisions as new versions; never overwrite an accepted version.",
      type: "string",
      readOnly: ({ document }) => document?.approvedForUse === true,
      validation: (rule) =>
        rule
          .required()
          .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/)
          .custom(async (version, context) => {
            if (!version || !context.document?.kind) return true;
            const id = context.document._id?.replace(/^drafts\./, "");
            const duplicateCount = await context
              .getClient({ apiVersion: "2025-05-20" })
              .fetch<number>(
                `count(*[_type == "legalDocument" && kind == $kind && version == $version && !(_id in [$id, "drafts." + $id])])`,
                {
                  kind: context.document.kind,
                  version,
                  id,
                },
              );
            return duplicateCount === 0 || "This kind and version already exists.";
          }),
    }),
    defineField({
      name: "title",
      title: "Title",
      type: "string",
      readOnly: ({ document }) => document?.approvedForUse === true,
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "effectiveAt",
      title: "Effective at",
      type: "datetime",
      readOnly: ({ document }) => document?.approvedForUse === true,
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "body",
      title: "Legal text",
      type: "array",
      of: [defineArrayMember({ type: "block" })],
      readOnly: ({ document }) => document?.approvedForUse === true,
      validation: (rule) => rule.required().min(1),
    }),
    defineField({
      name: "contentHash",
      title: "Canonical content hash",
      description:
        "Calculated from Portable Text. Run npm run legal:hash -- <draft-id> after changing the body.",
      type: "string",
      readOnly: true,
      validation: (rule) =>
        rule.required().regex(/^sha256:[a-f0-9]{64}$/),
    }),
    defineField({
      name: "reviewerId",
      title: "Authorized legal reviewer ID",
      description:
        "Use the reviewer's Sanity account ID (not an email). The API publisher checks this value against its configured reviewer allowlist.",
      type: "string",
      readOnly: ({ document }) => document?.approvedForUse === true,
      validation: (rule) =>
        rule.max(200).custom((value, context) =>
          context.document?.approvedForUse === true && !value?.trim()
            ? "Approved documents require an authorized reviewer ID."
            : true,
        ),
    }),
    defineField({
      name: "approvalReason",
      title: "Legal approval reason",
      description: "Record the legal review decision or reference; do not enter member data.",
      type: "text",
      rows: 3,
      readOnly: ({ document }) => document?.approvedForUse === true,
      validation: (rule) =>
        rule.max(500).custom((value, context) =>
          context.document?.approvedForUse === true && !value?.trim()
            ? "Approved documents require a legal approval reason."
            : true,
        ),
    }),
    defineField({
      name: "approvedAt",
      title: "Legal approval time",
      description: "The time the authorized reviewer approved this exact version.",
      type: "datetime",
      readOnly: ({ document }) => document?.approvedForUse === true,
      validation: (rule) =>
        rule.custom((value, context) =>
          context.document?.approvedForUse === true && !value
            ? "Approved documents require a review timestamp."
            : true,
        ),
    }),
    defineField({
      name: "approvedForUse",
      title: "Approved for onboarding",
      description:
        "Enable only after authorized legal review. Unapproved templates are not served to users.",
      type: "boolean",
      initialValue: false,
      readOnly: ({ document }) => document?.approvedForUse === true,
      validation: (rule) =>
        rule.custom((approved, context) => {
          if (approved !== true) return true;
          if (!context.document?.reviewerId || !context.document.approvalReason) {
            return "Record the authorized reviewer ID and approval reason first.";
          }
          if (!context.document.approvedAt) return "Record the legal approval time first.";
          return true;
        }),
    }),
  ],
  orderings: [
    {
      title: "Effective date, newest",
      name: "effectiveAtDesc",
      by: [{ field: "effectiveAt", direction: "desc" }],
    },
  ],
  preview: {
    select: {
      title: "title",
      kind: "kind",
      version: "version",
      approvedForUse: "approvedForUse",
    },
    prepare({ title, kind, version, approvedForUse }) {
      return {
        title: title ?? "Untitled legal document",
        subtitle: `${kind ?? "Unclassified"} · ${version ?? "No version"} · ${approvedForUse ? "Approved" : "Draft"}`,
      };
    },
  },
});
