# Matching algorithm (v1)

The pick from three research reports in this folder:
`research-filters-and-scoring.md`, `research-interests-and-text.md`, `research-pairing-and-percent.md`.
Where they disagreed, the choice and the reason are noted.

## 1. Who is in the pool

Verified signups only (`email_verified_at is not null`), read from `signups_with_age`.
People who picked "not in boston yet" sit out until they move.

## 2. Hard filters (both people must pass, or the pair is never introduced)

| # | Filter | Rule |
|---|---|---|
| F1 | gender | each person's `meet` includes the other's `gender` (`everyone` takes all) |
| F2 | age | each person's age sits inside the other's `ageMin`..`ageMax` |
| F3 | life stage | same stage passes; different stages pass only if both said `openToOtherStages` |
| F4 | geography | distance tier vs each person's `travel`; the stricter person decides (table in the filters report) |
| F5 | time | at least one shared `availability` slot, or `varies` on either side |

"elsewhere in greater boston" people with `travel` = neighborhood or transit go to a manual review list.

## 3. Score (0 to 1, weights sum to 100)

| Field | Weight | Similarity |
|---|---|---|
| interests | 22 | IDF-weighted Ochiai (below) |
| availability | 15 | shared slots / shorter list; `varies` scores 0.75 |
| proximity | 15 | same 1, adjacent 0.75, same T line 0.5, T transfer 0.25, elsewhere 0.2 |
| bestie types | 14 | plain Ochiai: shared / sqrt(lenA * lenB) |
| age closeness | 10 | max(0, 1 - gap/10) |
| social battery | 8 | low/middle/high: same 1, one apart 0.5, two apart 0 |
| hang size | 5 | same 1, `either` vs anything 0.75, one_on_one vs small_group 0.25 |
| life stage | 4 | same 1, different 0.5 |
| tenure | 4 | 1 - steps apart / 4 |
| lifeNow | 3 | 1 if any shared event, 0.5 if either is empty, else 0 |

Interests: `sum of w(i) over shared items / sqrt(S(A) * S(B))`, `w(i) = ln(1 + N / df(i))`,
N = pool size, df = how many people list the item, S = sum of w over a person's items that at least
2 people list. Free-typed interests go through a match key (lowercase, NFKC, no emoji or punctuation)
and a hand-kept alias table first.

Choices between reports:
- Interests use IDF Ochiai, not `1 - 0.5^shared`: a shared "pottery" should count more than a shared
  "brunch", and Ochiai is fair to someone who picked 3 vs someone who picked 20.
- `saturday` and `icebreaker` get weight 0 at this size. The 4 points went to interests. Saturday text
  only helps the owner review intros. Revisit past about 100 people.
- Pronouns, emailKind, travel: weight 0 (travel is already used by F4).

## 4. Percent shown to people

`pct = clamp(60 + 37 * (s - 0.35) / (p95 - 0.35), 60, 97)`, where `s` is the score and `p95` is the
95th percentile of all real pair scores in the first run. Freeze both constants so a pair keeps its
number. Pairs below 0.35 are never sent. Never show 100. Always show 2 or 3 reasons next to the number.

## 5. Making the intros (weekly, Monday)

1. Groups first, for `small_group` (plus `either` as filler): start with the hardest-to-match person,
   add whoever keeps the group's lowest pair score highest, 3 to 5 people, every pair passes the filters,
   one shared time slot.
2. Pairs for `one_on_one` and leftover `either`: greedy, ordered by (sat out last round, fewest compatible
   people), then a swap pass that trades partners when the total score goes up.
3. Odd person out joins a pair that accepts groups, or sits out with top priority next week.
4. Never repeat a pair (`match_history`, every pair inside a group counts).

## 6. Reasons ("why you matched")

Built from what scored: a shared life event first, then the rarest shared interests, then a shared
bestie type. Templates in `src/content/`. Never quote someone's `saturday` answer to a match (the
privacy policy doesn't say it is shared).

## 7. Feedback

Two or three days after an intro: "did you meet?" and "hang again, 1 to 5". A 1 or 2 blocks that pair
for good. Tune weights by hand from these answers; fitting them by machine needs a few hundred ratings.

## 8. Where it runs

Pure functions in `src/lib/matching/` with Vitest tests, run by the owner from a local script that prints
the proposed intros with scores and reasons, and writes to Supabase only with `--commit`. Sending is a
separate step. Move it behind the daily cron once a month of rounds went out without hand edits.
New tables: `match_rounds`, `match_history` (pair, round, score, percent, reasons), `match_feedback`.
