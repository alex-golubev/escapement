import { Volume } from "@escapement/core"

export const faderStep = 0.005

/** The original level is between two steps, so the closest one stands for it. */
const originalLevelPosition = 0.795

/** A cubic curve from silence at 0 to +6 dB at 1. Most of its travel is near the original level. */
export const volumeAt = (position: number): Volume =>
  Volume.make(Math.abs(position - originalLevelPosition) < faderStep / 2 ? 1 : 2 * position ** 3)

export const positionOf = (volume: Volume): number => Math.cbrt(volume / 2)

const decibels = new Intl.NumberFormat("en", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "exceptZero"
})

export const formatVolume = (volume: Volume): string => `${decibels.format(20 * Math.log10(volume))} dB`
