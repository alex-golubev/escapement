import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { Mixer } from "./components/Mixer.ts"
import { Transport } from "./components/Transport.ts"

export const App = Html.component({
  name: "App",
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.main(h.h1("Escapement"), Transport(h, {}), Mixer(h, {}))
})
