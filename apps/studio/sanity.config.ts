import { visionTool } from "@sanity/vision";
import { defineConfig } from "sanity";
import { structureTool } from "sanity/structure";
import { legalDocumentType } from "./sanity/schemaTypes/legalDocument";
import { userConsentType } from "./sanity/schemaTypes/userConsent";
import { userProfileType } from "./sanity/schemaTypes/userProfile";

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET;

if (!projectId || !dataset) {
  throw new Error(
    "NEXT_PUBLIC_SANITY_PROJECT_ID and NEXT_PUBLIC_SANITY_DATASET are required.",
  );
}

export default defineConfig({
  name: "undugu",
  title: "Undugu Vero Studio",
  projectId,
  dataset,
  apiVersion: process.env.SANITY_STUDIO_API_VERSION ?? "2026-10-22",
  plugins: [structureTool(), visionTool()],
  schema: {
    types: [legalDocumentType, userProfileType, userConsentType],
  },
});
