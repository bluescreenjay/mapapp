# 10 — Visual Design: "Editorial, with a wink"

## Direction
Think of a **city magazine's back-page map**, annotated by a friend with a felt-tip pen. The structure is editorial: paper tones, a confident serif, mono metadata, generous whitespace and hairline rules. The fun comes in small, deliberate doses: sticker pins, one loud accent colour, a hard offset shadow, and copy that's a little cheeky.

**Rules of thumb**
1. **Calm canvas, loud pins.** The basemap is quiet and almost monochrome. All saturation belongs to *your* places.
2. **One joke per screen.** Cheekiness lives in microcopy and one playful detail, never in layout chaos.
3. **Print logic.** Use hairline rules (1px ink at 12% opacity), small-caps mono labels and numbered lists. Avoid soft-grey "SaaS cards".
4. **Hard shadows, not blur.** Floating elements use a `3px 3px 0` ink offset shadow, plus a subtle blur only on the map overlay glass.

## Working name
**Spotted.** It reads both as "places I spotted" and as the gossip-column "*Spotted:* you, at that bakery again." The wordmark is set in Fraunces italic with a tomato full stop: *Spotted*<span style="color:#FF5A36">.</span>
The name is a single constant (`APP_NAME`), so it's easy to change.

## Typography

| Role | Font | Usage |
|---|---|---|
| Display | **Fraunces** (variable, `SOFT 100`, `WONK 1`, opsz auto) | Place names, panel titles, wordmark, empty-state headlines. Italic for emphasis |
| Body/UI | **Instrument Sans** | Inputs, buttons, notes, body copy |
| Meta | **JetBrains Mono**, uppercase, `letter-spacing: .08em`, 11px | Dates, coordinates, counts, section kickers ("№ 04 · COFFEE") |
| Map labels | Noto Sans (served by the tile host) | Basemap labels stay neutral, so the editorial type lives in the UI |

Scale (rem): 0.6875 meta · 0.875 small · 1 body · 1.25 h3 · 1.75 h2 · 2.5 display. Display line-height is 1.0 with `-0.02em` tracking.

## Colour tokens

```css
/* light: "Paper" */
--paper:      #F5F0E6;   /* app + land */
--paper-2:    #ECE5D6;   /* raised surfaces, inputs */
--ink:        #1C1B19;   /* text, outlines, hard shadows */
--ink-2:      #5C574E;   /* secondary text */
--rule:       rgb(28 27 25 / .12);
--accent:     #FF5A36;   /* "tomato" — primary actions, selection, the full stop */
--map-water:  #CFE0E3;
--map-park:   #DCE5C8;
--map-road:   #FFFFFF;
--map-road-major: #F2D8B0;
--map-building: #E7DFCF;

/* dark: "After Hours" */
--paper: #191816;  --paper-2: #24221F;  --ink: #F3EDE1;  --ink-2: #A69E90;
--accent: #FF6B4A;  --map-water: #1F2A2E;  --map-park: #1F2620;  --map-road: #2E2B27;
```

**Tag palette** (12 colours, the default for new tags, each paired with ink text that passes AA):
`tomato #FF5A36 · marigold #FFB627 · pistachio #A8D672 · moss #4F7F52 · sky #7CC6F2 · cobalt #2F5BEA · lilac #B79CF2 · bubblegum #FF8FC7 · cocoa #8A5A44 · butter #FBE38E · mint #7FE0C2 · ink #1C1B19`

## Basemap style
Hand-written style JSON (`src/lib/map/style.ts`) over **OpenFreeMap** vector tiles (OpenMapTiles schema, no API key). It is built by `buildStyle(palette)`, so light and dark share one definition.
- Land = `--paper`. Water = flat tint, no outlines. Parks are a soft green fill, with a pattern possible later.
- Roads are white ribbons with a thin `--rule`-coloured casing. Major roads get a warm butter tint. Paths are dotted.
- Buildings appear at z15+ in `--map-building`, flat with no extrusion.
- **Labels are cut hard.** Show neighbourhoods and city names in ink at 70%, with a paper halo. Road names appear only at z15+. POI labels are small grey text at z16+, there so you can *tap one to save it* without them shouting.
- No transit, no POI icons, no admin boundaries below the country level.

