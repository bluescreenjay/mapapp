import type { StyleSpecification, ExpressionSpecification } from "maplibre-gl";

/** "Paper" basemap over OpenFreeMap (OpenMapTiles schema). See specs/10-visual-design.md. */
export interface MapPalette {
  land: string;
  water: string;
  park: string;
  wood: string;
  building: string;
  road: string;
  roadMajor: string;
  casing: string;
  path: string;
  label: string;
  labelMuted: string;
  halo: string;
  rail: string;
}

export const PAPER: MapPalette = {
  land: "#F5F0E6",
  water: "#CFE0E3",
  park: "#DCE5C8",
  wood: "#D3DDBE",
  building: "#E7DFCF",
  road: "#FFFFFF",
  roadMajor: "#F6DDB4",
  casing: "#D9CFBD",
  path: "#B9AE99",
  label: "#3A3631",
  labelMuted: "#8C8475",
  halo: "#F5F0E6",
  rail: "#CFC5B3",
};

export const AFTER_HOURS: MapPalette = {
  land: "#191816",
  water: "#1F2A2E",
  park: "#1F2620",
  wood: "#1C241D",
  building: "#24221F",
  road: "#34312C",
  roadMajor: "#4A3F2E",
  casing: "#191816",
  path: "#4D4840",
  label: "#E5DED0",
  labelMuted: "#8F887B",
  halo: "#191816",
  rail: "#2E2B27",
};

const NAME: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]];
const FONT = ["Noto Sans Regular"];
const FONT_BOLD = ["Noto Sans Bold"];
const FONT_ITALIC = ["Noto Sans Italic"];

const z = (stops: [number, number][]): ExpressionSpecification =>
  ["interpolate", ["exponential", 1.5], ["zoom"], ...stops.flat()] as unknown as ExpressionSpecification;

