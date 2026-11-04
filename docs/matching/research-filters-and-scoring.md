# Matching: hard filters and the weighted score

Research note, not code. It proposes how to turn two verified rows of `signups_with_age` into a
match percentage. Field names follow `SignupData` in `src/lib/signup-schema.ts`; option values
follow `src/content/signup.ts` and `src/content/landing.ts`.

The model has two stages:

1. **Hard filters.** Five yes/no checks. If any one fails, the pair is never introduced and gets
   no score. Every check is mutual: A must accept B and B must accept A.
2. **Weighted score.** Eleven per-field similarities, each between 0 and 1, multiplied by weights
   that sum to 100. The sum is the match percentage.

Before either stage, the obvious exclusions apply: both people have `email_verified_at is not
null`, they are different people, and they have not been introduced before.

---

## 1. Hard filters

### F1. Gender and `meet`, both ways

Map `meet` to the set of genders it accepts:

| meet | accepts gender |
|---|---|
| `women` | `woman` |
| `men` | `man` |
| `nonbinary` | `nonbinary` |
| `everyone` | `woman`, `man`, `nonbinary` |

Pass if `accepts(A.meet)` contains `B.gender` **and** `accepts(B.meet)` contains `A.gender`.

Example: Maya (woman, meet women) and Jordan (man, meet everyone). Jordan accepts Maya, Maya does
not accept Jordan. Fail. The FAQ promises "we only introduce you to people who'd pick you too",
so this can never be softened.

### F2. Age range, both ways

Pass if `A.ageMin <= B.age <= A.ageMax` **and** `B.ageMin <= A.age <= B.ageMax`. Both ends are
inclusive. `age` comes from the view, computed on the day the matcher runs, so someone can drop
out of a range on their birthday. That is correct behavior.

No stretch margin. The chat says "intros are always mutual, so they'll pick you too" right before
the age question, so a 33-year-old shown to someone who asked for 24-32 breaks a promise.

### F3. Life stage openness, both ways

- Same `lifeStage`: pass, whatever `openToOtherStages` says.
- Different `lifeStage`: pass only if `A.openToOtherStages` **and** `B.openToOtherStages`.

The "no" answer reads "i'd rather meet people like me", so one person saying no blocks the pair
even when the other is open.

`emailKind` plays no part here. It already fed `lifeStage` at signup (work emails are inferred as
professional, school emails ask), so using it again would double count.

### F4. Geography, given `travel`

First give every pair a distance tier `d` from the neighborhood table in section 2:

| d | meaning |
|---|---|
| 0 | same neighborhood |
| 1 | adjacent (walk, bike, or one short ride) |
| 2 | not adjacent, but on a shared rapid-transit line or two hops apart |
| 3 | both on the T, but needs a transfer |
| X | at least one side is "elsewhere in greater boston" (location unknown) |

Each `travel` answer accepts a set of tiers:

| travel | accepts |
|---|---|
| `neighborhood` ("my neighborhood only") | d = 0 or 1 |
| `transit` ("anywhere on the T") | d = 0, 1, 2, 3 |
| `anywhere` ("anywhere, i'll uber") | d = 0, 1, 2, 3, X |

Pass if A's travel accepts the pair's tier **and** B's travel accepts it. The stricter person
decides.

Why `neighborhood` accepts adjacent: with about 30 people across 14 named neighborhoods, most
neighborhoods have one or two members. "Same neighborhood only" would leave nearly every
neighborhood-only person with zero candidates. Somerville to Cambridge is still a 15 minute walk.

Special cases:

- **"not in boston yet"**: excluded from matching entirely. The bot told them "i'll hold your
  spot". Match them once they update their neighborhood.
- **"elsewhere in greater boston"**: tier X with everyone, including another "elsewhere" person
  (Quincy and Lexington are both "elsewhere"). So only `anywhere` people pair with them. If an
  "elsewhere" person chose `neighborhood` or `transit`, they can match nobody automatically. Put
  them on a manual review list and ask for their town.

