import { Schema } from "effect"
import { Html } from "effect/ui/html"

export const App = Html.component({
  name: "App",
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.main(h.h1("Escapement"))
})
