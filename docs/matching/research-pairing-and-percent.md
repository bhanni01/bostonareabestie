# Pairing and the match percent

Research for the second half of matching: we already have a score from 0 to 1 for every pair, so how do we turn those scores into intros, keep it fair week after week, show a percent that feels honest, and where should the code run. Sized for today: about 30 verified signups, which means 30 x 29 / 2 = 435 pairs. Free tiers only.

Fields referenced below come from `SignupData` in `src/lib/signup-schema.ts`: `hangSize` (`one_on_one`, `small_group`, `either`), `socialBattery`, `availability`, `bestieTypes`, `interests`, `ageMin`/`ageMax`, `lifeStage` + `openToOtherStages`, `gender`, `neighborhood`/`travel`.

## Recommendation in one screen

1. **Algorithm:** split people by `hangSize`, build small groups first, then pair everyone else with a "fewest options goes first" greedy pass followed by a swap pass. Pure TypeScript, about 150 lines, no new dependency. Skip stable roommates. Skip top-k menus for now.
2. **Fairness:** every round, sort by how many compatible people someone has (scarcity), plus a bump for anyone left out last round. Store every pair ever introduced and never repeat it. One round per week.
3. **Percent:** map the raw score to a percent with fixed constants calibrated once on the real 435 pairs, so a sendable match shows 60 to 97. Never show 100, never show under 60. Always show 2 or 3 concrete reasons next to the number.
4. **Where:** a pure module (`src/lib/matching/`) tested with Vitest, run by the owner from a local script with a dry run and a manual review step. Move it into the daily Vercel cron later, once the output has been trusted for a few weeks.

## 1. From pairwise scores to intros

### The options

| Method | What it optimizes | Fit for 30 people |
|---|---|---|
| Greedy (best pair first) | Each step takes the highest score left | Fast, easy to explain. Can strand someone: if A's only good match gets taken early by a higher pair, A gets nothing |
| Greedy, scarcity first + swap pass | Serves the hardest-to-match person first, then tries swapping partners between any two pairs if the total goes up | Fixes most of plain greedy's stranding. Near optimal at this size. What I recommend |
| Max weight matching (Edmonds blossom) | Highest possible total score across all pairs. With "max cardinality" on, it first matches the most people possible, then picks the highest total among those | Exact. Runs in O(n^3), so 30^3 = 27,000 steps, nothing. But it needs either a dependency or a vendored port of about 500 lines |
| Stable roommates (Irving 1985) | No two people who both prefer each other over their assigned partners | Wrong tool here, see below |
| Top-k suggestions (show 3, let them pick) | User choice | Adds a reply round and a mutual-yes step. With 30 people, most picks pile onto the same few popular profiles |

**Why not stable roommates.** "Stable" matters when people can walk away and pair up on their own, like in a market. Here nobody sees the other profiles, so a "blocking pair" can't act on it. Worse, it often has no answer at all. Any odd-sized group has no stable matching ([Pittel and Irving](https://www.dcs.gla.ac.uk/~pat/jchoco/roommates/papers/pittelIrving.pdf)), and even-sized random groups fail often too: the chance a stable matching exists tends to at most about 82% as groups grow, and a 2026 preprint argues it falls toward zero ([arXiv 2601.07612](https://arxiv.org/html/2601.07612v1)). Hinge does use a modified Gale-Shapley ("stable roommate" variant) for its daily Most Compatible pick ([TechCrunch](https://techcrunch.com/?p=1668547), [The Hustle](https://thehustle.co/hinge-machine-learning-algorithm)), but Hinge is suggesting one profile per day to millions of people, not committing everyone to one intro per week.

