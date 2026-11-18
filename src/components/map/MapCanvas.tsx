"use client";
import maplibregl, { type GeoJSONSource, type MapGeoJSONFeature } from "maplibre-gl";
import { useEffect, useMemo, useRef } from "react";
import { camera, loadCamera, saveCamera, useTheme } from "@/lib/map/camera";
import { drawPin, parsePinId, pinId, type Theme } from "@/lib/map/pins";
import { AFTER_HOURS, buildStyle, PAPER } from "@/lib/map/style";
import { primaryTag, type Draft, type Place, type Tag } from "@/lib/types";

export interface MapPick {
  lat: number;
  lng: number;
  /** basemap POI name, when the user tapped a label */
  name?: string;
}

interface Props {
  places: Place[];
  tagsById: Map<string, Tag>;
  selectedId: string | null;
  poppedId?: string | null;
  draft?: Draft | null;
  flyTo?: { lat: number; lng: number; zoom?: number; nonce: number } | null;
  /** fit to these on first load when no saved camera exists */
  fitTo?: Place[];
  readOnly?: boolean;
  /** extra bottom padding (px) so pins aren't hidden behind the mobile sheet */
  bottomInset?: number;
  onSelect?: (id: string | null) => void;
  onPick?: (pick: MapPick) => void;
  onDraftMove?: (lat: number, lng: number) => void;
}

const NEUTRAL = "#B4AB9B";

function toFeatures(places: Place[], tagsById: Map<string, Tag>, theme: Theme) {
  return {
    type: "FeatureCollection" as const,
    features: places.map((p) => {
      const tag = primaryTag(p, tagsById);
      return {
        type: "Feature" as const,
        id: p.id,
        geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
        properties: {
          id: p.id,
          name: p.name,
          icon: pinId({
            color: tag?.color ?? NEUTRAL,
            hollow: p.status === "want_to_go",
            emoji: tag?.icon ?? "",
            star: p.rating === 5,
            theme,
          }),
          size: 0.85 + (p.rating ?? 0) * 0.05,
          rank: p.rating ?? 0,
        },
      };
    }),
  };
}

function addLayers(map: maplibregl.Map, theme: Theme) {
  const ink = theme === "dark" ? "#F3EDE1" : "#1C1B19";
  const paper = theme === "dark" ? "#24221F" : "#F5F0E6";
  map.addSource("places", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
    cluster: true,
    clusterRadius: 44,
    clusterMaxZoom: 13,
  });
  const clusterRadius: maplibregl.ExpressionSpecification = ["step", ["get", "point_count"], 16, 10, 20, 50, 25, 100, 30];
  map.addLayer({
    id: "cluster-shadow", type: "circle", source: "places", filter: ["has", "point_count"],
    paint: { "circle-color": ink, "circle-radius": clusterRadius, "circle-translate": [3, 3], "circle-opacity": theme === "dark" ? 0.4 : 1 },
  });
  map.addLayer({
    id: "clusters", type: "circle", source: "places", filter: ["has", "point_count"],
    paint: { "circle-color": paper, "circle-radius": clusterRadius, "circle-stroke-color": ink, "circle-stroke-width": 2 },
  });
  map.addLayer({
    id: "cluster-count", type: "symbol", source: "places", filter: ["has", "point_count"],
    layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 13 },
    paint: { "text-color": ink },
  });
  map.addLayer({
    id: "pins", type: "symbol", source: "places", filter: ["!", ["has", "point_count"]],
    layout: {
      "icon-image": ["get", "icon"],
      "icon-size": ["get", "size"],
      "icon-anchor": "bottom",
      "icon-allow-overlap": true,
      "symbol-sort-key": ["get", "rank"],
    },
  });
  map.addLayer({
    id: "pin-selected", type: "symbol", source: "places", filter: ["==", ["get", "id"], ""],
    layout: {
      "icon-image": ["get", "icon"],
      "icon-size": ["*", ["get", "size"], 1.3],
      "icon-anchor": "bottom",
      "icon-allow-overlap": true,
      "text-field": ["get", "name"],
      "text-font": ["Noto Sans Italic"],
      "text-size": 14,
      "text-anchor": "top",
      "text-offset": [0, 0.4],
      "text-allow-overlap": true,
    },
    paint: { "text-color": ink, "text-halo-color": paper, "text-halo-width": 2 },
  });
}

