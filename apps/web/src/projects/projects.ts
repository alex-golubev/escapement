import { type Id, newId, newWriter, storedId } from '@escapement/model'
import { Array, Boolean, DateTime, Effect, Layer, Match, Option, Schema, String } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'
import { AlertDialog, Menu } from 'effect/ui/kit'
import { Ellipsis, Plus } from 'lucide'
import { Icon } from '../components/icons'
import { Panel, PanelAlarm, Stage } from '../components/panel'
import { ListProjects } from '../queries/list-projects'
import { projectHref } from '../services/address'
import { type ListedProject, listedBy, listNew, ProjectLists } from '../services/project-list'
import { ProjectPages } from '../services/project-pages'
import { ProjectStore } from '../services/project-store'
import { forgetView, ViewStores } from '../services/view-store'
import './projects.css'

/** What the storage may refuse: a new project, a name, or deleting one. */
const Write = Schema.Literals(['new', 'rename', 'delete'])
type Write = typeof Write.Type

const refusals: Record<Write, string> = {
  new: "The new project wasn't made",
  rename: "The project wasn't renamed",
  delete: "The project wasn't deleted"
}

export const listUnavailable = "The list of projects didn't load: this browser's storage refused or didn't answer."

const Named = Schema.Struct({ id: storedId, name: Schema.String })

/** Where a row's menu opened: under ⋯, or where the row was right-clicked. */
const MenuAt = Schema.Literals(['more', 'pointer'])
type MenuAt = typeof MenuAt.Type

export const ProjectsMessage = UiSchema.TaggedEnum({
  ClickedNewProject: {},
  RequestedOpenRowMenu: { id: storedId, at: MenuAt },
  RequestedCloseRowMenu: { id: storedId },
  /** From the row's menu, or F2 on the row. */
  RequestedRename: Named.fields,
  PickedDelete: Named.fields,
  UpdatedNameField: { draft: Schema.String },
  SubmittedNameForm: {},
  BlurredNameField: {},
  /** After the field lost the focus: whether the page's window kept it, or another window took it. */
  CheckedWindowFocus: { focused: Schema.Boolean },
  PressedEscapeInNameField: {},
  RequestedCloseDeleteDialog: {},
  ClickedDelete: {},
  SucceededWrite: {},
  FailedWrite: { write: Write }
})

/** The write done, or refused: said so in the log and to the screen. */
const reported =
  (write: Write) =>
  <E>(effect: Effect.Effect<unknown, E>) =>
    effect.pipe(
      Effect.tapError((error) => Effect.logError(refusals[write], error)),
      Effect.match({
        onSuccess: () => ProjectsMessage.SucceededWrite(),
        onFailure: () => ProjectsMessage.FailedWrite({ write })
      })
    )

const by = newWriter('projects')

/** How long New project stays off after the new project's page is asked for: one whose going was stopped stays. */
const goingTime = '1 second'

/** A new project: its document made, then listed, neither if either fails; then its page. */
export class NewProject extends Command.Service<NewProject>()('projects/NewProject', {
  success: ProjectsMessage,
  invalidates: () => [ListProjects]
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const listed = listedBy(yield* ProjectLists)
      const store = yield* ProjectStore
      const pages = yield* ProjectPages
      return () =>
        Effect.flatMap(Effect.sync(newId), (id) =>
          store.make(id, by).pipe(
            Effect.andThen(listed((list) => listNew(list, id))),
            // No address would lead to it. Apart: the screen tells what went wrong meanwhile.
            Effect.tapError(() => Effect.forkDetach(store.erase(id))),
            Effect.andThen(pages.open(id)),
            Effect.andThen(Effect.sleep(goingTime)),
            reported('new')
          )
        )
    })
  )
}

/** The project named so: shown at once, in order with its other names. */
export class RenameProject extends Command.Service<RenameProject>()('projects/RenameProject', {
  args: Named.fields,
  success: ProjectsMessage,
  mode: 'queue',
  group: ['id'],
  invalidates: () => [ListProjects],
  optimistic: ({ id, name }) => [
    ListProjects.patch(
      {},
      Array.map((project) =>
        Boolean.match(project.id === id, { onTrue: () => ({ ...project, name }), onFalse: () => project })
      )
    )
  ]
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const listed = listedBy(yield* ProjectLists)
      return ({ id, name }) => listed((list) => list.change(id, { name })).pipe(reported('rename'))
    })
  )
}

