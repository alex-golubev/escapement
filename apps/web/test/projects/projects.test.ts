import { describe, expect, it, layer } from '@effect/vitest'
import { Id } from '@escapement/model'
import { Array, Context, DateTime, Effect, Layer, Option, Ref } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlCommand } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay, HtmlScene } from 'effect/ui/html/testing'
import { Locator, Story, TestHost } from 'effect/ui/testing'
import { CheckWindowFocus } from '../../src/components/name-field'
import {
  DeleteProject,
  listUnavailable,
  NewProject,
  Projects,
  ProjectsMessage,
  ProjectsNoDeps,
  RenameProject
} from '../../src/projects/projects'
import { ProjectPages } from '../../src/services/project-pages'
import {
  ListError,
  type ListedProject,
  ListUnavailable,
  type ProjectList,
  ProjectLists
} from '../../src/services/project-list'
import { ProjectStore } from '../../src/services/project-store'
import { ViewStores } from '../../src/services/view-store'

const project = (id: string, name: string): ListedProject => ({
  id: Id(id),
  name,
  opened: DateTime.makeUnsafe(Date.UTC(2026, 11, 2, 9, 41))
})

const night = project('night', 'Night drive')
const sketch = project('sketch', 'Synthwave sketch')

/** The screen with the list read: these projects. */
const listed = Effect.map(Story.make(ProjectsNoDeps, {}), (s) =>
  s.given((model) => model, { projects: [night, sketch] })
)

/** Renaming `night`, its field focused and its text chosen. */
const renamingNight = Effect.map(listed, (s) =>
  s
    .send(ProjectsMessage.RequestedRename({ id: night.id, name: night.name }))
    .expectExact(HtmlCommand.Focus, HtmlCommand.Select)
    .resolve(HtmlCommand.Focus, { found: true })
    .resolve(HtmlCommand.Select, { found: true })
)