export default function MapCanvas(props: Props) {
  const theme = useTheme();
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const draftMarker = useRef<maplibregl.Marker | null>(null);
  const cb = useRef(props);
  cb.current = props;
  const themeRef = useRef(theme);

  const data = useMemo(() => toFeatures(props.places, props.tagsById, theme), [props.places, props.tagsById, theme]);
  const dataRef = useRef(data);
  dataRef.current = data;

  // ── mount ──
  useEffect(() => {
    if (!el.current) return;
    const saved = props.readOnly ? null : loadCamera();
    const map = new maplibregl.Map({
      container: el.current,
      style: buildStyle(themeRef.current === "dark" ? AFTER_HOURS : PAPER),
      center: saved ? [saved.lng, saved.lat] : [camera.lng, camera.lat],
      zoom: saved?.zoom ?? 2,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;

    map.on("styleimagemissing", (e) => {
      const spec = parsePinId(e.id);
      if (spec && !map.hasImage(e.id)) map.addImage(e.id, drawPin(spec, 2), { pixelRatio: 2 });
    });

    let fitted = !!saved;
    map.on("style.load", () => {
      addLayers(map, themeRef.current);
      (map.getSource("places") as GeoJSONSource).setData(dataRef.current);
      const sel = cb.current.selectedId ?? "";
      map.setFilter("pin-selected", ["==", ["get", "id"], sel]);
      map.setFilter("pins", ["all", ["!", ["has", "point_count"]], ["!=", ["get", "id"], sel]]);
      const fit = cb.current.fitTo ?? cb.current.places;
      if (!fitted && fit.length) {
        fitted = true;
        const b = new maplibregl.LngLatBounds();
        fit.forEach((p) => b.extend([p.lng, p.lat]));
        map.fitBounds(b, { padding: 70, maxZoom: 14, duration: 0 });
      }
    });

    map.on("moveend", () => {
      const c = map.getCenter();
      if (!cb.current.readOnly) saveCamera({ lat: c.lat, lng: c.lng, zoom: map.getZoom() });
      else Object.assign(camera, { lat: c.lat, lng: c.lng, zoom: map.getZoom() });
    });

    map.on("click", async (e) => {
      const hits: MapGeoJSONFeature[] = map.queryRenderedFeatures(e.point, {
        layers: ["pin-selected", "pins", "clusters"].filter((l) => map.getLayer(l)),
      });
      const hit = hits[0];
      if (hit?.layer.id === "clusters") {
        const src = map.getSource("places") as GeoJSONSource;
        const zoom = await src.getClusterExpansionZoom(hit.properties.cluster_id as number);
        map.easeTo({ center: (hit.geometry as GeoJSON.Point).coordinates as [number, number], zoom: zoom + 0.5 });
        return;
      }
      if (hit) {
        cb.current.onSelect?.(hit.properties.id as string);
        return;
      }
      if (cb.current.readOnly) {
        cb.current.onSelect?.(null);
        return;
      }
      const poi = map.queryRenderedFeatures(
        [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]],
        { layers: ["poi"] },
      )[0];
      if (poi) {
        const [lng, lat] = (poi.geometry as GeoJSON.Point).coordinates;
        const p = poi.properties;
        cb.current.onPick?.({ lat, lng, name: (p["name:en"] ?? p.name_en ?? p.name) as string });
        return;
      }
      cb.current.onSelect?.(null);
    });

    // long-press (touch) / right-click (desktop) → drop a pin
    let pressTimer: ReturnType<typeof setTimeout> | undefined;
    const cancelPress = () => clearTimeout(pressTimer);
    map.on("touchstart", (e) => {
      if (cb.current.readOnly || e.originalEvent.touches.length > 1) return cancelPress();
      const { lat, lng } = e.lngLat;
      pressTimer = setTimeout(() => {
        navigator.vibrate?.(10);
        cb.current.onPick?.({ lat, lng });
      }, 500);
    });
    map.on("touchend", cancelPress);
    map.on("touchmove", cancelPress);
    map.on("movestart", cancelPress);
    map.on("contextmenu", (e) => {
      if (!cb.current.readOnly) cb.current.onPick?.({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    });

    for (const layer of ["pins", "pin-selected", "clusters"]) {
      map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
    }

    return () => {
      cancelPress();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── theme switch ──
  useEffect(() => {
    if (themeRef.current === theme) return;
    themeRef.current = theme;
    mapRef.current?.setStyle(buildStyle(theme === "dark" ? AFTER_HOURS : PAPER), { diff: false });
  }, [theme]);

  // ── data ──
  useEffect(() => {
    const src = mapRef.current?.getSource("places") as GeoJSONSource | undefined;
    src?.setData(data);
  }, [data]);

  // ── selection ──
  useEffect(() => {
    const map = mapRef.current;
    if (map?.getLayer("pin-selected")) map.setFilter("pin-selected", ["==", ["get", "id"], props.selectedId ?? ""]);
    if (map?.getLayer("pins")) map.setFilter("pins", ["all", ["!", ["has", "point_count"]], ["!=", ["get", "id"], props.selectedId ?? ""]]);
  }, [props.selectedId]);

  // ── fly ──
  useEffect(() => {
    const f = props.flyTo;
    const map = mapRef.current;
    if (!f || !map) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.flyTo({
      center: [f.lng, f.lat],
      zoom: Math.max(f.zoom ?? 15, map.getZoom()),
      duration: reduce ? 0 : 900,
      padding: { top: 80, bottom: props.bottomInset ?? 0, left: 0, right: window.innerWidth >= 768 ? 420 : 0 },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.flyTo?.nonce]);

  // ── draft marker ──
  useEffect(() => {
    const map = mapRef.current;
    const d = props.draft;
    if (!map) return;
    if (!d) {
      draftMarker.current?.remove();
      draftMarker.current = null;
      return;
    }
    if (!draftMarker.current) {
      const node = document.createElement("div");
      node.innerHTML = `
        <div class="anim-drop" style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;cursor:grab">
          <div style="font:600 12px var(--font-sans);background:var(--accent);color:var(--accent-ink);border:1.5px solid var(--ink);border-radius:999px;padding:3px 10px;box-shadow:2px 2px 0 var(--ink);margin-bottom:6px;white-space:nowrap;transform:rotate(-3deg)">New spot?</div>
          <div style="width:30px;height:30px;border-radius:50% 50% 50% 4px;transform:rotate(-45deg);background:var(--paper);border:2px solid var(--ink);box-shadow:3px 3px 0 var(--ink);display:grid;place-items:center">
            <div style="width:9px;height:9px;border-radius:99px;background:var(--accent);border:1.5px solid var(--ink)"></div>
          </div>
        </div>`;
      draftMarker.current = new maplibregl.Marker({ element: node, anchor: "bottom", draggable: true })
        .setLngLat([d.lng, d.lat])
        .addTo(map);
      draftMarker.current.on("dragend", () => {
        const ll = draftMarker.current!.getLngLat();
        cb.current.onDraftMove?.(ll.lat, ll.lng);
      });
    } else {
      draftMarker.current.setLngLat([d.lng, d.lat]);
    }
  }, [props.draft]);

  // ── pop animation on save ──
  useEffect(() => {
    const map = mapRef.current;
    const p = props.places.find((x) => x.id === props.poppedId);
    if (!map || !p) return;
    const node = document.createElement("div");
    node.style.cssText =
      "width:56px;height:56px;border-radius:999px;border:3px solid var(--accent);pointer-events:none;" +
      "animation:pop-ring 650ms var(--ease-pop) forwards";
    const m = new maplibregl.Marker({ element: node, anchor: "center", offset: [0, -22] }).setLngLat([p.lng, p.lat]).addTo(map);
    const t = setTimeout(() => m.remove(), 700);
    return () => {
      clearTimeout(t);
      m.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.poppedId]);

  // maplibre's CSS forces `position: relative` on the container (unlayered, so it beats Tailwind),
  // so position an outer wrapper and let the map fill it.
  return (
    <div className="absolute inset-0">
      <div ref={el} className="h-full w-full" aria-label="Map of your places" role="application" />
    </div>
  );
}