/** Off the list at once, so its address leads nowhere; then its storage and its view erased. */
export class DeleteProject extends Command.Service<DeleteProject>()('projects/DeleteProject', {
  args: { id: storedId },
  success: ProjectsMessage,
  invalidates: () => [ListProjects],
  optimistic: ({ id }) => [
    ListProjects.patch(
      {},
      Array.filter((project) => project.id !== id)
    )
  ]
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const listed = listedBy(yield* ProjectLists)
      const store = yield* ProjectStore
      const views = yield* ViewStores
      /** Its storage, then its view: once its tabs let the storage go, they write no view. */
      const erased = (id: Id) =>
        Effect.andThen(store.erase(id), Effect.provideService(forgetView(id), ViewStores, views))
      return ({ id }) =>
        listed((list) => list.remove(id)).pipe(
          // Apart: the list isn't read again until the project's tabs let its storage go.
          Effect.andThen(Effect.forkDetach(erased(id))),
          reported('delete')
        )
    })
  )
}

const ProjectsModel = Schema.Struct({
  /** The project whose row menu is open, and where. */
  menu: Schema.Option(Schema.Struct({ id: storedId, at: MenuAt })),
  /** The project whose name is typed over: as it was, and as typed. */
  renaming: Schema.Option(Schema.Struct({ ...Named.fields, draft: Schema.String })),
  /** The project whose deletion is asked. */
  asking: Schema.Option(Named),
  /** What the storage refused the last time it was asked. */
  refused: Schema.Option(Write)
})

type ProjectsModel = typeof ProjectsModel.Type

const NameField = Html.ref('NameField', 'input')

/** As long as a name gets, as every name typed in the app. */
const nameLength = 80

/** Whether the page's window holds the focus. */
export const CheckWindowFocus = Command.make('projects/CheckWindowFocus', {}, () =>
  Effect.sync(() => ProjectsMessage.CheckedWindowFocus({ focused: document.hasFocus() }))
)

/** A row's name, the way into its project. */
const RowLink = Html.ref('RowLink', 'a')

/** Back on the row's name once its field or the question about it goes, so the keys carry on from there. */
const backToRow = (id: Id) => HtmlCommand.Focus.make({ ref: RowLink.at(id) }).pipe(Command.asNoop)

const ProjectsDef = Html.component({
  name: 'Projects',
  model: ProjectsModel,
  message: ProjectsMessage,
  queries: { projects: { query: ListProjects, args: () => ({}) } }
})

/** The name typed, without the spaces around; one left empty, or as it was, changes nothing. */
const named = ProjectsDef.update(($) =>
  Option.match(
    Option.flatMap($.model.renaming, ({ id, name, draft }) =>
      Option.map(
        Option.filter(Option.liftPredicate(String.trim(draft), String.isNonEmpty), (typed) => typed !== name),
        (typed) => ({ id, name: typed })
      )
    ),
    {
      onNone: () => $.evolve({ renaming: Option.none() }),
      onSome: (rename) => $.evolve({ renaming: Option.none(), refused: Option.none() }).run(RenameProject.make(rename))
    }
  )
)

/** Whether the list didn't load, and none was read before. */
const unavailable = AsyncResult.match({
  onInitial: () => false,
  onFailure: ({ previousSuccess }) => Option.isNone(previousSuccess),
  onSuccess: () => false
})

/** Under ⋯, the menu's right edge on the button's; at the pointer, the menu places itself. */
const placements: Record<MenuAt, { readonly align?: 'end'; readonly sideOffset?: number }> = {
  more: { align: 'end', sideOffset: 2 },
  pointer: {}
}

const rowItems = [
  { value: 'open', label: 'Open in new tab' },
  { value: 'rename', label: 'Rename' },
  { value: 'delete', label: 'Delete…' }
]

/** F2 renames the row's project, from its name or its ⋯. */
const renameKey =
  ({ id, name }: ListedProject) =>
  ({ key }: { readonly key: string }) =>
    Boolean.match(key === 'F2', {
      onTrue: () => ProjectsMessage.RequestedRename({ id, name }),
      onFalse: () => undefined
    })

const openedAt = (opened: DateTime.Utc) =>
  DateTime.formatLocal(opened, { locale: 'en', dateStyle: 'medium', timeStyle: 'short' })