**Why not blossom right now.** It is the textbook answer and I'd switch to it past about 100 people. NetworkX documents it as O(n^3) with a "max cardinality" flag that does exactly what we want ([NetworkX docs](https://networkx.org/documentation/networkx-2.4/reference/algorithms/generated/networkx.algorithms.matching.max_weight_matching.html)). JavaScript ports exist (`edmonds-blossom` on npm, last published 2015, and `@graph-algorithm/maximum-matching`), both adapted from Joris van Rantwijk's Python code ([edmonds-blossom](https://socket.dev/npm/package/edmonds-blossom), [maximum-matching](https://github.com/graph-algorithm/maximum-matching)). The repo rule is no new dependency without a reason, and at 30 people the greedy + swap result will match it or come within a point or two. Keep blossom as a test oracle instead: a Vitest case can brute-force the exact best matching for 10 or 12 random people (10 people have only 945 possible perfect pairings) and check greedy + swap gets within, say, 3% of it.

### The pairing pass, concretely

Only pairs that pass every hard filter and score at least a floor (start with 0.35, tune after looking at real data) count as edges.

1. For each person, count edges = their "options".
2. Sort people by priority: anyone unmatched last round first, then fewest options, then newest signup last (ties are rare).
3. Take the top person, give them their best unused partner, remove both. Repeat.
4. Swap pass: for every two pairs (A-B, C-D), check whether A-C + B-D or A-D + B-C beats A-B + C-D, and both new pairs are edges. If yes, swap. Repeat until nothing improves. With 15 pairs that is 105 pair-of-pairs checks per sweep, a few sweeps at most.
5. Anyone left with zero edges this round gets nothing and a "we're still looking" text, and jumps to the front next week.

### Odd counts

With 31 people, one person is left over after pairing. In order of preference:

1. If the leftover is `either` or `small_group`, add them to the pair (or group) where they raise the lowest pairwise score the least, as long as every new pair passes the hard filters and both existing members are not `one_on_one`. A pair becomes a trio.
2. Otherwise they sit out one round with top priority next week, and get a short honest text.

Never fake a match below the floor to cover an odd count.

### Small groups (3 to 5)

Treat `hangSize` as a routing rule, not just a similarity term:

- `one_on_one`: pairs only.
- `small_group`: groups only.
- `either`: flexible filler, used for groups first if a group is short, otherwise paired.

Build groups before pairs, because groups are harder to fill.

1. Pool = all `small_group` people, plus `either` people as backup.
2. Seed a group with the `small_group` person who has the fewest options.
3. Add the candidate that keeps the group's **lowest** pairwise score highest (max-min), not the average. One bad pair ruins a table of four. Every pair in the group must be an edge, so the group is a clique in the compatibility graph.
4. Stop at 4. Go to 5 only if a leftover would otherwise be dropped. Close at 3 if no candidate keeps the minimum above the floor.
5. Require at least one shared `availability` slot for the whole group. Five people with no common free time is a group chat that dies.
6. Group score = the lowest pairwise score (for the go/no-go) and the mean (for the percent shown).

Timeleft runs tables of six (sometimes four) and balances gender, introverts vs extroverts, language and an age gap of about 5 to 7 years ([Timeleft blog](https://timeleft.com/post/timeleft-algorithm-the-maestro-of-your-dinners/), [Timeleft help](https://help.timeleft.com/hc/en-150/articles/21421681409436-How-Timeleft-Works)). The useful idea to borrow: `socialBattery` should be mixed a little in a group (one `high` keeps the conversation going), while for 1:1 pairs similar is better. That means a group-only tweak, not a change to the pair score.

Illustration with made-up numbers: if 30 people split into 6 `one_on_one`, 8 `small_group`, 16 `either`, you'd expect 2 groups of 4 from the `small_group` people, then pair 22 people into 11 pairs. That is 30 people covered by 13 intros.

## 2. Fairness, repeats, rounds and feedback

**Nobody gets zero by accident.** Scarcity-first ordering is the main fix. Also report every round, before sending: how many people got nothing and why (no edges at all vs edges all taken). If someone has zero edges week after week, that is a filter problem (age range too narrow, stage closed), and the owner can nudge them to widen it. That is a better fix than lowering the floor for everyone.

**Never repeat a pair.** Keep a `match_history` table with one row per intro: `round_id`, `person_a`, `person_b` stored as (smaller id, larger id) so the pair is unique, plus a `group_id` for groups. Before each round, remove any edge with a history row. For groups, write every pair inside the group to history too, so two people from last month's table don't get a 1:1 "new" intro.

**Pool shrink.** With 30 people and no repeats, each person has at most 29 possible partners, and filters cut that to maybe 8 to 15. At one intro a week, the scarcest people run out in 2 to 3 months. Plan for it: after someone has used up their edges, they get a group invite instead, and growth in signups becomes the real fix.

**Rounds.** Weekly, same day each week. Monday morning works: people plan the week. Batch, don't stream: running everyone at once is what lets scarcity ordering work. A person who signs up on Tuesday waits for next Monday.

**Feedback loop.** Two or three days after an intro, send two questions:

1. "did you two meet up? y / n / planning to"
2. If yes: "want to hang again? 1 to 5"

How to use it:

- Rating 1 or 2 from either side: block that pair forever (already covered by history, but also flag it). Timeleft does the same: a 1 or 2 means you are never seated together again, and a mutual 4 or 5 unlocks chat ([Timeleft after-dinner feedback](https://help.timeleft.com/hc/en-150/articles/15095611119900-After-Dinner-Feedback)).
- "Didn't meet" is the most useful signal early. If most no-meets share no `availability` slot or live far apart, raise those weights.
- 222 also asks people to rate companions and says matching gets better after several events ([TechCrunch on 222](https://techcrunch.com/2022/11/14/2440702/), [Business Insider NL](https://businessinsider.nl/a-friendship-app-connected-me-with-five-strangers-we-actually-hit-it-off/)).

Be realistic about the numbers: 13 to 15 intros a week gives about 60 rated intros after a month. That is enough to spot one big effect (say, "pairs with no shared availability met 20% of the time vs 60%"), not enough to fit weights by machine. Change weights by hand, one at a time, and write down why. Revisit with a simple logistic regression after a few hundred intros.

## 3. The match percent

### What others do

- **OkCupid** is the only big app that has said in public how its percent works. Each person answers questions, says which answers they'd accept, and rates importance on a steep scale: irrelevant 0, a little 1, somewhat 10, very 50, mandatory 250. Each side gets a satisfaction score (points earned over points possible), and the two are combined with a geometric mean so the match has to be mutual: two people who each satisfy the other 50% beat a 0% and 100% pair ([Plus Magazine](https://plus.maths.org/content/looking-love), [Christian Rudder's TED-Ed talk transcript](https://amara.org/en/videos/8bxZQsHqDDm0/en/66656/)). Rudder also described subtracting a margin of error when two people share few questions, so a 100% on 3 questions doesn't look like a 100% on 300. One side effect of the method: Plus Magazine's worked example shows the percent climbing from 94 to 96 to 97 as more questions are answered, so percents run high.
- **Bumble BFF** does not publish its matching logic, and the 2025 relaunch (built on Geneva) focuses on groups and shows no percent ([TechCrunch](https://techcrunch.com/2025/09/18/bumble-bffs-revamped-app-is-here-focusing-on-friend-groups-and-community-building/), [Global Dating Insights](https://www.globaldatinginsights.com/news/bumble-new-bff-feature-lets-users-find-real-friends/)).
- **Timeleft** shows no per-person percent. It markets a group-level claim: "96% of our dining groups consider themselves compatible" (self-reported) ([Paperjam](https://en.paperjam.lu/article/meet-five-likeminded-strangers)).
- **222** shows no score and no choice: the algorithm picks and you show up ([Fast Company](https://www.fastcompany.com/91356813/222-aims-to-end-loneliness-by-engineering-chance)).
- **Meetup-style apps** match on shared topics and show the shared topics, not a number.

So the friend apps mostly skip the number. Only OkCupid uses one, and theirs feels high on purpose. Since an intro text with a number is part of the Boston Area Bestie hook, show one, but always with the reasons beside it.

### How to map the score

The raw score after hard filters will probably bunch up in a narrow band, say 0.35 to 0.75, because the weighted similarity of two random people rarely hits 1. "47% match" reads as an insult even if it is your best pair that week. Options:

| Option | Shows | Problem |
|---|---|---|
| Raw x 100 | 47% | Honest but feels bad, and the number has no real-world meaning anyway |
| Percentile among this week's pairs | 90% | Changes week to week for the same pair, and the top pair always reads 99% even in a weak week |
| Tiers only ("great match", "solid match") | words | Safe, but loses the hook of a number |
| **Fixed affine map with floor and cap** | 60 to 97 | Recommended |

Recommended formula:

```
pct = round( 60 + 37 * (s - floor) / (p95 - floor) ), clamped to 60..97
```

- `floor` = the send floor (start at 0.35). Anything below it is never sent, so the shown percent never goes below 60.
- `p95` = the 95th percentile raw score across the real 435 pairs, measured once.
- Cap at 97. 100% invites "what does 100% even mean", and no two strangers are a 100.
- **Freeze the two constants** in code and revisit at most every few months. The same pair should get the same number every week, and a new signup shouldn't shift everyone else's percent.
- For groups, show the mean pairwise score through the same map. Gate the group on the minimum, show the mean.

To make it honest, the reasons carry the weight, not the number. Generate 2 or 3 from the parts that actually scored: "you both picked weekend mornings", "both into bouldering and thrifting", "both looking for a gym buddy". If the reasons are thin, the percent should be low, and the text should say so plainly ("you two overlap on fewer things, but your schedules line up perfectly").

Two lessons from OkCupid worth copying:

1. **Mutual.** If any part of the score is one-sided (age range is: A might fit B's range while B is at the edge of A's), combine the two directions with a geometric mean, sqrt(s_ab x s_ba), not an average.
2. **Shrink thin overlaps.** `interests` is free text, minimum 3. Two people with 3 interests each and 1 in common have a Jaccard overlap of 0.2 on a tiny sample, and a single typo match can swing it. Pull interest similarity toward the group average when either list is short, the same idea as Rudder's margin of error.

## 4. Where it should run

The compute is tiny. 435 pairs, each a few dozen comparisons, is well under a millisecond in Node. Matching 30 people takes less time than the Supabase query that loads them. So pick by how easy it is to test, review and fix, not by speed.

| Place | Good | Bad |
|---|---|---|
| SQL function in Supabase | Data stays in the database; scoring could be a view | Greedy + swap and group building in PL/pgSQL are painful to write and test. Free-text interest cleanup already lives in TypeScript (`src/lib/text.ts`), so the scoring would be written twice |
| Vercel cron | Already have one (`/api/cron/keepalive`, daily at 09:00 UTC in `vercel.json`). 300 s function limit on Hobby is plenty ([Vercel limits](https://vercel.com/docs/functions/limitations)) | Hobby crons can only run once a day and fire anywhere in the scheduled hour ([Vercel cron pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing)). Fine for weekly (check "is it Monday" inside), but it would send intros with nobody looking |
| **TypeScript module + local script** | Pure functions, Vitest tests, same validators and types as signup. Owner runs a dry run, reads the list, then sends | Owner has to run it by hand each week |

**Recommendation:** write the scoring, pairing and group building as pure functions in `src/lib/matching/` (no `server-only`, no I/O), with tests in `tests/`. Add a small script that loads verified signups (`email_verified_at is not null`) with the service key, runs the round, prints the proposed intros with scores and reasons, and writes them to a `match_rounds` / `match_history` table only when run with `--commit`. Sending stays a separate step.

Once a month of rounds has gone out with no hand edits, move the same functions behind the existing daily cron (or a second one), acting only on Mondays and only if no round exists for that week. Nothing in the module changes, only who calls it. At 30 people a human reading 13 intros before they go out is the best quality control available, and it takes 5 minutes.

## Open questions for the owner

- What send floor feels right after looking at the real score spread? Start at 0.35, print the histogram of all 435 pairs first.
- Should `either` people be pulled into groups by default, or only when a group is short? I'd say only when short, at first.
- One intro per person per week, or allow a person in a group and a pair the same week? I'd say one, to keep the texts readable and the pool lasting longer.
