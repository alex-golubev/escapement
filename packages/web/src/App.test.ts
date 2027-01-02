import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "./App.ts"

describe("App", () => {
  it.effect("shows the product name", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(App, {})
      scene.expect(HtmlLocator.role("heading", { name: "Escapement" })).toExist()
    })
  )
})
