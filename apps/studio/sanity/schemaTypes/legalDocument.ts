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
      name: "approvedForUse",
      title: "Approved for onboarding",
      description:
        "Enable only after authorized legal review. Unapproved templates are not served to users.",
      type: "boolean",
      initialValue: false,
      readOnly: ({ document }) => document?.approvedForUse === true,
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
