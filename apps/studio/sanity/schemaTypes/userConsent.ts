import { defineArrayMember, defineField, defineType } from "sanity";

export const userConsentType = defineType({
  name: "userConsent",
  title: "User consent record",
  type: "document",
  fields: [
    defineField({
      name: "user",
      title: "Platform user",
      type: "reference",
      to: [{ type: "userProfile" }],
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "acceptedAt",
      title: "Accepted at",
      type: "datetime",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "stage",
      title: "Consent stage",
      type: "string",
      options: {
        list: [
          { title: "Baseline", value: "baseline" },
          { title: "Final onboarding", value: "final" },
        ],
      },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "projectionKey",
      title: "PostgreSQL projection key",
      type: "string",
      validation: (rule) =>
        rule.custom((value, context) => {
          if (context.document?.stage === "baseline" && !value) {
            return "Baseline consent requires a projection key.";
          }
          if (value && !/^[a-f0-9]{64}$/.test(value)) {
            return "Enter a lowercase SHA-256 projection key.";
          }
          return true;
        }),
    }),
    defineField({
      name: "emailSnapshot",
      title: "Email at acceptance",
      type: "string",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "ipAddress",
      title: "IP address at acceptance",
      type: "string",
    }),
    defineField({
      name: "documents",
      title: "Accepted legal document versions",
      type: "array",
      of: [
        defineArrayMember({
          type: "object",
          fields: [
            defineField({
              name: "kind",
              title: "Kind",
              type: "string",
              options: {
                list: [
                  { title: "Privacy", value: "privacy" },
                  { title: "Terms", value: "terms" },
                ],
              },
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: "version",
              title: "Version",
              type: "string",
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: "contentHash",
              title: "SHA-256",
              type: "string",
              validation: (rule) =>
                rule.required().regex(/^sha256:[a-f0-9]{64}$/),
            }),
            defineField({
              name: "document",
              title: "Legal document",
              type: "reference",
              to: [{ type: "legalDocument" }],
              validation: (rule) => rule.required(),
            }),
          ],
          validation: (rule) => rule.required(),
        }),
      ],
      validation: (rule) => rule.required().length(2),
    }),
    defineField({
      name: "certificate",
      title: "Encrypted signed certificate file",
      type: "file",
      validation: (rule) =>
        rule.custom((value, context) =>
          context.document?.stage === "final" && !value
            ? "Final consent requires a signed certificate."
            : true,
        ),
    }),
    defineField({
      name: "certificateSha256",
      title: "Signed certificate SHA-256",
      type: "string",
      validation: (rule) =>
        rule.custom((value, context) => {
          if (context.document?.stage === "final" && !value) {
            return "Final consent requires the certificate hash.";
          }
          if (value && !/^[a-f0-9]{64}$/.test(value)) {
            return "Enter a lowercase SHA-256 hash.";
          }
          return true;
        }),
    }),
  ],
  preview: {
    select: {
      acceptedAt: "acceptedAt",
      stage: "stage",
      userId: "user.postgresUserId",
    },
    prepare({ acceptedAt, stage, userId }) {
      return {
        title: stage === "baseline" ? "Baseline onboarding consent" : "Final onboarding consent",
        subtitle: `${userId ?? "Unknown user"} · ${acceptedAt ?? "No timestamp"}`,
      };
    },
  },
});