## Pins: "stickers"
Drawn on canvas at runtime (`src/lib/map/pins.ts`) and registered with `map.addImage` at pixelRatio 2. They stay GPU-rendered symbol layers, so thousands are fine.

```
 visited                 want to go               must-go (rating 5)
  ╭─────╮                 ╭┄┄┄┄┄╮                  ╭─────╮★
  │ ☕  │▌               ┊ ☕  ┊                   │ 🍜  │▌
  ╰──┬──╯▌                ╰┄┬┄┄╯                   ╰──┬──╯▌
     ▼ ▀▀                   ▼                         ▼ ▀▀
 tag-colour fill,      paper fill, dashed        + tomato star sticker,
 2px ink outline,      ink outline, no shadow    slight -6° tilt
 3px hard shadow       ("not yet")
```
- **Shape:** a rounded speech-bubble pin with a tail (sticker-like, slightly chunky).
- **Icon:** the tag's **emoji** (`tags.icon` stores an emoji, which is more fun than Lucide icons and needs no sprite build). With no tag, the icon is a small ink dot.
- **Size:** scales with rating, from 0.85× (unrated) to 1.1× (5★).
- **Selected:** 1.3× scale, accent outline, and the label appears beneath in Fraunces italic (an HTML overlay).
- **Draft pin:** a DOM marker that drops in with a squash-and-stretch bounce and a "New spot?" speech tag.
- **Clusters:** paper circle, 2px ink outline, hard shadow, with the count in bold. Size steps at 10/50/100.

## UI surfaces
- **Panels:** `--paper` background, 1.5px ink border, 14px radius, `3px 3px 0 var(--ink)` shadow. Desktop: a 400px right column floating 16px from the edges. Mobile: a bottom sheet with a grab handle and three heights.
- **Search bar:** a pill shape with an ink border. The left side shows the wordmark when empty; it collapses to a 🔍 icon when focused.
- **Chips:** pill, 1px ink border. Active chips are filled with ink and have paper text. Tag chips show a colour dot and the emoji.
- **Buttons:** primary = tomato fill + ink border + hard shadow, and on press it shifts 2px (the shadow collapses), like pushing a sticker. Secondary = paper + ink border. Ghost = underline on hover.
- **Rating:** five star glyphs drawn as small tilted stickers, or the tier pills from the copy table below.
- **Photos:** polaroid frames (paper border, thicker at the bottom) at ±2° random-but-stable tilt (seeded by the photo id).
- **Section kickers:** `№ 03 · NOTES` in mono above each drawer section, separated by hairline rules.

## Motion
- Durations: 120ms (press), 220ms (panels), 600ms (camera).
- Panels slide in with `cubic-bezier(.2,.9,.3,1.2)` (a tiny overshoot).
- A newly saved pin plays a "pop" (scale 0 → 1.15 → 1).
- Respect `prefers-reduced-motion`: no overshoot or bounce, and camera moves become jumps.

## Voice & microcopy
Dry, warm and brief. Cheeky, never mean. Proper nouns stay respectful; the jokes are about *you*, not the places.

| Where | Copy |
|---|---|
| Empty map | **Nowhere yet.** *Suspicious.* Search a place or long-press the map. |
| Search placeholder | Where've you been? |
| Status toggle | Been there · On the list |
| Rating tiers (tier style) | 5 Obsessed · 4 Would return · 3 Solid · 2 Meh · 1 Never again |
| Note placeholder | What should future-you remember? |
| Save button | Pin it |
| Delete confirm | Unpin *{name}*? It'll be like it never happened. |
| Undo toast | Gone. *Undo?* |
| Filters with 0 results | Nothing matches. Your standards are admirable. |
| Export menu header | Take it with you |
| Share link created | Link copied. Only people with it can peek. |
| Photo limit | Five's plenty. You're not a food blogger. (…are you?) |
| Login | Your little black book of places. Magic link, no password. |

## Accessibility guardrails
- Body text contrast is ≥ 7:1 on paper. Tag colours never carry text alone: they always have an ink outline and an emoji.
- Visible focus: 2px tomato outline with a 2px offset.
- Every hard shadow is decorative, and states never rely on the shadow alone.