describe('Projects', () => {
  it.effect('makes a new project, and says so if the storage refuses', () =>
    Effect.gen(function* () {
      const s = yield* listed
      s.given((model) => ({ ...model, refused: Option.some('delete' as const) }))
        .send(ProjectsMessage.ClickedNewProject())
        .expectExact(NewProject)
      expect(s.model.refused).toEqual(Option.none())
      s.resolve(NewProject, ProjectsMessage.FailedWrite({ write: 'new' }))
      expect(s.model.refused).toEqual(Option.some('new'))
    })
  )

  it.effect('renames with the name typed, without the spaces around', () =>
    Effect.gen(function* () {
      const s = yield* renamingNight
      expect(s.model.renaming).toEqual(Option.some({ id: night.id, name: night.name, draft: night.name }))
      s.send(ProjectsMessage.UpdatedNameField({ draft: '  Night ride ' }))
        .send(ProjectsMessage.SubmittedNameForm())
        .expectExact(RenameProject.make({ id: night.id, name: 'Night ride' }), HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, { found: true })
        .resolve(RenameProject, ProjectsMessage.SucceededWrite())
      expect(s.model.renaming).toEqual(Option.none())
    })
  )

  it.effect('renames nothing to a name left empty or as it was', () =>
    Effect.gen(function* () {
      const s = yield* renamingNight
      s.send(ProjectsMessage.UpdatedNameField({ draft: '   ' }))
        .send(ProjectsMessage.SubmittedNameForm())
        .expectExact(HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, { found: true })
      const again = yield* renamingNight
      again
        .send(ProjectsMessage.UpdatedNameField({ draft: ` ${night.name}` }))
        .send(ProjectsMessage.BlurredNameField())
        .resolve(CheckWindowFocus, true)
        .expectNone()
      expect(again.model.renaming).toEqual(Option.none())
    })
  )

  it.effect('keeps what was typed when the field is left, and drops it on Escape', () =>
    Effect.gen(function* () {
      const s = yield* renamingNight
      s.send(ProjectsMessage.UpdatedNameField({ draft: 'Night ride' }))
        .send(ProjectsMessage.BlurredNameField())
        .resolve(CheckWindowFocus, true)
        .expectExact(RenameProject.make({ id: night.id, name: 'Night ride' }))
        .resolve(RenameProject, ProjectsMessage.FailedWrite({ write: 'rename' }))
      expect(s.model.refused).toEqual(Option.some('rename'))
      const escaped = yield* renamingNight
      escaped
        .send(ProjectsMessage.UpdatedNameField({ draft: 'Night ride' }))
        .send(ProjectsMessage.PressedEscapeInNameField())
        .expectExact(HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, { found: true })
      expect(escaped.model.renaming).toEqual(Option.none())
    })
  )

  it.effect('keeps the field while another window has the focus', () =>
    Effect.gen(function* () {
      const s = yield* renamingNight
      s.send(ProjectsMessage.UpdatedNameField({ draft: 'Night ri' }))
        .send(ProjectsMessage.BlurredNameField())
        .resolve(CheckWindowFocus, false)
        .expectNone()
      expect(s.model.renaming).toEqual(Option.some({ id: night.id, name: night.name, draft: 'Night ri' }))
    })
  )

  it.effect('deletes only once asked, and asks again for nothing once cancelled', () =>
    Effect.gen(function* () {
      const s = yield* listed
      s.send(ProjectsMessage.PickedDelete({ id: sketch.id, name: sketch.name }))
      expect(s.model.asking).toEqual(Option.some({ id: sketch.id, name: sketch.name }))
      s.send(ProjectsMessage.RequestedCloseDeleteDialog())
        .expectExact(HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, { found: true })
        .send(ProjectsMessage.ClickedDelete())
        .expectNone()
        .send(ProjectsMessage.PickedDelete({ id: sketch.id, name: sketch.name }))
        .send(ProjectsMessage.ClickedDelete())
        .expectExact(DeleteProject.make({ id: sketch.id }))
        .resolve(DeleteProject, ProjectsMessage.SucceededWrite())
      expect(s.model.asking).toEqual(Option.none())
    })
  )

  it.effect('keeps one row menu open, where it was asked for', () =>
    Effect.gen(function* () {
      const s = yield* listed
      s.send(ProjectsMessage.RequestedOpenRowMenu({ id: night.id, at: 'more' })).send(
        ProjectsMessage.RequestedOpenRowMenu({ id: sketch.id, at: 'pointer' })
      )
      expect(s.model.menu).toEqual(Option.some({ id: sketch.id, at: 'pointer' }))
      // The first row's menu, closing late, leaves the second's open.
      s.send(ProjectsMessage.RequestedCloseRowMenu({ id: night.id }))
      expect(s.model.menu).toEqual(Option.some({ id: sketch.id, at: 'pointer' }))
      s.send(ProjectsMessage.RequestedCloseRowMenu({ id: sketch.id }))
      expect(s.model.menu).toEqual(Option.none())
    })
  )
})

const newProject = HtmlLocator.role('button', { name: 'New project' })
const nameField = HtmlLocator.role('textbox', { name: 'Name' })
const alarm = HtmlLocator.role('alert')
const linkTo = ({ name }: ListedProject) => HtmlLocator.role('link', { name: new RegExp(`^${name}`) })

/** The screen drawn, with the list read: these projects. */
const shown = (projects: ReadonlyArray<ListedProject>) =>
  Effect.map(HtmlScene.make(ProjectsNoDeps, {}), (s) => s.given((model) => model, { projects }))

