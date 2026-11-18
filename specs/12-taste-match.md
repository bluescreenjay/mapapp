# 12 — Visited vs Want-to-Go & Taste Match (Phase 4)

## Goal
Make the line between **visited** and **want to go** sharp. Only places you've been to get a rating. Each want-to-go place gets a **Match**: a prediction of how much you'll like it, based on how you rated similar places, with a one-line reason.

## Part A — Rating rule

| Place state | Rating input | What's shown |
|---|---|---|
| Visited (≥1 visit) | Stars / tiers (04) | Your rating |
| Want to go, never visited | **Hidden** | Match badge (Part B) |
| Want to go *back* (re-marked, has visits; see 01 §2) | Rating stays editable | Your rating. No Match, because you've been. |

**Rule:** `rating` may be non-null only if the place has at least one `visits` row.

- **DB:** `save_place` (01) raises `rating_requires_visit` (`P0001`) if the payload sets a rating on a place with no visits and no `visited_on` in the same payload. Deleting a place's last visit clears its rating in the same transaction (the `visits` delete trigger sets `rating = null`, `status = 'want_to_go'`).
- **UI (04):** In Create/Edit, the rating control only renders when status is Visited. Switching Visited → Want to go on a place with no saved visits clears the pending rating, and an undo toast offers to restore it ("Rating removed · Undo").
- **Existing data:** before the migration, count `places where rating is not null and not exists (visit)`. If the count is non-zero, ask before choosing what happens to them (default proposal: create a visit dated `created_at::date` so no rating is lost).

## Part B — Taste Match

### What the user sees
- Want-to-go pins show a small outlined **Match** chip on the drawer header. Its style is deliberately not stars, so it can't be mistaken for a rating: `Match 4.3` with a confidence dot (●●○).
- The reason line under the chip gives one sentence that cites your places by name: *"You gave 5★ to Lucia and Bar Pisellino, which are small natural-wine spots like this."* Each place name is a link that flies the map to that pin.
- **List view (06):** a "Best match" sort option, and a filter chip "Match ≥ 4" for want-to-go.
- **Cold start:** until you have **5 rated places**, the chip reads "Rate 5 places to unlock Match" (it shows your progress, e.g. 2/5).
- After you visit and rate a place, the drawer shows once: "We guessed 4.3 · you gave 5". This keeps the feature honest, and the data feeds the eval below.

### How it works

**Inputs** (all yours or Spotted-generated; no Google fields, per 11 Compliance):
- Each **rated** place: name, category + vibe tags + what-to-order (from 11), your tags, rating, note (truncated to 200 chars), neighbourhood, last visited.
- The **candidate** want-to-go place: the same fields minus rating (your note on it is included if you wrote one, since a "friend says the pasta is unreal" note is signal).

**Taste profile prompt.** Serialise your rated places into a compact block: one line per place, sorted by `place_id` so the bytes are stable. Keep the most recent 300 rated places (≈25k tokens). This block is the cached prefix. Its hash (`profile_hash`) changes only when a rating, tag or note on a rated place changes.

**Prediction call:**
- Model: `LLM_MODEL` via OpenRouter with `LLM_FALLBACK_MODELS` (as in 11), JSON via `chatJson` (`response_format` when supported, zod + one repair retry).
- Prompt order: `system` (static instructions) → taste profile (byte-stable, so providers that cache prefixes can reuse it) → candidate(s).
- Score up to **20 candidates per call**, so a user's whole want-to-go list is a handful of calls that share the cached profile.
- Bulk recomputes (after `profile_hash` changes) run as queued jobs, paced under the free-tier rate limits. A single newly added want-to-go place uses a direct call so its Match appears within seconds.

```ts
// output schema (zod in src/lib/schemas.ts)
{ predictions: Array<{
    place_id: string;                 // must be one of the candidates sent
    predicted_rating: number;         // 1.0–5.0, one decimal
    confidence: "low" | "medium" | "high";
    reason: string;                   // ≤160 chars, cites ≥1 rated place by exact name
    similar_place_ids: string[];      // 1–3 ids from the taste profile
}>}
```

Validation: drop predictions whose `place_id` isn't a candidate, clamp `predicted_rating`, keep only `similar_place_ids` present in the profile, and if a reason names no valid place, replace it with "Based on your ratings overall". If the confidence rule fires (fewer than 2 rated places share category or a vibe tag), force `confidence = 'low'` whatever the model said.

### Data model (`0031_taste.sql`)

```sql
create table place_predictions (
  place_id          uuid primary key references places on delete cascade,
  user_id           uuid not null default auth.uid() references auth.users on delete cascade,
  predicted_rating  real not null check (predicted_rating between 1 and 5),
  confidence        text not null check (confidence in ('low','medium','high')),
  reason            text not null check (char_length(reason) <= 160),
  similar_place_ids uuid[] not null default '{}',
  profile_hash      text not null,
  model             text not null,
  computed_at       timestamptz not null default now()
);

create table prediction_outcomes (          -- written when a predicted place gets its first rating
  place_id          uuid primary key references places on delete cascade,
  user_id           uuid not null references auth.users on delete cascade,
  predicted_rating  real not null,
  actual_rating     smallint not null,
  confidence        text not null,
  created_at        timestamptz not null default now()
);
```
RLS: own rows on both tables. `places_geojson()` gains `predicted_rating` and `match_confidence` for want-to-go features.

### Triggers for recompute
| Event | Action |
|---|---|
| New want-to-go place (or its enrichment lands) | Score that one place (direct call) |
| Rating/tags/note changed on a rated place | Mark predictions stale, then one batch recompute debounced 10 minutes after the last edit |
| Place gets its first visit + rating | Copy into `prediction_outcomes`, delete its prediction |

### Evaluation (gate before shipping the UI)
Leave-one-out on real data: for a user with ≥20 rated places, hide each rated place in turn, predict it from the rest, and compare.

- **Target:** mean absolute error ≤ 0.8 stars overall, and the model beats the baseline "your average rating for that category" by ≥15%.
- Run it on the seed account plus at least 2 real accounts. Keep the script in `scripts/eval-taste.ts` and re-run it whenever the prompt changes.
- After launch, watch `prediction_outcomes`. If live MAE drifts above 1.0 for a month, revisit the prompt.

## Acceptance criteria
- [ ] `save_place` with a rating on a never-visited place fails with `rating_requires_visit`. The UI never sends one.
- [ ] Deleting a place's only visit clears its rating and flips it to want-to-go.
- [ ] A user with 4 rated places sees the unlock prompt. At 5, Matches appear for all want-to-go places within 2 minutes.
- [ ] Every shown reason names at least one of the user's actual places, and tapping it flies there.
- [ ] Editing one rating triggers exactly one batch recompute after the debounce, and the recompute stays within the OpenRouter free-tier rate limit (no 429 failures).
- [ ] Leave-one-out MAE ≤ 0.8 and the baseline target are met before the chip is enabled for users.