### F5. At least one shared free time

Pass if `A.availability` and `B.availability` share at least one slot, or either list contains
`varies`.

This is a fifth dealbreaker beyond the four in the brief. A pair with no common slot cannot meet,
so the intro wastes that person's one Wednesday intro. Hall (2019) found friendship depends on
hours spent together, and hours need a shared slot first.

---

## 2. Per-field similarity

Every function returns a number from 0 to 1. Fields that already passed a filter still get scored
here, because "passes" and "fits well" differ: a 3-year age gap and a 9-year gap both pass F2.

### S1. Interests (`interests`, 3 to 20 tags)

Count exact shared tags after lowercasing and trimming: `k = |A ∩ B|`.

`sim = 1 - 0.5^k`

| shared | 0 | 1 | 2 | 3 | 4 | 5+ |
|---|---|---|---|---|---|---|
| sim | 0 | 0.50 | 0.75 | 0.875 | 0.94 | ~0.97+ |

Why a count, not Jaccard: lists run from 3 to 20 items. Jaccard punishes the person who picked 20
(three shared out of a union of 20 looks weak), and a ratio over the smaller list rewards whoever
picked 3. Three shared things is enough to fill a first coffee, so the curve flattens after three.

Later, once there are a few hundred people, weight rare tags more than common ones ("pottery"
shared tells you more than "brunch" shared). With 30 people the counts are too small for that.

### S2. Bestie types (`bestieTypes`, 1 to 5 of 9)

Overlap coefficient: `sim = |A ∩ B| / min(|A|, |B|)`.

Someone who picked only "sox game buddy" and matches a person who picked it among five scores
1.0. That is fair: the one thing they wanted, they get.

### S3. Availability (`availability`)

- Either side has `varies`: `sim = 0.75`.
- Otherwise: `sim = |A ∩ B| / min(|A|, |B|)` (F5 guarantees this is above 0).

`varies` scores 0.75, not 1.0. "It changes week to week" means a shared slot is possible, not
promised. At 1.0, vague answers would beat people who listed exactly the same three slots.

### S4. Proximity (from `neighborhood`)

| tier | sim |
|---|---|
| 0 same | 1.00 |
| 1 adjacent | 0.75 |
| 2 shared line or two hops | 0.50 |
| 3 T with transfer | 0.25 |
| X elsewhere | 0.20 |

#### Adjacency table (14 named neighborhoods, symmetric)

Adjacent means sharing a border or a short walk or bike over a bridge.

| neighborhood | adjacent to |
|---|---|
| allston / brighton | brookline, cambridge, fenway / kenmore |
| back bay | beacon hill, cambridge, fenway / kenmore, south end |
| beacon hill | back bay, cambridge, north end |
| brookline | allston / brighton, fenway / kenmore, jamaica plain |
| cambridge | allston / brighton, back bay, beacon hill, somerville |
| charlestown | north end, somerville |
| dorchester | jamaica plain, south boston |
| fenway / kenmore | allston / brighton, back bay, brookline, jamaica plain, south end |
| jamaica plain | brookline, dorchester, fenway / kenmore |
| north end | beacon hill, charlestown, seaport |
| seaport | north end, south boston |
| somerville | cambridge, charlestown |
| south boston | dorchester, seaport, south end |
| south end | back bay, fenway / kenmore, south boston |

#### Rapid-transit lines (for tier 2)

A pair that is not adjacent is tier 2 if they share a line below or are two hops apart in the
table above. Otherwise tier 3.

| line | neighborhoods it serves well |
|---|---|
| Red | cambridge, somerville (Davis), beacon hill (Charles/MGH), south boston (Broadway, Andrew), dorchester |
| Green | allston / brighton (B), brookline (C, D), fenway / kenmore, back bay, beacon hill (Park St), north end (Haymarket), somerville (Green Line Extension) |
| Orange | somerville (Assembly), charlestown, north end (Haymarket), back bay, south end, jamaica plain |
| Silver (SL1, SL2, SL4, SL5) | seaport, south boston, south end |

