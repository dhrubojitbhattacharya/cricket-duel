import type { RulesConfig } from './types'

/** Defaults follow SPEC v1.1 and the OPEN_QUESTIONS.md defaults. See docs/NOTES.md for the rest. */
export const DEFAULT_RULES: RulesConfig = {
  overs: 5,
  ballsPerOver: 6,
  maxWickets: 10,
  flatModCap: 8,
  momentumMax: 8,
  baseThresholdMode: 'card',
  flatBaseThreshold: 6,
  edgeWithoutReview: 'out',
  shortHand: 'drawUntilEnough',
  comboLimit: 'perPlayer',
  carryCombosAcrossInnings: false,
  chaseEndsImmediately: true,
  startingMomentum: 0,
  allowEvents: true,
}
