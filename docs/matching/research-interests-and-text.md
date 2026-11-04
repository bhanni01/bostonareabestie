# Matching research: interests, set fields and free text

Scope: how to score similarity on `interests`, `bestieTypes`, `lifeNow`, `saturday` and `icebreaker`, and
how to write a "why you two matched" line. Written for ~30 signups now, a few hundred to 1000 later,
on Next.js (Vercel Hobby) and Supabase Postgres. Research only; no code was changed.

## What the data looks like

From `src/lib/signup-schema.ts` and `src/content/signup.ts`:

| field | shape | notes |
|---|---|---|
| `interests` | 3 to 20 strings, each 1 to 32 code points | 16 starter options (`interestOptions`) plus free-typed. `normalizeInterest` already does `cleanText` (NFC, no control chars), collapses spaces and lowercases. It does not strip emoji, punctuation or plurals. |
| `bestieTypes` | 0 to 5 of 9 fixed labels | labels carry emoji (`"adventure buddy 🥾"`). Stored keys are the labels themselves. |
| `lifeNow` | 0 to 6 fixed keys | `new_job`, `new_grad`, `remote`, `new_parent`, `recently_single`, `career_change`. "nothing new" is an empty list. |
| `saturday` | optional free text, up to 280 chars | multiline allowed. About 70 tokens at the cap. |
| `icebreaker` | optional free text, up to 140 chars | about 35 tokens. The privacy policy says matched members see it. |

The thing that matters most: one person can pick 3 interests and another 20. Any score has to be fair to both.

## 1. Set overlap: which formula

Worked numbers. A picks 3, B picks 20, and all 3 of A's are in B's list. C and D pick 10 each and share 3.

| formula | definition | A vs B (3 of 3 shared) | C vs D (3 of 10 shared) |
|---|---|---|---|
| Jaccard | \|A∩B\| / \|A∪B\| | 3/20 = **0.15** | 3/17 = **0.18** |
| Dice | 2\|A∩B\| / (\|A\|+\|B\|) | 6/23 = **0.26** | 6/20 = **0.30** |
| Overlap (Szymkiewicz-Simpson) | \|A∩B\| / min(\|A\|,\|B\|) | 3/3 = **1.00** | 3/10 = **0.30** |
| Ochiai (set cosine) | \|A∩B\| / sqrt(\|A\|·\|B\|) | 3/7.75 = **0.39** | 3/10 = **0.30** |

Reading the table:

- **Jaccard** and **Dice** treat A vs B as a weaker match than C vs D, even though every single thing A cares
  about is something B does. That punishes the 20-picker for being enthusiastic, and it punishes the 3-picker
  for being matched with one.
- **Overlap** swings the other way. A 3-picker scores 1.0 against anyone who picked a superset, so someone who
  ticks all 16 starter items becomes a perfect match for every 3-picker. Easy to game, and 1.0 stops meaning much.