/** A project's row: its name opens it, ⋯ or a right click opens its menu, F2 renames it. */
const Row = ProjectsDef.fragment((h, project: ListedProject, model: ProjectsModel) => {
  const { id, name } = project
  const opened = h.span.class('project-row__opened num').children(openedAt(project.opened))
  return Menu(h, {
    key: id,
    props: {
      items: rowItems,
      ...Option.match(
        Option.filter(model.menu, (menu) => menu.id === id),
        { onNone: () => ({ open: false }), onSome: ({ at }) => ({ open: true, ...placements[at] }) }
      )
    },
    onEmit: {
      // Only ⋯ has an ID of its own.
      RequestedOpen: ({ triggerId }) =>
        ProjectsMessage.RequestedOpenRowMenu({
          id,
          at: Option.match(Option.fromNullishOr(triggerId), { onNone: () => 'pointer', onSome: () => 'more' })
        }),
      RequestedClose: () => ProjectsMessage.RequestedCloseRowMenu({ id }),
      Picked: ({ value }) =>
        Match.value(value).pipe(
          Match.when('rename', () => ProjectsMessage.RequestedRename({ id, name })),
          Match.when('delete', () => ProjectsMessage.PickedDelete({ id, name })),
          Match.orElse(() => undefined)
        ),
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: () => undefined
    },
    view: (menu) =>
      h.li.class('project-row').children(
        // The row's own tab stops are its name and ⋯: it takes focus only from a click.
        menu
          .contextTrigger(h.div.class('project-row__line').attr('tabindex', '-1'))
          .on('keydown', renameKey(project))
          .children(
            Option.match(
              Option.filter(model.renaming, (renaming) => renaming.id === id),
              {
                onNone: () =>
                  h.a
                    .ref(RowLink.at(id))
                    .class('project-row__open')
                    .attr('href', projectHref(id))
                    .children(h.span.class('project-row__name').children(name), opened),
                onSome: ({ draft }) =>
                  h.form
                    .class('project-row__open')
                    .on('submit', ProjectsMessage.SubmittedNameForm())
                    .children(
                      h.input
                        .ref(NameField)
                        .class('project-row__field')
                        .attrs({
                          'aria-label': 'Name',
                          autocomplete: 'off',
                          spellcheck: 'false',
                          maxlength: `${nameLength}`
                        })
                        .value(draft)
                        .on('input', ({ value }) => ProjectsMessage.UpdatedNameField({ draft: value }))
                        .on(
                          'keydown',
                          // Escape that ends an input method's composing only drops what it composed.
                          ({ key, composing }) =>
                            Boolean.match(key === 'Escape' && !composing, {
                              onTrue: () => ProjectsMessage.PressedEscapeInNameField(),
                              onFalse: () => undefined
                            }),
                          { preventDefault: true }
                        )
                        // The browser's own menu, to cut and paste: the row's would take the focus and keep the name.
                        .on('contextmenu', () => undefined)
                        .on('blur', ProjectsMessage.BlurredNameField()),
                      opened
                    )
              }
            ),
            menu
              .trigger({
                element: h.button
                  .id(`more-${id}`)
                  .class('btn btn--icon project-row__more')
                  .attr('aria-label', 'More')
                  .on('keydown', renameKey(project))
              })
              .children(Icon(h, Ellipsis))
          ),
        menu.positioner(h.div.class('popup-menu-place')).children(
          menu.popup(h.div.class('popup-menu')).children(
            h.div.class('popup-menu__title').children(name),
            menu
              .linkItem({
                element: h.a.class('popup-menu__item').attrs({ href: projectHref(id), target: '_blank' }),
                value: 'open',
                // The new tab opens, and this page's menu goes, as the others' do.
                closeOnClick: true
              })
              .children('Open in new tab'),
            menu
              .item({ element: h.div.class('popup-menu__item'), value: 'rename' })
              .children('Rename', h.span.class('popup-menu__key').children('F2')),
            menu.separator(h.div.class('popup-menu__line')),
            menu.item({ element: h.div.class('popup-menu__item'), value: 'delete' }).children('Delete…')
          )
        )
      )
  })
})

/** Deleting asked once more, in the middle of the screen. */
const DeleteDialog = ProjectsDef.fragment((h, model: ProjectsModel) =>
  AlertDialog(h, {
    key: 'delete',
    props: { open: Option.isSome(model.asking) },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => ProjectsMessage.RequestedCloseDeleteDialog(),
      Settled: () => undefined
    },
    // In the top layer while open; its place in the page holds nothing.
    view: (dialog) =>
      h.div(
        dialog.portal(h.div.class('ask-layer'))?.children(
          dialog.viewport(h.div.class('ask-place')).children(
            dialog.popup(h.div.class('ask')).children(
              dialog.title(h.h2.class('ask__title')).children(
                `Delete “${Option.getOrElse(
                  Option.map(model.asking, ({ name }) => name),
                  () => ''
                )}”?`
              ),
              dialog.description(h.p.class('ask__text')).children("This can't be undone."),
              h.div
                .class('ask__actions')
                .children(
                  dialog.initialFocus(dialog.close(h.button.class('btn'))).children('Cancel'),
                  h.button.class('btn btn--alarm').on('click', ProjectsMessage.ClickedDelete()).children('Delete')
                )
            )
          )
        )
      )
  })
)

