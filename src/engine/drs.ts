// SPEC 5: DRS, only on a Wicket Roll of 3 or 4.
import type { DrsMomentum } from './momentum'

/** Lowest d6 face on which each side's review succeeds, by momentum difference (batter - bowler). */
export function drsWindow(diff: number): { batterSurvivesOn: number; bowlerWicketOn: number } {
  if (diff >= 4) return { batterSurvivesOn: 2, bowlerWicketOn: 6 }
  if (diff >= 2) return { batterSurvivesOn: 3, bowlerWicketOn: 5 }
  if (diff >= -1) return { batterSurvivesOn: 3, bowlerWicketOn: 4 }
  if (diff >= -3) return { batterSurvivesOn: 4, bowlerWicketOn: 3 }
  return { batterSurvivesOn: 5, bowlerWicketOn: 2 }
}

export interface DrsResult {
  out: boolean
  momentum: DrsMomentum
  /** Whether the review changed the on-field call. */
  overturned: boolean
}

/**
 * Resolve an edge. `edgeWithoutReview` is the call nobody reviews (not in the spec, see NOTES N3).
 * `roll` is a d6, only read when at least one side reviews.
 */
export function resolveEdge(
  batterReviews: boolean,
  bowlerReviews: boolean,
  diff: number,
  roll: number,
  edgeWithoutReview: 'out' | 'notOut',
): DrsResult {
  const onField = edgeWithoutReview === 'out'
  if (batterReviews && bowlerReviews) {
    // Both tokens spent, one flat d6, no momentum change.
    const out = roll >= 4
    return { out, momentum: 'both', overturned: out !== onField }
  }
  const w = drsWindow(diff)
  if (batterReviews) {
    const survived = roll >= w.batterSurvivesOn
    return { out: !survived, momentum: survived ? 'batterSurvived' : 'batterFailed', overturned: survived === onField }
  }
  if (bowlerReviews) {
    const out = roll >= w.bowlerWicketOn
    return { out, momentum: out ? 'bowlerConverted' : 'bowlerFailed', overturned: out !== onField }
  }
  return { out: onField, momentum: null, overturned: false }
}
