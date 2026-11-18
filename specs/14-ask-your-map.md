# 14 — Ask Your Map (Phase 5, later)

> Status: **sketch**. Build after 11–13 have shipped and been in use for a while. Tool and data choices may change once real questions come in.

## Goal
Ask questions in plain language about your own places and get answers grounded in them: *"Where did I have that great cacio e pepe?"*, *"Which want-to-go places in Lisbon are open Monday?"*, *"What's my favourite kind of coffee shop?"*, *"Plan me a crawl like last Saturday's but in Brooklyn."*

## Shape
- A chat panel (`✦ Ask`) beside the map. Answers can **act on the map**: they highlight the pins they mention, apply a filter (06), or open a crawl (13).
- Read-only in v1. It can't create, edit or delete places. Suggested actions appear as buttons the user taps ("Apply this filter", "Make this a crawl").

## How it works
LLM tool calling via OpenRouter (pick a model that supports tools; Inkling 2 Small lists it), server-side, scoped to the caller's JWT so RLS applies to every tool:

| Tool | Returns |
|---|---|
| `search_places({ text?, status?, tag_names?, min_rating?, near?, radius_m?, visited_between? })` | ≤50 compact place rows (fuzzy over name/address/note/tags/enrichment) |
| `get_place({ place_id })` | Full place + visits + enrichment + Match |
| `taste_summary()` | Aggregates: rating by category/tag, top neighbourhoods, visit counts by month |
| `open_now({ place_ids, at? })` | Open/closed per place from known hours (11) |
| `propose_filter({ FilterState })` | Nothing server-side. The client renders it as an "Apply filter" button |
| `propose_crawl({ prompt })` | Nothing server-side. The client hands the prompt to 13 |

- Answers cite places by id, and the client turns those into tappable chips.
- Conversations live in session memory only for v1 (nothing stored). Revisit if people want history.
- Limits: 50 messages/user/day. Turn on compaction if threads get long.

## Open questions
- Can it also answer questions beyond your own data ("is this place good for groups?") using enrichment sources, or with live web search? Default: enrichment only. Web search would be opt-in per question.
- Voice input on mobile?
