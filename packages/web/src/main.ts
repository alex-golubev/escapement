import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { BrowserHost } from "effect/ui/html"
import { App } from "./App.ts"

BrowserHost.mount(App, {}, document.getElementById("app")!).pipe(
  Layer.provide(FetchHttpClient.layer),
  Layer.launch,
  Effect.runFork
)
