import { effectNative, strict, style } from "@effect/tsgo/oxlint-presets"
import { Record } from "effect"
import { defineConfig } from "oxlint"

export default defineConfig({
  extends: [strict, effectNative, style],
  categories: { correctness: "error" },
  rules: {
    // These presets report warnings by default.
    ...Record.map({ ...effectNative.rules, ...style.rules }, () => "error" as const),
    // The Effect guide creates errors with `new`.
    "effecttsgo/new-schema-class": "off",
    // Pipeable overloads are for libraries.
    "effecttsgo/missing-pipeable-signature": "off",
    // Keeps assertions on effects short.
    "effecttsgo/yield-in-call-argument": "off"
  },
  overrides: [
    {
      files: ["packages/core/**"],
      rules: {
        "no-restricted-imports": ["error", { patterns: ["effect/ui", "effect/ui/**"] }]
      }
    }
  ]
})
