import { effectNative, strict } from "@effect/tsgo/oxlint-presets"
import { Record } from "effect"
import { defineConfig } from "oxlint"

export default defineConfig({
  extends: [strict, effectNative],
  categories: { correctness: "error" },
  // The effect-native preset reports warnings by default.
  rules: Record.map(effectNative.rules ?? {}, () => "error" as const),
  overrides: [
    {
      files: ["packages/core/**"],
      rules: {
        "no-restricted-imports": ["error", { patterns: ["effect/ui", "effect/ui/**"] }]
      }
    }
  ]
})