Example tiers: cambridge and dorchester share Red, tier 2. Charlestown and brookline share no line
and are three hops apart, tier 3. Store both tables as one constant so the owner can fix a
neighborhood without touching the scorer.

### S5. Age closeness (from `age`)

`sim = max(0, 1 - |A.age - B.age| / 10)`. Same age 1.0, 3 years 0.7, 10 or more years 0.

### S6. Social battery (`socialBattery`, ordinal)

Positions `low = 0`, `middle = 1`, `high = 2`. `sim = 1 - |a - b| / 2`.
Same 1.0, one step 0.5, low vs high 0.

### S7. Hang size (`hangSize`)

| A \ B | one_on_one | small_group | either |
|---|---|---|---|
| one_on_one | 1.0 | 0.2 | 0.8 |
| small_group | 0.2 | 1.0 | 0.8 |
| either | 0.8 | 0.8 | 1.0 |

### S8. Life stage (`lifeStage`)

Same 1.0, different 0.5 (they only get here if both said they are open).

### S9. Tenure in Boston (`tenure`, ordinal)

Positions `new = 0`, `under_2 = 1`, `2_to_5 = 2`, `over_5 = 3`, `local = 4`.
`sim = 1 - |a - b| / 4`.

Plain similarity, no "newcomer meets local guide" bonus. Newcomers have open calendars and the
same need. Hall's adult sample was people who had just moved, and they made friends with each
other at the normal rate.

### S10. Life right now (`lifeNow`, optional)

- Either list empty: `sim = 0.5` (unknown, so neutral; the question says "totally optional").
- Any shared item: `sim = 1.0`.
- Both non-empty, nothing shared: `sim = 0.3`.

Two people in the same transition (both new grads, both new parents) have the same free time and
the same thing to talk about.

### S11. Ideal saturday (`saturday`, free text)

Many people tap one of the six presets, which store their text as-is. So:

1. Same text exactly (a shared preset): 1.0.
2. Otherwise, tag each answer with a small keyword list and take Jaccard on the tags:

| tag | keywords |
|---|---|
| outdoors | hike, hiking, fells, blue hills, esplanade, harbor islands, ferry, walk, run, bike |
| food | brunch, café, cafe, coffee, ramen, farmers market, cook, bake |
| active | climbing, gym, run, yoga, pickleball, sports |
| shopping | thrift, thrifting, market, shops |
| slow | sleep in, read, book, nap, movie |
| culture | museum, mfa, gallery, show, concert, live music |
| social | friends, party, bar, drinks, night out |

`sim = |tagsA ∩ tagsB| / |tagsA ∪ tagsB|`, and 0.3 if either answer gets no tags (unknown, not
a mismatch). This field gets the smallest weight because keyword tagging is crude.

### Fields with weight 0

- `pronouns`: used to write the intro, not to match.
- `emailKind`: already used through `lifeStage`.
- `icebreaker`: goes into the intro text.
- `travel`: fully used by F4; scoring it again would punish homebodies twice.

---

## 3. Weights (sum to 100)