describe('Projects, as drawn', () => {
  it.effect('lists each project by its name, opened by its address', () =>
    Effect.gen(function* () {
      const s = yield* shown([night, sketch])
      s.expect(HtmlLocator.role('listitem'))
        .toHaveCount(2)
        .expect(linkTo(night))
        .toHaveAttribute('href', '/project/night')
        .expect(linkTo(night))
        .toHaveText(/^Night driveDec 2, 2026/)
        .expect(newProject)
        .toBeDisabled(false)
        .expect(alarm)
        .toBeAbsent()
    })
  )

  it.effect('says how to start when there is nothing to list', () =>
    Effect.gen(function* () {
      const s = yield* shown([])
      s.expect(Locator.text('No projects in this browser yet.'))
        .toHaveText('No projects in this browser yet.New project starts one.')
        .expect(HtmlLocator.role('list'))
        .toBeAbsent()
    })
  )

  it.effect("says the list didn't load, and makes no project then", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ProjectsNoDeps, {})
      s.loadFailed('projects', ListUnavailable.make({}))
        .expect(alarm)
        .toHaveText(listUnavailable)
        .expect(newProject)
        .toBeDisabled()
    })
  )

  it.effect('says what the storage refused', () =>
    Effect.gen(function* () {
      const s = yield* shown([night])
      s.click(newProject)
        .resolve(NewProject, ProjectsMessage.FailedWrite({ write: 'new' }))
        .expect(alarm)
        .toHaveText("The new project wasn't made: this browser's storage refused it.")
    })
  )

  it.effect('renames on F2, with what is typed once Enter is pressed', () =>
    Effect.gen(function* () {
      const s = yield* shown([night, sketch])
      s.keydown(linkTo(sketch), 'F2')
        .resolve(HtmlCommand.Focus, { found: true })
        .resolve(HtmlCommand.Select, { found: true })
        .expect(nameField)
        .toHaveValue(sketch.name)
        .type(nameField, 'Synthwave')
        .submit(nameField)
        .expectExact(RenameProject.make({ id: sketch.id, name: 'Synthwave' }), HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, { found: true })
        .resolve(RenameProject, ProjectsMessage.SucceededWrite())
        .expect(nameField)
        .toBeAbsent()
    })
  )

  it.effect('asks before deleting, naming the project', () =>
    Effect.gen(function* () {
      const s = yield* shown([night, sketch])
      s.given((model) => ({ ...model, asking: Option.some({ id: sketch.id, name: sketch.name }) }))
        .expect(HtmlLocator.role('alertdialog'))
        .toHaveAccessibleName('Delete “Synthwave sketch”?')
        .click(HtmlLocator.role('button', { name: 'Delete' }))
        .expectExact(DeleteProject.make({ id: sketch.id }))
        .resolve(DeleteProject, ProjectsMessage.SucceededWrite())
        .expect(HtmlLocator.role('alertdialog'))
        .toBeAbsent()
    })
  )
})

/** This browser's storage as the test keeps it: the list, the projects made and erased, the pages gone to. */
interface Kept {
  readonly listed: Ref.Ref<ReadonlyArray<ListedProject>>
  /** Whether the list refuses its writes. */
  readonly refusing: Ref.Ref<boolean>
  readonly made: Ref.Ref<ReadonlyArray<Id>>
  readonly erased: Ref.Ref<ReadonlyArray<Id>>
  readonly pages: Ref.Ref<ReadonlyArray<Id>>
}

const Kept = Context.Service<Kept>('Kept')

const listOf = (kept: Kept): ProjectList => {
  const written = (write: Effect.Effect<void>) =>
    Effect.flatMap(Ref.get(kept.refusing), (refusing) =>
      refusing ? Effect.fail(new ListError({ cause: 'refused' })) : write
    )
  return {
    all: Ref.get(kept.listed),
    find: (id) =>
      Effect.map(
        Ref.get(kept.listed),
        Array.findFirst((project) => project.id === id)
      ),
    add: (project) => written(Ref.update(kept.listed, Array.prepend(project))),
    change: (id, fields) =>
      written(
        Ref.update(
          kept.listed,
          Array.map((project) => (project.id === id ? { ...project, ...fields } : project))
        )
      ),
    remove: (id) =>
      written(
        Ref.update(
          kept.listed,
          Array.filter((project) => project.id !== id)
        )
      )
  }
}

const keptLayer = Layer.effect(
  Kept,
  Effect.all({
    listed: Ref.make<ReadonlyArray<ListedProject>>([night, sketch]),
    refusing: Ref.make(false),
    made: Ref.make<ReadonlyArray<Id>>([]),
    erased: Ref.make<ReadonlyArray<Id>>([]),
    pages: Ref.make<ReadonlyArray<Id>>([])
  })
)

/** The screen's ports over what the test keeps. */
const portsLayer = Layer.effectContext(
  Effect.map(Kept, (kept) =>
    Context.make(ProjectLists, { open: Effect.succeedSome(listOf(kept)) }).pipe(
      Context.add(ProjectStore, {
        open: () => Effect.die('not opened here'),
        make: (id) => Ref.update(kept.made, Array.append(id)),
        erase: (id) => Ref.update(kept.erased, Array.append(id))
      }),
      Context.add(ViewStores, { open: Effect.succeedNone }),
      Context.add(ProjectPages, { open: (id) => Ref.update(kept.pages, Array.append(id)) })
    )
  )
).pipe(Layer.provideMerge(keptLayer))

