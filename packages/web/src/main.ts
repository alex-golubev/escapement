import { Project, ProjectStoreLayer, Track, TrackId } from "@escapement/core"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { BrowserHost } from "effect/ui/html"
import { App } from "./App.ts"

const project = Project.make({ tracks: [Track.make({ id: TrackId.make("tone") })] })

BrowserHost.mount(App, {}, document.getElementById("app")!).pipe(
  Layer.provide([FetchHttpClient.layer, ProjectStoreLayer(project)]),
  Layer.launch,
  Effect.runFork
)
