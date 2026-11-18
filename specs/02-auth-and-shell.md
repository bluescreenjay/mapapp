# 02 — Auth & App Shell

## Goal
Get a single user into a private map with as little friction as possible, and set up the floating-UI layout that every other feature plugs into.

## Auth
- **Supabase Auth, email magic link** as the primary method. Add Google OAuth as a secondary option, since the same Google account may later be used for Places.
- Use `@supabase/ssr` with cookie-based sessions. `middleware.ts` refreshes the session and redirects unauthenticated users from `/` to `/login`.
- On first sign-in, a DB trigger on `auth.users` inserts a `profiles` row.
- Public routes: `/login`, `/auth/callback`, `/s/[token]` (share pages), `/r/[token]` (Phase 2 recap shares).

## Routes

| Route | Purpose |
|---|---|
| `/` | Map app (single page; panels are client state + URL params) |
| `/login` | Magic-link form |
| `/settings` | Rendered as a drawer over the map, not a separate page: rating style, week start, tag manager, share links, account deletion |
| `/s/[token]` | Read-only shared list (07) |
| `/api/geocode` | Server proxy to MapTiler so the key can be restricted / rate-limited |
| `/api/export` | Server export (07) |
| `/api/recap/png` | Phase 2 |

## Layout

```
Desktop (≥768px)                              Mobile (<768px)
┌───────────────────────────────────────┐     ┌──────────────────────┐
│ [🔍 Search places…        ] [Filters] │     │ [🔍 Search…   ] [⚙︎]  │
│ [#coffee ×][★4+ ×]                    │     │ [chips scroll →]     │
│                                ┌─────┐│     │                      │
│          MAP (full bleed)      │Place││     │   MAP (full bleed)   │
│                                │Panel││     │                      │
│                                │ 400 ││     │                      │
│ [⊕ geolocate] [≡ list] [⇩ export] └─────┘│     ├──────────────────────┤
└───────────────────────────────────────┘     │ ▬ bottom sheet       │
                                              │  (peek/half/full)    │
                                              └──────────────────────┘
```

- The `MapCanvas` stays mounted at the root. Panels are siblings with `position: absolute` and use `pointer-events` carefully so the map stays draggable around them.
- **Panel controller:** a `zustand` store `ui: { panel: 'none' | 'place' | 'create' | 'list' | 'filters' | 'export' | 'settings' | 'recap' | 'discover', placeId?: string }`. The `panel` and `placeId` values also live in the URL (`?p=<id>`), so a deep link opens the drawer.
- Mobile bottom sheet: `vaul` with snap points `[0.15, 0.5, 0.95]`. When the sheet is at 0.5, the map pans the selected pin into the visible upper half using `map.easeTo` with `padding.bottom`.
- Respect `env(safe-area-inset-*)`. Floating controls are at least 44 px tap targets.
- Theme: light/dark following the system. The map style switches between MapTiler `streets-v2` and `streets-v2-dark` (or `dataviz` variants for a calmer look).

## Error & empty states
- No places yet: a centred card over the map reading "Search for a place or long-press the map to drop a pin."
- Offline: a non-blocking toast. Writes fail with a retry action. There is no queued offline sync (non-goal).
- Auth expired mid-session: silent refresh. If that fails, redirect to `/login?next=<current url>`.

## Account deletion
Settings → Delete account calls an Edge Function with the service role. It deletes the storage prefix `{user_id}/` and then `auth.admin.deleteUser`; cascades remove all rows.

## Acceptance criteria
- [ ] Logged out, `/` redirects to `/login`. After the magic link, the user lands on `/` with the map.
- [ ] A `profiles` row exists after first login.
- [ ] Opening `/?p=<placeId>` cold opens that place's drawer and centres the map on it.
- [ ] At 375 px width, nothing scrolls horizontally, the bottom sheet snaps, and the map stays interactive above the peek height.
- [ ] Lighthouse mobile performance ≥80 on `/` (map JS lazy-loaded with `next/dynamic`, `ssr: false`).