export function buildStyle(c: MapPalette): StyleSpecification {
  const major = ["motorway", "trunk", "primary"];
  const mid = ["secondary", "tertiary"];
  const minor = ["minor", "service"];

  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      omt: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": c.land } },
      {
        id: "landcover-wood", type: "fill", source: "omt", "source-layer": "landcover",
        filter: ["in", ["get", "class"], ["literal", ["wood", "forest"]]],
        paint: { "fill-color": c.wood, "fill-opacity": 0.7 },
      },
      {
        id: "landcover-grass", type: "fill", source: "omt", "source-layer": "landcover",
        filter: ["in", ["get", "class"], ["literal", ["grass", "meadow", "farmland"]]],
        paint: { "fill-color": c.park, "fill-opacity": 0.5 },
      },
      {
        id: "landuse-green", type: "fill", source: "omt", "source-layer": "landuse",
        filter: ["in", ["get", "class"], ["literal", ["cemetery", "pitch", "playground", "garden"]]],
        paint: { "fill-color": c.park, "fill-opacity": 0.6 },
      },
      { id: "park", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": c.park } },
      { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": c.water } },
      {
        id: "waterway", type: "line", source: "omt", "source-layer": "waterway",
        paint: { "line-color": c.water, "line-width": z([[8, 0.5], [16, 3]]) },
      },
      {
        id: "building", type: "fill", source: "omt", "source-layer": "building", minzoom: 14,
        paint: { "fill-color": c.building, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, 1] },
      },
      // roads: casing then fill
      {
        id: "road-casing", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12,
        filter: ["in", ["get", "class"], ["literal", [...major, ...mid, ...minor]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": c.casing, "line-width": z([[12, 1], [14, 4], [18, 24]]) },
      },
      {
        id: "path", type: "line", source: "omt", "source-layer": "transportation", minzoom: 14,
        filter: ["in", ["get", "class"], ["literal", ["path", "track"]]],
        paint: { "line-color": c.path, "line-width": 1.2, "line-dasharray": [1, 2] },
      },
      {
        id: "rail", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12,
        filter: ["==", ["get", "class"], "rail"],
        paint: { "line-color": c.rail, "line-width": 1.5, "line-dasharray": [3, 3] },
      },
      {
        id: "road-minor", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12,
        filter: ["in", ["get", "class"], ["literal", minor]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": c.road, "line-width": z([[12, 0.5], [14, 2.5], [18, 20]]) },
      },
      {
        id: "road-mid", type: "line", source: "omt", "source-layer": "transportation", minzoom: 9,
        filter: ["in", ["get", "class"], ["literal", mid]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": c.road, "line-width": z([[9, 0.5], [14, 3.5], [18, 24]]) },
      },
      {
        id: "road-major", type: "line", source: "omt", "source-layer": "transportation", minzoom: 5,
        filter: ["in", ["get", "class"], ["literal", major]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": c.roadMajor, "line-width": z([[5, 0.5], [10, 1.5], [14, 5], [18, 28]]) },
      },
      // labels
      {
        id: "water-name", type: "symbol", source: "omt", "source-layer": "water_name",
        layout: { "text-field": NAME, "text-font": FONT_ITALIC, "text-size": 12, "text-letter-spacing": 0.1 },
        paint: { "text-color": c.labelMuted, "text-halo-color": c.water, "text-halo-width": 1 },
      },
      {
        id: "road-name", type: "symbol", source: "omt", "source-layer": "transportation_name", minzoom: 15,
        layout: {
          "symbol-placement": "line", "text-field": NAME, "text-font": FONT, "text-size": 11,
          "text-letter-spacing": 0.04,
        },
        paint: { "text-color": c.labelMuted, "text-halo-color": c.halo, "text-halo-width": 1.5 },
      },
      {
        id: "poi", type: "symbol", source: "omt", "source-layer": "poi", minzoom: 16,
        filter: ["has", "name"],
        layout: { "text-field": NAME, "text-font": FONT, "text-size": 11, "text-max-width": 8 },
        paint: { "text-color": c.labelMuted, "text-halo-color": c.halo, "text-halo-width": 1.5 },
      },
      {
        id: "place-neighbourhood", type: "symbol", source: "omt", "source-layer": "place", minzoom: 12, maxzoom: 16,
        filter: ["in", ["get", "class"], ["literal", ["suburb", "neighbourhood", "quarter"]]],
        layout: {
          "text-field": ["upcase", NAME], "text-font": FONT, "text-size": 11,
          "text-letter-spacing": 0.15, "text-max-width": 8,
        },
        paint: { "text-color": c.labelMuted, "text-halo-color": c.halo, "text-halo-width": 1.5 },
      },
      {
        id: "place-town", type: "symbol", source: "omt", "source-layer": "place", minzoom: 8, maxzoom: 14,
        filter: ["in", ["get", "class"], ["literal", ["town", "village"]]],
        layout: { "text-field": NAME, "text-font": FONT, "text-size": 13 },
        paint: { "text-color": c.label, "text-halo-color": c.halo, "text-halo-width": 1.5 },
      },
      {
        id: "place-city", type: "symbol", source: "omt", "source-layer": "place", maxzoom: 13,
        filter: ["==", ["get", "class"], "city"],
        layout: { "text-field": NAME, "text-font": FONT_BOLD, "text-size": z([[4, 12], [10, 18]]) },
        paint: { "text-color": c.label, "text-halo-color": c.halo, "text-halo-width": 2 },
      },
      {
        id: "place-country", type: "symbol", source: "omt", "source-layer": "place", maxzoom: 6,
        filter: ["==", ["get", "class"], "country"],
        layout: {
          "text-field": ["upcase", NAME], "text-font": FONT_BOLD, "text-size": 12, "text-letter-spacing": 0.2,
        },
        paint: { "text-color": c.labelMuted, "text-halo-color": c.halo, "text-halo-width": 2 },
      },
    ],
  };
}