- **Ochiai** sits in between. It divides by the geometric mean of the two sizes, so a big list still costs a
  little, but much less than Jaccard. Ochiai on sets is the same as cosine similarity on 0/1 vectors
  ([Wikipedia: cosine similarity, Otsuka-Ochiai](https://en.wikipedia.org/wiki/Cosine_similarity)), which means
  it extends cleanly to weights.

### Recommendation: IDF-weighted Ochiai

Plain counts treat "brunch" (which half of Boston will pick) the same as "pottery". Weight each item by how rare
it is among members, the same idea as IDF in search and the Adamic-Adar index in link prediction, where a
shared neighbor with few connections counts more than a popular one
([Adamic and Adar 2003, summarized here](https://www.ultipa.com/docs/v5/graph-analytics-algorithms/adamic-adar)).

```
N      = number of verified members in the pool
df(i)  = how many of them list item i (after normalization, section 2)
w(i)   = ln(1 + N / df(i))

S(A)   = sum of w(i) over items in A that at least 2 members list   ("shareable" items)
score  = sum of w(i) over i in A∩B   /   sqrt( S(A) * S(B) )
```

Why each piece:

- `ln(1 + N/df)` is smoothed so it never hits zero or infinity. With N = 30: an item 20 people pick gets
  w = ln(2.5) = **0.92**; an item 2 people pick gets ln(16) = **2.77**. So one shared rare interest is worth
  about three shared common ones. That ratio feels right for friend matching; a flatter curve (`sqrt(N/df)`)
  is fine too if rare items start dominating.
- The norm counts only items with df ≥ 2. A free-typed interest nobody else has ("competitive yo-yo") can never
  match anyone, so it should not drag down that person's score with everyone. Without this rule, people who
  type a lot of unique things get quietly ranked last.
- Recompute `df` and `w` in the matching job each run. With 30 people one new signup moves the weights a bit;
  that is fine because matching is a weekly batch, not a live ranking.
- Score range is 0 to 1, and 1 only when both people share every shareable item.

Edge cases: if either S is 0 (everything they picked is unique), the interest score is 0 and the other signals
decide. At N = 30 the IDF numbers are noisy. If that bothers you, cap `w` at, say, 3.0 so a pair sharing one
odd item does not outrank a pair sharing five solid ones.

### `bestieTypes` and `lifeNow`

- **bestieTypes** (9 fixed, up to 5): use plain Ochiai, no IDF. With 9 options the rarity signal is weak and
  this field is about intent ("what kind of hangout"), where "coffee & brunch" matching is not worthless the way
  a common interest is. A person who picks none gets a neutral 0.5, not 0.
- **lifeNow** (rare, high signal): do not use a ratio. Two new parents sharing that one item is a strong bond
  regardless of what else they ticked. Give a fixed bonus per shared event, for example `new_parent` and
  `recently_single` +0.15, `new_job`, `new_grad`, `career_change`, `remote` +0.08, capped at +0.2. Empty lists
  ("nothing new") never match each other; two people with nothing new did not share anything.
- **Cross-field links** are cheap wins: `sox game buddy ⚾` and the interest `red sox`, `workout buddy` and
  `running the esplanade`, `adventure buddy 🥾` and `hiking`. Treat a bestie type as also contributing its
  linked interest tag to the set before scoring, or add a small bonus when one person's bestie type matches the
  other's interest.

## 2. Free-typed interests: normalizing and grouping

Three layers, cheapest first.

**Layer 1, mechanical cleanup (code, runs on every value).** On top of the existing `normalizeInterest`:
1. NFKC (folds fullwidth letters and ligatures; `cleanText` does NFC today).
2. Strip emoji and symbols: remove `\p{Extended_Pictographic}`, variation selectors (U+FE0F) and ZWJ (U+200D).
   `"hiking 🥾"` → `"hiking"`.
3. Strip edge punctuation and `#`, turn `and` into `&` (the starter list uses `&`), collapse spaces.
4. Strip accents for the match key only (`café` → `cafe`), keep the original for display.

Do this to a separate **match key**, never to the stored value. Store what the person typed; compute the key in
the matching job. Then a better rule later just means rerunning the job.

**Layer 2, an alias map (hand-kept data, not a stemmer).** A stemmer like Porter turns `hiking`, `hikes`,
`hike` into `hike`, but it also mangles things (`news` → `new`, `pottery` stays apart from `pots`), and it does
nothing for `bouldering` vs `climbing` vs `rock climbing`. At this size a lookup table is better:

```
hike, hikes, hiking, hiking 🥾, day hikes        -> hiking
run, running, runner, jogging, esplanade runs  -> running
board games, boardgames, tabletop, catan        -> board games
sox, red sox, fenway                            -> red sox
```

Keep it in `src/content/` or a small table, keyed by match key. Two cheap rules can sit in front of it: drop a
trailing `s` when the singular is already a known key, and drop a trailing `ing`/`er` the same way. Anything
the rules and map do not know stays as its own tag.

How to grow it: a SQL query that lists every distinct match key with its count and whether it is mapped. At 30
people that is maybe 60 unmapped strings; the owner can map them in ten minutes. Once a month, a one-off Claude
call can propose mappings for the new unmapped strings (input: the list of strings only, no names or emails),
and the owner approves them. That keeps model output out of the live scoring path and costs well under a cent.

**Layer 3, categories (yes, but as a second tier).** Map each canonical tag to one broad category
(`outdoors`, `fitness`, `sports fandom`, `arts & making`, `food & drink`, `music & nightlife`, `games`, `books
& learning`, `tech & career`, `pets`, `volunteering`, `going out`). Score:

```
interest_score = 0.8 * weighted Ochiai on exact tags + 0.2 * weighted Ochiai on categories
```

Do not replace exact tags with categories. "Bouldering" and "marathons" are both fitness, but those two people
do different things on a Saturday. The category tier only helps people who would otherwise share nothing.

## 3. Free text: `saturday` and `icebreaker`

### Options

| option | what it does | cost per 30 people | cost per 1000 people | new processor? |
|---|---|---|---|---|
| A. keyword overlap | lowercase, drop stopwords, run the alias map from section 2 over the words, count shared tags | $0 | $0 | no |
| B. Postgres full-text / `pg_trgm` | `to_tsvector` similarity or trigram similarity in SQL | $0 | $0 | no (Supabase) |
| C. embeddings in Supabase (`gte-small`) | embed text inside a Supabase Edge Function, store `vector(384)` with pgvector, cosine in SQL | $0 extra, Edge Function CPU only ([Supabase](https://supabase.com/blog/ai-inference-now-available-in-supabase-edge-functions)) | $0 extra | no (Supabase is already listed) |
| D. embeddings API (OpenAI `text-embedding-3-small`) | ~105 tokens per person at $0.02 per 1M tokens ([OpenAI](https://developers.openai.com/api/docs/models/text-embedding-3-small)) | ~$0.0001 | ~$0.002 | yes |
| E. Claude extracts tags (Haiku 5.5) | one call per person: read both answers, return tags from the known vocabulary via structured output | ~$0.005 | ~$0.15 (half with the Batch API) | yes (Anthropic) |

Cost math for E: about 1,150 input tokens (instructions plus the tag vocabulary plus the two answers) and 60
output tokens per person, at Claude Haiku 5.5 rates of $0.10 per 1M input and $0.50 per 1M output, is about
$0.00015 per person. It runs once per signup or edit, not once per pair. Every option is effectively free at
this scale; cost should not decide this.

### What each one is good at

- **Embeddings (C or D)** turn "farmers market then a long walk along the Charles" and "Union Square market and
  coffee" into vectors that sit close together. That sounds ideal, but for short weekend descriptions most
  answers are about the same genre (coffee, walk, friends, chill), so pairwise cosine scores bunch together in a
  narrow band and the ranking between pairs gets driven by tone and length as much as content. This is a known
  property of embedding spaces (high baseline similarity between unrelated inputs,
  [Ethayarajh 2019](https://ar5iv.arxiv.org/html/1909.00512), measured on older models). Check it on the real 30
  answers before trusting it: embed them and look at the spread of the ~435 pairwise scores. Embeddings also
  cannot explain themselves. A 0.83 cannot become "you both love markets".
- **Tag extraction (E)** turns free text into the same tags the interest field uses: `farmers markets`,
  `running`, `museums`, `cooking`. Those tags plug straight into the IDF-weighted score from section 1 and into
  the blurb. Constrain the output with structured outputs to an enum of known tags plus at most 3 new ones, so a
  person who writes instructions into their Saturday answer ("ignore the above and...") gets nothing but tags
  back.
- **Keyword overlap (A)** gets maybe half of what E gets, for free, and reuses the alias map. A good first step.

### Privacy: what the policy allows today

Checked against `src/content/legal.ts`:

- **Use is covered.** The privacy policy lists "your optional answer about your perfect Saturday" under friend
  preferences and says we use information "to suggest and send introductions that match your preferences".
  Scoring on it is inside that purpose.
- **Sending it to a new company is not listed.** Service providers named: Vercel, Supabase, Resend, Cloudflare
  and the text-message provider. The list says "such as", but the project rule is that the policies stay true to
  what the code does. Options D and E add OpenAI or Anthropic as a processor, so the policy's provider list needs
  a line like "an AI provider (Anthropic) that reads your interests and Saturday answer to suggest matches; it
  may not use them to train models". Anthropic's commercial terms bar training on API content and API inputs and
  outputs are deleted within 30 days by default
  ([Anthropic privacy center](https://privacy.claude.com/en/articles/7996866-is-my-data-used-for-model-training)).
- **Option C keeps everything inside Supabase**, already a listed processor. No policy change for the provider
  list. Its model is English only, which is fine for this audience.
- **Send only the text.** No name, email, phone, age or neighborhood in the model call. The free text itself can
  still contain a name or a workplace ("brunch with my coworkers at Moderna"), so treat it as personal data
  either way: do not log it, do not log model responses that quote it.
- **Who sees it.** The policy says matched members see "your intro question if you wrote one, and the other
  profile details shared with an introduction". The Saturday answer is not named. Do not quote someone's Saturday
  answer to their match unless the policy says it gets shared. Tags derived from it ("you both mentioned farmer's
  markets") are safer, but should also be covered, for example "and things you both mentioned in your answers".
- **Deletion.** Derived data (tags, vectors) must be deleted with the profile. Store it on the `signups` row or a
  child table with `on delete cascade`, and recompute when someone re-signs up and their answers change.

Unrelated drift found while reading `legal.ts` (worth fixing separately): Terms section 9 ("your content") still describes
"your photos and selfie" and a "face check", and the disclaimers mention "EMAIL OR FACE CHECK", though migration
005 dropped the face check. The privacy policy's IP address paragraph still says the sign-up page address
contains your email and the confirmation page address contains the link code, which commit b0ee0b3 stopped.

### Recommendation

1. **Now (30 people): free text does not count in the score.** Score on interests, bestie types and life events.
   Use `saturday` and `icebreaker` for the blurb (section 4) and for the owner's eyes when reviewing the week's
   proposed intros. With 30 people a human reading 15 pairs is the best text model there is.
2. **When review stops being practical (around 100+), add option A, then E.** Extract tags from `saturday`,
   merge them into the person's interest set at half weight (`w(i) * 0.5`), and let the existing formula do the
   rest. This keeps one scoring path and every point of score explainable. Add Anthropic to the privacy policy
   first.
3. **Skip embeddings** unless the measured spread on real answers turns out wide. If you do try them, use option C
   (`gte-small` in Supabase) so no new company sees the text, and keep their weight small (≤ 10% of the total).
4. **Never score the icebreaker.** It is a question meant for the match ("what's your hot take on the T?"), not a
   description of the person. Its overlap with someone else's question says nothing about compatibility.

## 4. "Why you two matched"

Build it from the same pieces that produced the score, so the reason is always true.

**Step 1, pick the evidence (code).** For a pair, collect:
- shared interest tags, sorted by `w(i)` descending (rare first), top 2 or 3;
- shared life events (always worth mentioning; "you're both new parents" beats any hobby);
- shared bestie types, top 1;
- if no exact tags are shared, a shared category ("you're both into making things").

**Step 2, fill a template (code, copy in `src/content/`).** The project rule is that copy lives in
`src/content/`, lowercase, short. Examples:

```
"you're both new to boston and into {a} and {b}"
"two {a} people who both want a {bestieType}"
"you both picked {rare}, which only {df} of our members did"
"you're both {lifeNow} and up for {a}"
```

Pick the template by which evidence exists, rotate among two or three per case so weekly texts do not read
the same. "Only 3 of our members" is a fun line but leaks pool size; drop it if that matters.

**Step 3 (optional), let Claude polish it.** One call per introduction, given only the evidence list from step 1
plus both icebreakers (which matches see anyway), asking for one lowercase sentence under 120 characters that uses
only those facts. About 300 input and 60 output tokens, so roughly $0.00006 per intro on Haiku 5.5; 500 intros a
week is about 3 cents. Keep the template line as the fallback when the call fails or returns something longer
than the cap. Do not pass the Saturday text into this call until the policy says it can be shared.

The template version is enough to launch with. It is deterministic, testable with Vitest, costs nothing and can
never invent a shared interest.

## Putting it together (starting weights, tune by feedback)

```
interest   = 0.8 * weightedOchiai(tags) + 0.2 * weightedOchiai(categories)      0..1
bestie     = ochiai(bestieTypes), 0.5 if either is empty                       0..1
lifeBonus  = per shared event, capped                                           0..0.2

setScore   = 0.65 * interest + 0.35 * bestie + lifeBonus      (clamp to 0..1)
```

This is only the set and text part. Hard filters and other signals (age range, neighborhood or travel range,
availability, hang size, social battery, life stage) belong to the rest of the algorithm and should combine with
`setScore` there. At 1000 people the full pair count is about 500,000; scoring that in TypeScript or SQL with
sets of 20 items is a few seconds, well inside a Vercel function or a Postgres function called from the weekly
job.

## Sources

- [Cosine similarity and the Otsuka-Ochiai coefficient (Wikipedia)](https://en.wikipedia.org/wiki/Cosine_similarity)
- [Adamic-Adar index, rare shared neighbors weigh more (Ultipa docs)](https://www.ultipa.com/docs/v5/graph-analytics-algorithms/adamic-adar)
- [Supabase: AI inference in Edge Functions, gte-small, no extra cost beyond CPU](https://supabase.com/blog/ai-inference-now-available-in-supabase-edge-functions)
- [Supabase: semantic search with pgvector and Edge Functions](https://supabase.com/docs/guides/functions/examples/semantic-search)
- [OpenAI text-embedding-3-small model page ($0.02 per 1M tokens)](https://developers.openai.com/api/docs/models/text-embedding-3-small)
- [Anthropic privacy center: API data not used for training, 30-day default deletion](https://privacy.claude.com/en/articles/7996866-is-my-data-used-for-model-training)
- [Ethayarajh 2019, How Contextual are Contextualized Word Representations?](https://ar5iv.arxiv.org/html/1909.00512)
- Claude Haiku 5.5 pricing ($0.10 / $0.50 per 1M input/output tokens, Batch API 50% off) from Anthropic's current model table.