| field | weight | reason |
|---|---|---|
| S1 interests | 18 | Feld (1981): friendships form around shared foci, the activities and places that bring people together repeatedly. Bahns et al. (2017) found friends were already similar on recreational activities when they met, and similarity matters most in the early stage, which is exactly where an intro sits. |
| S2 bestie types | 14 | The same foci argument, applied to the activity they want to do together. A workout buddy matched with a going-out bestie has nothing to plan. |
| S3 availability | 15 | Hall (2019): roughly 40 to 60 hours together for a casual friend, 80 to 100 to become a friend, 200+ for a close friend. Hours need shared free time. |
| S4 proximity | 15 | Festinger, Schachter and Back (1950): in MIT's Westgate housing, friendship fell off sharply with distance between doors. Back, Schmukle and Egloff (2008): randomly assigned seat neighbors rated each other as closer friends a year later. Distance sets how often two people can meet. |
| S5 age closeness | 10 | McPherson, Smith-Lovin and Cook (2001): age is one of the strongest homophily lines in friendship networks, behind only race and ethnicity among the dimensions they reviewed. The range filter covers dealbreakers; this rewards closeness inside it. |
| S6 social battery | 8 | Selfhout et al. (2010): first-year university students picked friends partly on similar extraversion, plausibly because similar people want a similar pace of plans. |
| S7 hang size | 5 | A practical mismatch, partly covered by social battery and bestie types already. |
| S8 life stage | 4 | Mostly handled by F3. Small residual weight because students and professionals keep different schedules. |
| S9 tenure | 4 | Shared situation (both new, both locals). Real but weaker than the activity and time fields. |
| S10 life right now | 3 | Optional and often empty, so it gets a small weight to keep empty answers from moving scores much. |
| S11 ideal saturday | 4 | A proxy for activity overlap, but the keyword tagging is noisy. |
| **total** | **100** | |

Interests plus bestie types (32) outweigh proximity plus availability (30), but only barely. That
is on purpose. Mollenhorst, Völker and Flap (2008) found that meeting opportunities shape who
becomes friends as much as preference does. Sharing interests without being able to meet goes
nowhere, and the hard filters already removed the worst logistics.

These are starting weights. After a few weeks, ask both people "did you meet up?" and "would you
hang out again?", and tune the weights against those answers.

---

## 4. Worked example

**Maya**: woman, she/her, meet `women`, age 27, range 24-32, `professional`, open to other stages
yes, work email. `somerville`, travel `transit`, tenure `under_2`, lifeNow `[new_job]`.
Bestie types: coffee & brunch, adventure buddy, deep-talk friend. Interests: hiking, brunch, live
music, book club, pottery. Hang size `one_on_one`, battery `middle`. Availability:
weekday_evenings, weekend_mornings, weekend_afternoons. Saturday: "sunrise hike at middlesex
fells" (preset).

**Priya**: woman, she/they, meet `everyone`, age 30, range 25-35, `professional`, open to other
stages no, work email. `cambridge`, travel `neighborhood`, tenure `new`, lifeNow `[new_job,
remote]`. Bestie types: adventure buddy, workout buddy, coffee & brunch, creative partner.
Interests: hiking, running the esplanade, live music, cooking, photography, trivia nights,
brunch. Hang size `either`, battery `high`. Availability: weekend_mornings, weekend_afternoons,
weekend_nights. Saturday: "farmers market, then a hike at the blue hills" (typed).

### Filters

| check | result |
|---|---|
| F1 gender | Maya meets women, Priya is a woman. Priya meets everyone. Pass. |
| F2 age | Priya 30 is in 24-32. Maya 27 is in 25-35. Pass. |
| F3 life stage | Both professional, so Priya's "no" does not matter. Pass. |
| F4 geography | Somerville and Cambridge are adjacent, d = 1. Priya (`neighborhood`) accepts 0-1, Maya (`transit`) accepts 0-3. Pass. |
| F5 availability | Share weekend_mornings and weekend_afternoons. Pass. |

### Score