const names = Effect.flatMap(Kept, (kept) =>
  Effect.map(
    Ref.get(kept.listed),
    Array.map(({ name }) => name)
  )
)

layer(portsLayer.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })('Projects, running', (it) => {
  it.effect('makes a project, lists it and goes to its page, New project off while it goes', () =>
    Effect.gen(function* () {
      const kept = yield* Kept
      const play = yield* HtmlPlay.make(Projects, {})
      yield* play.click(newProject)
      const made = yield* Ref.get(kept.made)
      expect(made).toHaveLength(1)
      expect(yield* Ref.get(kept.pages)).toEqual(made)
      expect(yield* names).toEqual(['Untitled', night.name, sketch.name])
      yield* play.expect(newProject).toBeDisabled()
      yield* TestClock.adjust('1 second')
      yield* play.expect(newProject).toBeDisabled(false)
      yield* play.expect(HtmlLocator.role('listitem')).toHaveCount(3)
    })
  )

  it.effect('erases the project it made when the list refuses it, and goes nowhere', () =>
    Effect.gen(function* () {
      const kept = yield* Kept
      const play = yield* HtmlPlay.make(Projects, {})
      yield* Ref.set(kept.refusing, true)
      yield* play.click(newProject)
      expect(yield* Ref.get(kept.erased)).toEqual(yield* Ref.get(kept.made))
      expect(yield* Ref.get(kept.erased)).toHaveLength(1)
      expect(yield* Ref.get(kept.pages)).toEqual([])
      yield* play.expect(alarm).toHaveText("The new project wasn't made: this browser's storage refused it.")
      yield* play.expect(newProject).toBeDisabled(false)
    })
  )

  it.effect('renames and deletes in the list, and shows the list as it is after', () =>
    Effect.gen(function* () {
      const kept = yield* Kept
      const play = yield* HtmlPlay.make(Projects, {})
      const menuOpeners = play.expect(Locator.attr('data-menu-context'))
      yield* play.keydown(linkTo(night), 'F2')
      // Its name typed over, the row opens no menu at a right click or a long press: the field has the browser's own.
      yield* menuOpeners.toHaveCount(1)
      yield* play.type(nameField, 'Night ride')
      yield* play.submit(nameField)
      yield* menuOpeners.toHaveCount(2)
      expect(yield* names).toEqual(['Night ride', sketch.name])
      yield* play.expect(linkTo({ ...night, name: 'Night ride' })).toBeFocused()
      yield* play.fire(linkTo(sketch), 'contextmenu', { x: 10, y: 10, pointerType: 'mouse' })
      yield* play.click(HtmlLocator.role('menuitem', { name: 'Delete…' }))
      yield* play.click(HtmlLocator.role('button', { name: 'Delete' }))
      expect(yield* names).toEqual(['Night ride'])
      expect(yield* Ref.get(kept.erased)).toEqual([sketch.id])
      yield* play.expect(HtmlLocator.role('listitem')).toHaveCount(1)
    })
  )

  it.effect('says what the storage refused, and shows the list as it kept it', () =>
    Effect.gen(function* () {
      const kept = yield* Kept
      const play = yield* HtmlPlay.make(Projects, {})
      yield* Ref.set(kept.refusing, true)
      yield* play.keydown(linkTo(night), 'F2')
      yield* play.type(nameField, 'Night ride')
      yield* play.submit(nameField)
      yield* play.expect(alarm).toHaveText("The project wasn't renamed: this browser's storage refused it.")
      yield* play.expect(linkTo(night)).toExist()
    })
  )

  it.effect('reads the list again as the page comes back into sight', () =>
    Effect.gen(function* () {
      const kept = yield* Kept
      const play = yield* HtmlPlay.make(Projects, {})
      // Another tab deletes one meanwhile.
      yield* Ref.update(
        kept.listed,
        Array.filter((project) => project.id !== night.id)
      )
      yield* TestHost.setVisible(false)
      yield* TestHost.setVisible(true)
      yield* play.expect(HtmlLocator.role('listitem')).toHaveCount(1)
    })
  )
})
