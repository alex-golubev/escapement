import { describe, it } from '@effect/vitest'
import { Effect } from 'effect'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'
import { NotOpened } from '../../src/pages/not-opened'
import { listUnavailable } from '../../src/projects/projects'

const address = 'http://localhost/project/night'
const projects = HtmlLocator.role('link', { name: 'Projects' })

describe('NotOpened', () => {
  it.effect('says this browser keeps no such project, and leads to the list', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(NotOpened, { reason: 'NotInBrowser', address })
      s.expect(Locator.text('Not in this browser', { exact: true }))
        .toExist()
        .expect(Locator.text("Its address names a project this browser doesn't keep."))
        .toExist()
        .expect(projects)
        .toHaveAttribute('href', '/')
        .expect(HtmlLocator.role('alert'))
        .toBeAbsent()
    })
  )

  it.effect("says the list didn't answer, and reloads by going to the address again", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(NotOpened, { reason: 'ListUnavailable', address })
      s.expect(Locator.text("Didn't open", { exact: true }))
        .toExist()
        .expect(HtmlLocator.role('alert'))
        .toHaveText(listUnavailable)
        .expect(HtmlLocator.role('link', { name: 'Reload' }))
        .toHaveAttribute('href', address)
        .expect(projects)
        .toHaveAttribute('href', '/')
    })
  )
})
