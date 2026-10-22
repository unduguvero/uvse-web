import { defineField, defineType } from "sanity";

export const userProfileType = defineType({
  name: "userProfile",
  title: "Platform user reference",
  type: "document",
  fields: [
    defineField({
      name: "postgresUserId",
      title: "PostgreSQL user reference",
      type: "string",
      validation: (rule) =>
        rule
          .required()
          .regex(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
          ),
    }),
  ],
  preview: {
    select: { title: "postgresUserId" },
    prepare({ title }) {
      return { title: "Platform user reference", subtitle: title };
    },
  },
});
