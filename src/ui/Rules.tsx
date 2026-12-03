export function Rules() {
  return (
    <div className="panel rules">
      <h2>How to play</h2>
      <ol>
        <li><b>Each over</b> both players draw 10 cards (mulligan up to twice if you don't like them) and place 6 shots or deliveries face down, one per ball.</li>
        <li>The <b>bowler declares</b> a bowling type (Pace/Spin) and a field (Ring/Split/Spread). Deliveries of the other type are a mismatch: +3 to the batter's roll and -1 bowler momentum, unless the bowler spends the once-per-over convert token.</li>
        <li>The <b>batter reacts</b> with an intent: Anchor (roll -2, wicket threshold -2) or Attack (roll +2, threshold +1).</li>
        <li><b>Each ball</b>: both cards are revealed, a d20 is rolled, then Events may be played (bowler first, one each per over). Modifiers from cards, intent, field, momentum and events are added (capped at ±8).</li>
        <li>If the modified roll is at or below the <b>wicket threshold</b> there's a wicket roll (d6: 1-2 safe, 3-4 edge, 5-6 out). On an edge either player may use their one DRS review per innings. Otherwise runs come from how far the roll clears the threshold (+3 for 1 run up to +14 for a six).</li>
        <li><b>Momentum</b>: boundaries, wickets and dots shift it. A 2-3 point lead gives ±2 to the batter's roll, 4+ gives Advantage or Disadvantage.</li>
        <li>After 5 overs the players swap. The chase ends as soon as the target is passed.</li>
      </ol>
      <p className="muted small">Tap or hover any number in a ball's breakdown to see where it came from.</p>
    </div>
  )
}
