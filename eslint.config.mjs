import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default [
  ...nextVitals,
  ...nextTypescript,
  {
    ignores: ["**/.next/**", "**/.turbo/**", "**/node_modules/**"],
  },
  {
    rules: {
      "@next/next/no-img-element": "off",
      "@typescript-eslint/no-unused-vars": "error",
      "no-console": "error",
      "prefer-const": "error",
      "react/no-unescaped-entities": "off",
    },
  },
];