/** The projects this browser keeps: a new one, and the list to open, rename and delete them. */
export const ProjectsNoDeps = ProjectsDef.make({
  init: () => ({ menu: Option.none(), renaming: Option.none(), asking: Option.none(), refused: Option.none() }),
  update: {
    ClickedNewProject: ($) => $.evolve({ refused: Option.none() }).run(NewProject.make()),
    RequestedOpenRowMenu: ($, { id, at }) => $.evolve({ menu: Option.some({ id, at }) }),
    // Only its own: another row's may have opened meanwhile.
    RequestedCloseRowMenu: ($, { id }) => $.evolve({ menu: Option.filter($.model.menu, (menu) => menu.id !== id) }),
    RequestedRename: ($, { id, name }) =>
      $.evolve({ renaming: Option.some({ id, name, draft: name }) })
        .run(HtmlCommand.Focus.make({ ref: NameField }).pipe(Command.asNoop))
        .run(HtmlCommand.Select.make({ ref: NameField }).pipe(Command.asNoop)),
    PickedDelete: ($, { id, name }) => $.evolve({ asking: Option.some({ id, name }) }),
    UpdatedNameField: ($, { draft }) =>
      $.evolve({ renaming: Option.map($.model.renaming, (renaming) => ({ ...renaming, draft })) }),
    SubmittedNameForm: ($, message) =>
      Option.match($.model.renaming, {
        onNone: () => $.model,
        onSome: ({ id }) => named($, message).run(backToRow(id))
      }),
    BlurredNameField: ($) => $.run(CheckWindowFocus.make()),
    // Leaving the field for another place on the page keeps what was typed, as Enter does, and the focus stays where it
    // went; leaving it for another window keeps the field, to come back to.
    CheckedWindowFocus: ($, message) =>
      Boolean.match(message.focused, { onTrue: () => named($, message), onFalse: () => $.model }),
    PressedEscapeInNameField: ($) =>
      Option.match($.model.renaming, {
        onNone: () => $.model,
        onSome: ({ id }) => $.evolve({ renaming: Option.none() }).run(backToRow(id))
      }),
    // Kept: the dialog has no button of its own to go back to.
    RequestedCloseDeleteDialog: ($) =>
      Option.match($.model.asking, {
        onNone: () => $.model,
        onSome: ({ id }) => $.evolve({ asking: Option.none() }).run(backToRow(id))
      }),
    ClickedDelete: ($) =>
      Option.match($.model.asking, {
        onNone: () => $.model,
        onSome: ({ id }) => $.evolve({ asking: Option.none(), refused: Option.none() }).run(DeleteProject.make({ id }))
      }),
    SucceededWrite: ($) => $.model,
    FailedWrite: ($, { write }) => $.evolve({ refused: Option.some(write) })
  },
  view: (h, model) => {
    const result = h.queries.projects
    const alarm = Option.firstSomeOf([
      Option.map(model.refused, (write) => `${refusals[write]}: this browser's storage refused it.`),
      Option.liftPredicate(listUnavailable, () => unavailable(result))
    ])
    return Stage(h).children(
      Panel(h, {
        title: 'Projects',
        what: 'In this browser',
        actions: [
          h.button
            .class('btn btn--raised')
            .disabled(h.isRunning(NewProject) || unavailable(result))
            .on('click', ProjectsMessage.ClickedNewProject())
            .children(Icon(h, Plus), 'New project')
        ]
      }).children(
        ...Option.match(AsyncResult.value(result), {
          onNone: () => [],
          onSome: Array.match({
            onEmpty: () => [
              h.p
                .class('project-list__empty')
                .children('No projects in this browser yet.', h.br, h.b('New project'), ' starts one.')
            ],
            onNonEmpty: (projects) => [
              h.div.class('project-list__cols cap').children(h.span('Name'), h.span('Opened')),
              h.ul.class('project-list').children(projects.map((project) => Row(h, project, model)))
            ]
          })
        }),
        Option.getOrNull(Option.map(alarm, (text) => PanelAlarm(h).children(text)))
      ),
      DeleteDialog(h, model)
    )
  }
})

export const Projects = ProjectsNoDeps.pipe(
  Component.provide(Layer.mergeAll(ListProjects.layer, NewProject.layer, RenameProject.layer, DeleteProject.layer))
)
