"use client";
import { useEffect, useState } from "react";
import type { Theme } from "./pins";

/** Last known map centre, shared without re-rendering React (search proximity bias). */
export const camera = { lat: 40.72, lng: -73.99, zoom: 11 };

const KEY = "spotted.camera";

export function loadCamera(): { lat: number; lng: number; zoom: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return v && typeof v.lat === "number" ? v : null;
  } catch {
    return null;
  }
}

export function saveCamera(c: { lat: number; lng: number; zoom: number }) {
  Object.assign(camera, c);
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {}
}

export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => setTheme(mq.matches ? "dark" : "light");
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  return theme;
}

export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371e3;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
