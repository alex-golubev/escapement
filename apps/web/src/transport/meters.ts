import { Array, Effect, Layer, Number, Option, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { setFlag, setStyleVar, setText } from '../components/frame-writes'
import { meterPosition, peakChars, peakText } from '../components/levels'
import { coreAtom } from '../queries/core-atom'
import { Frames, frameMount } from '../components/frames'
import { masterMeter, sides } from '../components/meter-board'
import { EngineHost, Measuring } from '../services/engine-host'
import { logged } from '../components/logged'

/** Measuring the DSP load switched off, or on again. */
export class SwitchMeasuring extends Command.Service<SwitchMeasuring>()('transport/SwitchMeasuring', {}) {
  static readonly layer = this.toLayer(Effect.map(EngineHost, (host) => () => logged(host.toggleMeasuring)))
}

/** The master's lamps put out. */
export class PutOutLamps extends Command.Service<PutOutLamps>()('transport/PutOutLamps', {}) {
  static readonly layer = this.toLayer(Effect.map(Frames, (frames) => () => logged(frames.putOut(masterMeter))))
}

/** Of a block's time, what the longest block may take before the sound is near breaking. */
const nearBreaking = 0.9

/** The engine's load in its last burst measured, while it is measured. */
export const DrawLoad = frameMount('DrawLoad', (meter) => {
  const fill = meter.querySelector<HTMLElement>('.dsp-load__fill')
  const value = meter.querySelector<HTMLElement>('.dsp-load__value')
  return ({ frame }) => {
    const load = Option.fromUndefinedOr(frame?.dspLoad)
    const share = Option.getOrElse(
      Option.map(load, (measured) => measured.share),
      () => 0
    )
    setStyleVar(fill, '--share', Number.clamp(share, { minimum: 0, maximum: 1 }).toFixed(3))
    setText(value, Option.match(load, { onNone: () => '—', onSome: () => `${(share * 100).toFixed(1)}%` }))
    setFlag(
      meter,
      'data-alarm',
      Option.exists(load, ({ longest, broke }) => longest > nearBreaking || broke)
    )
  }
})

/** Segments of a side lit by the level, in equal steps of the meter's scale: five green, then two yellow. */
const levelSegments = 7

/** How far back the number looks for the loudest peak, in ms. */
const peakHoldMs = 2000

/** Of a side's segments, how many its level lights: none at the floor, all at full scale. */
export const litSegments = (peak: number) => Math.ceil(meterPosition(peak) * levelSegments)

/** The engine's output: segments and a latched lamp a side, and the last 2 s' loudest peak. */
export const DrawMaster = frameMount('DrawMaster', (master) => {
  const rows = master.querySelectorAll<HTMLElement>('.master__side')
  const shown = sides.map((side) => ({
    side,
    segments: Array.fromIterable(rows[side]?.querySelectorAll<HTMLElement>('.master__segment') ?? []),
    lamp: rows[side]?.querySelector<HTMLElement>('.master__lamp') ?? null
  }))
  const peak = master.querySelector<HTMLElement>('.master__peak')
  const held: { peaks: ReadonlyArray<{ readonly peak: number; readonly at: number }> } = { peaks: [] }
  return ({ frame, board, time }) => {
    shown.forEach(({ side, segments, lamp }) => {
      const lit = litSegments(board.level(masterMeter, side))
      segments.forEach((segment, i) => setFlag(segment, 'data-on', i < lit))
      setFlag(lamp, 'data-lit', board.lit(masterMeter, side))
    })
    const loudest = Math.max(board.level(masterMeter, 0), board.level(masterMeter, 1))
    // The last two seconds' peaks no later one tops, loudest first; with no frame, no engine and none.
    held.peaks = [
      ...held.peaks.filter(({ peak, at }) => frame !== undefined && time - at < peakHoldMs && peak > loudest),
      { peak: loudest, at: time }
    ]
    setText(peak, peakText(held.peaks[0]?.peak ?? 0))
  }
})

const loadHints: Record<Measuring, string> = {
  on: "DSP load: the share of each block's time this tab's sound engine takes, measured a tenth of every second; red once a block took 90% of it or the sound broke. Click to stop measuring",
  waiting: 'DSP load: measured while it plays and the page is in sight. Click to stop measuring',
  off: 'DSP load: not measured. Click to measure it: a thread keeps a core busy a tenth of every second while it plays',
  'few-cores': 'DSP load: not measured on 4 cores or fewer, where its clock would take a core from the sound'
}

/** The engine's load in its last burst measured; a click switches measuring. */
export const LoadMeter = <M>(h: Html.H<M>, meter: { readonly measuring: Measuring; readonly clicked: M }) =>
  h.button
    .class('dsp-load')
    .attrs({
      type: 'button',
      'aria-label': 'DSP load',
      'aria-pressed': `${meter.measuring === 'on' || meter.measuring === 'waiting'}` as const,
      'data-hint': loadHints[meter.measuring]
    })
    .disabled(meter.measuring === 'few-cores')
    .on('click', meter.clicked)
    .onMount(DrawLoad())
    .children(
      h.span.class('dsp-load__name').children('DSP LOAD:'),
      h.span.class('dsp-load__bar').children(h.span.class('dsp-load__fill')),
      h.span.class('dsp-load__value').children('—')
    )

/** The engine's output, left over right; a click puts out both lamps. */
export const MasterMeter = <M>(h: Html.H<M>, clicked: M) =>
  h.button
    .class('field field--readout master')
    .attrs({
      type: 'button',
      'aria-label': 'Master level',
      'data-hint':
        "Master: the engine's output, left over right. The red lamp latches on a peak over full scale; click to put both out. The number is the loudest peak of the last two seconds"
    })
    .on('click', clicked)
    .onMount(DrawMaster())
    .children(
      h.span.class('field__name').children('MASTER'),
      h.span
        .class('master__sides')
        .children(
          ...sides.map(() =>
            h.span
              .class('master__side')
              .children(
                ...Array.makeBy(levelSegments, () => h.span.class('master__segment')),
                h.span.class('master__lamp')
              )
          )
        ),
      h.span
        .class('field__name master__peak')
        .style({ '--chars': String(peakChars) })
        .children('−∞ dB')
    )

export const MetersMessage = UiSchema.TaggedEnum({
  ChangedMeasuring: { measuring: Measuring },
  ClickedLoad: {},
  ClickedMaster: {}
})

/** The engine's load and the master's level, drawn every frame. */
export const MetersNoDeps = Html.component({
  name: 'Meters',
  model: Schema.Struct({ measuring: Measuring }),
  message: MetersMessage
}).make({
  init: () => ({ measuring: 'off' }),
  update: {
    ChangedMeasuring: ($, { measuring }) => $.evolve({ measuring }),
    ClickedLoad: ($) => $.run(SwitchMeasuring.make()),
    ClickedMaster: ($) => $.run(PutOutLamps.make())
  },
  view: (h, { measuring }) =>
    h.div
      .class('transport__meters')
      .children(
        LoadMeter(h, { measuring, clicked: MetersMessage.ClickedLoad() }),
        MasterMeter(h, MetersMessage.ClickedMaster())
      ),
  subscriptions: () => [
    coreAtom(
      'measuring',
      EngineHost,
      (host) => host.measuring,
      (measuring) => MetersMessage.ChangedMeasuring({ measuring })
    )
  ]
})

export const Meters = MetersNoDeps.pipe(Component.provide(Layer.mergeAll(SwitchMeasuring.layer, PutOutLamps.layer)))
