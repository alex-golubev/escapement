# Contributing

Escapement is in early development, and its design still changes a lot.

- **Issues** — bugs, questions, ideas — are welcome.
- **Pull requests:** open an issue first, so we agree on the change before you write it.

## Setup

See [Development](README.md#development) in the README.

## Before a pull request

- `pnpm test` passes: Biome (lint and format), rustfmt, clippy, the Rust docs, types, unit tests in TypeScript and Rust.
- `pnpm test:e2e` passes when the change is something the page shows or plays.
- `pnpm test:mutants` passes when the change is in Rust; CI runs it on every pull request. A mutant that survives wants
  a test, unless no one could hear it or no Rust test can reach it: then it goes into `.cargo/mutants.toml` with its
  reason.
- After a change to `schema/engine.fbs` or to the plugin catalog, `pnpm gen` is run and its output committed.
- `pnpm format` formats everything Biome and rustfmt cover.

## Code

Most of what follows is checked in `pnpm test`: by Biome (`biome.jsonc` and its plugins in `biome-plugins/`), by
Effect's language service (`tsconfig.base.json`) and by clippy (`Cargo.toml`). A place a rule doesn't fit is left out
of it there, with the reason.

### TypeScript

- Declarative: code says what a value is, not the steps that make it. Effect lets a whole program be written so, its
  orchestration included; the rules below are how we keep to it. TypeScript is strict.
- Data doesn't change: fields are `readonly`, names `const`. An edit makes a new value.
- Functions, not classes, and a function is an arrow. A class only where Effect or the platform wants one: an error
  (`Data.TaggedError`, `Schema.TaggedError`), or a service the class gives a name of its own (below). The classes flatc
  generates stay inside `packages/engine`, behind its functions.
- A service is its interface and its key:

  ```ts
  export interface ProjectStore { … }
  export const ProjectStore = Context.Service<ProjectStore>('ProjectStore')
  ```

  A service whose shape is someone else's type or plain data is a class: `Page` is an `EventTarget`, `OpenedProject`
  an ID and a name. Required by its shape alone, it would be met by any service of the same fields.

- No flow steered by hand. One of two ways is an `if`, with or without an `else`, or a `?:`; never `else if`, an `if`
  inside an `if` or a `?:` inside a `?:`: join the conditions, or give the inner choice a name or a function. More
  ways — `Match`, `$match` or a lookup in a record, not `switch`; an `Option` is chosen on with its own functions.
  Repeat with `Array`'s functions or `Effect.repeat`, not a loop. Handle a failure with Effect — `Effect.try`,
  `catchTag` — not `try`, and fail with it — `Effect.fail`, `Effect.die` — not `throw`.
- No data changed in place with `push`, `sort`, `splice`, `delete` or `++`: a new array or object instead. A test
  records the calls of its fake with `vi.fn`, and has it fail with `mockThrow`.
- `biome-plugins/declarative.grit` flags each of these, `let`, `function` and a class of our own, in the `.ts` and `.js`
  files outside the files `biome.jsonc` leaves out. Biome's own rules in `biome.jsonc` keep the rest: `const` for a name
  never set again, no `var`, no assigning a parameter, no `.reduce` that spreads what it gathered.
- What comes from outside the program comes through Effect: time from `Clock`, chance from `Random`, waits from
  `Effect.sleep`, logs from `Effect.log`, the network from `HttpClient`, settings from `Config`. No `async` functions,
  no `new Promise`.

### Layers

- Imports go one way: `app → pages → features → components and queries → services`, `browser → services`.
  `services/` is the page's logic: it knows neither the interface nor the browser, and has them through its ports,
  which `browser/` makes.
- A feature is a folder of its own, such as `projects/`: its components and the commands they run. `components/` draws
  what several features need, knowing none of them; `queries/` reads through services and draws nothing.

### The interface

- Effect's own `effect/ui`: a component has a model, the messages that change it, and commands for what it does
  outside; its view is built in TypeScript, without JSX.
- Sizes are in `rem`, which grows with the window; `px` only for a line 1px wide.
- Files are named in kebab-case.
- Every word on screen is in English.

### Rust

- Clippy's pedantic lints and the workspace's own hold the idioms; `if` is plain Rust here.
- Outside tests, no `unwrap`: an `expect` says why it can't fail. A lint set aside is an
  `#[expect(…, reason = "…")]`, so it speaks up once it is no longer needed.
- A crate hands out its `pub` items from its root, and only those.
- The audio thread allocates and frees nothing, and adds no panic: the build thread makes what it needs, and a test
  counts the heap calls of a block. A cast there is an `as`, its range checked by a `debug_assert`; elsewhere,
  `try_from(…).expect(…)`.

### Comments and fixes

- A comment says what the code can't: one line where it earns its place.
- A rule in a tool that catches a whole class of mistakes beats a fix in one place.
- A mature library beats infrastructure of our own.

## Commits and pull requests

- A commit is one change, with a short imperative subject in English.
- Branch off `main`: `feature/…`, `fix/…`, `chore/…`.
- `main` takes only commits CI has checked; pull requests are merged by rebase.

## License

By contributing, you agree that your contribution is licensed under the
[GNU Affero General Public License v3.0 only](LICENSE), as the rest of the project.