| field | working | sim | weight | points |
|---|---|---|---|---|
| S1 interests | shared hiking, brunch, live music: k = 3, 1 - 0.125 | 0.875 | 18 | 15.75 |
| S2 bestie types | shared adventure, coffee & brunch: 2 / min(3, 4) | 0.667 | 14 | 9.33 |
| S3 availability | 2 shared / min(3, 3) | 0.667 | 15 | 10.00 |
| S4 proximity | adjacent | 0.75 | 15 | 11.25 |
| S5 age | 3 years apart: 1 - 3/10 | 0.70 | 10 | 7.00 |
| S6 battery | middle vs high, one step | 0.50 | 8 | 4.00 |
| S7 hang size | one_on_one vs either | 0.80 | 5 | 4.00 |
| S8 life stage | same | 1.00 | 4 | 4.00 |
| S9 tenure | under_2 (1) vs new (0): 1 - 1/4 | 0.75 | 4 | 3.00 |
| S10 life now | both have new_job | 1.00 | 3 | 3.00 |
| S11 saturday | Maya {outdoors}, Priya {outdoors, food, shopping}: 1/3 | 0.33 | 4 | 1.33 |
| **total** | | | **100** | **72.67** |

**Maya and Priya: 73% match.**

The tags for S11: Maya's "hike" and "fells" tag outdoors. Priya's "farmers market" tags food and
"market" tags shopping, "hike" and "blue hills" tag outdoors.

What held them back: different social battery (4 of 8 points lost), only partly overlapping free
time (5 of 15), and not quite the same neighborhood (3.75 of 15). If Priya lived in Somerville
too, proximity would give 15 and the total would be 76%.

If Jordan (man, meet everyone) were compared with Maya, F1 fails because Maya meets women only.
No score is computed and Maya never sees him.

---

## Sources

- McPherson, M., Smith-Lovin, L., and Cook, J. M. (2001). Birds of a Feather: Homophily in Social
  Networks. *Annual Review of Sociology* 27, 415-444.
  [PDF](https://sil.asc.upenn.edu/files/McPherson-2001-ARS.pdf)
- Festinger, L., Schachter, S., and Back, K. (1950). *Social Pressures in Informal Groups: A
  Study of Human Factors in Housing.* Summary of the Westgate findings:
  [Propinquity, Wikipedia](https://en.wikipedia.org/wiki/Propinquity),
  [SAGE Encyclopedia of Human Relationships, proximity and attraction](https://sk.sagepub.com/ency/edvol/embed/humanrelationships/chpt/proximity-attraction)
- Back, M. D., Schmukle, S. C., and Egloff, B. (2008). Becoming friends by chance. *Psychological
  Science* 19, 439-440.
  [ScienceDaily summary](https://www.sciencedaily.com/releases/2008/06/080602163842.htm)
- Feld, S. L. (1981). The Focused Organization of Social Ties. *American Journal of Sociology*
  86(5), 1015-1035. [Record](https://scinapse.io/papers/1977186326)
- Hall, J. A. (2019). How many hours does it take to make a friend? *Journal of Social and
  Personal Relationships* 36(4).
  [Greater Good summary](https://greatergood.berkeley.edu/article/item/how_long_does_it_take_to_make_a_friend)
- Bahns, A. J., Crandall, C. S., Gillath, O., and Preacher, K. J. (2017). Similarity in
  relationships as niche construction. *Journal of Personality and Social Psychology* 112(2).
  [KU news release](https://news.ku.edu/2016/02/19/new-study-finds-our-desire-minded-others-hard-wired-controls-friend-and-partner)
- Selfhout, M., Burk, W., Branje, S., Denissen, J., van Aken, M., and Meeus, W. (2010). Emerging
  late adolescent friendship networks and Big Five personality traits. *Journal of Personality*
  78(2). [PDF](https://dspace.library.uu.nl/bitstream/handle/1874/384875/Selfhout_et_al_2010_Journal_of_Personality.pdf?sequence=1)
- Mollenhorst, G., Völker, B., and Flap, H. (2008). Social contexts and personal relationships:
  The effect of meeting opportunities on similarity for relationships of different strength.
  *Social Networks* 30(1), 60-68.
  [ScienceDaily summary](https://sciencedaily.com/releases/2009/05/090527111907.htm)

The Westgate percentages that circulate online (for example "41% of next-door neighbors were close
friends") come from secondary summaries, so this note does not quote them. The Hall hour figures
come from press summaries of the paper; check the paper before quoting exact numbers to users.
