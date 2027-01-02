import { Effect, Layer } from "effect"
import { BrowserHost } from "effect/ui/html"
import { App } from "./App.ts"

BrowserHost.mount(App, {}, document.getElementById("app")!).pipe(Layer.launch, Effect.runFork)
