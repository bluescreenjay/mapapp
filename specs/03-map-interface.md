# 03 — Map Interface

## Goal
A fast full-screen map where you can find any place, drop a pin and see your saved places styled by tag, rating and status.

## Components

| Component | Responsibility |
|---|---|
| `MapCanvas` | MapLibre instance (`react-map-gl/maplibre`), style, controls, sources/layers, click handling |
| `SearchBar` | Geocoding autocomplete; also fuzzy-searches *your own* places first |
| `PinLayer` | GeoJSON source + cluster/circle/symbol layers for saved places |
| `DraftPin` | Temporary marker for a not-yet-saved location |
| `MapControls` | Geolocate, zoom (desktop only), style toggle, recenter-on-all-pins |

## Interactions

| Action | Result |
|---|---|
| Type in search | Debounce 250 ms. Section 1 lists **your places** (client-side fuzzy match with `fuse.js` over name/address/tags). Section 2 lists **geocoder results** via `/api/geocode?q=&proximity=<map center>`. Section 3 (if the Google key is configured) lists Google Autocomplete POIs |
| Select your place | `flyTo` the place and open its drawer |
| Select a geocoder/POI result | `flyTo`, show `DraftPin`, open the **Create** panel prefilled with name, address and coords (and `google_place_id` for a Google result) |
| Long-press (mobile, 500 ms) / right-click (desktop) on the map | Reverse-geocode → `DraftPin` + Create panel. If reverse geocoding fails, name = "Dropped pin" |
| Tap a POI label on the basemap | Query rendered features on the POI layer → same as selecting a POI result (free POI capture) |
| Tap a saved pin | Open the place drawer and highlight the pin (bigger halo) |
| Tap a cluster | `easeTo` the cluster expansion zoom |
| Drag a `DraftPin` | Adjust coords before saving. In edit mode, "Move pin" makes a saved pin draggable |

## Pin rendering

Use **GeoJSON source + style layers, not DOM markers**. This stays smooth at 5k points.

```ts
<Source id="places" type="geojson" data={filteredFC}
        cluster clusterRadius={40} clusterMaxZoom={13}>
  <Layer id="clusters"      type="circle" filter={['has','point_count']} … />
  <Layer id="cluster-count" type="symbol" filter={['has','point_count']} … />
  <Layer id="pin-halo"      type="circle" filter={['==',['get','id'], selectedId]} … />
  <Layer id="pin"           type="circle" filter={['!',['has','point_count']]} paint={pinPaint} />
  <Layer id="pin-icon"      type="symbol" layout={{ 'icon-image': ['coalesce',['get','tag_icon'],'dot'] }} />
  <Layer id="pin-label"     type="symbol" minzoom={14} layout={{ 'text-field': ['get','name'] }} />
</Source>
```

**Visual encoding**

| Channel | Encodes | Rule |
|---|---|---|
| Fill colour | primary tag | `primary_tag_color`, falling back to a neutral grey when there is no tag |
| Fill style | status | visited = solid fill. want_to_go = white fill + coloured 2.5 px stroke (hollow) |
| Size | rating | radius `6 + rating` (null → 6). Must Go (5) also gets a small ★ badge via a second symbol layer |
| Icon | primary tag icon | Lucide icon rasterised to SDF sprite at build time (`scripts/build-sprites.ts`), tinted white |

A settings toggle, "Colour pins by rating", switches the fill colour to a 5-step sequential ramp instead of tag colour.

Icons: register only the icons that tags actually use. Load them with `map.addImage(name, img, { sdf: true })` on `styleimagemissing`.

## Data flow
1. On mount: `useQuery(['places'], rpc('places_geojson'))` → raw FeatureCollection.
2. `useFilteredPlaces()` (06) memoises the filtered FeatureCollection, which is passed as the source data.
3. Mutations (04) optimistically patch the query cache, so the pin moves or changes colour instantly.
4. Initial camera: the bounds of all pins (padding 60). With no pins, use browser geolocation; if that's denied, use the `home_city` geocode; if that's missing, show the world view.
5. Persist the last camera (`center, zoom`) in `localStorage` (inside try/catch) and restore it on return visits instead of the fit-bounds.

## Geocoding proxy (`/api/geocode`)
- `GET ?q=&proximity=lng,lat&types=poi,address,place&limit=8` → MapTiler forward geocode.
- `GET ?reverse=lng,lat` → MapTiler reverse.
- Rate limit per user: 60 requests per minute (Upstash Ratelimit or a simple in-memory limiter for single-region deployments).
- Normalised response: `{ id, name, address, lng, lat, category?, source: 'maptiler' | 'google', google_place_id? }`.

## Performance budgets
- Map interactive in <2.5 s on mid-tier mobile (4G).
- Filtering 5k features and updating the source in <50 ms (`setData` with a pre-indexed array, no re-fetch).
- No React re-render of `MapCanvas` on drawer typing. Map state lives in refs and the zustand store.

## Accessibility
- The search box is a combobox (ARIA) with keyboard navigation.
- The list view (06) is the accessible alternative to the canvas. Every pin is reachable there.
- Pin colours keep ≥3:1 contrast against the basemap: white halo stroke on fills.

## Acceptance criteria
- [ ] Searching "blue bottle" near SF shows your matching places first, then POIs. Selecting a POI opens Create prefilled.
- [ ] Long-press at a random spot opens Create with a reverse-geocoded address.
- [ ] Tapping a basemap POI label opens Create with that POI's name.
- [ ] Pins visibly differ by tag colour, hollow/solid status and rating size. Clusters expand on tap.
- [ ] 5,000 seeded pins pan and zoom at ~60 fps on a 2021 laptop.
