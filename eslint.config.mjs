import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-admin/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Throwaway QA scripts and screenshots (gitignored).
    ".qa/**",
    // Agent worktrees (untracked copies of the repo).
    ".claude/worktrees/**",
    // Vendored skill reference files (not app code).
    ".claude/skills/**",
  ]),
]);

export default eslintConfig;
