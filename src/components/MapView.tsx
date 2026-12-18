"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLng, Route } from "@/lib/nav";

type Props = {
  route: Route | null;
  start: LatLng | null;
  dest: LatLng | null;
  picked: LatLng | null;
  user: LatLng | null;
  heading: number;
  navigating: boolean;
  fitKey: number;
  centerKey: number;
  onMapClick: (p: LatLng) => void;
};

const pin = (color: string, label: string) =>
  L.divIcon({
    className: "",
    iconSize: [30, 40],
    iconAnchor: [15, 38],
    html: `<div style="position:relative;width:30px;height:40px">
      <div style="position:absolute;left:3px;top:0;width:24px;height:24px;border-radius:50% 50% 50% 0;background:${color};transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,.4)"></div>
      <div style="position:absolute;left:3px;top:0;width:24px;height:24px;display:grid;place-items:center;color:#fff;font:700 12px sans-serif">${label}</div></div>`,
  });

const userIcon = (navigating: boolean, heading: number) =>
  L.divIcon({
    className: "",
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    html: navigating
      ? `<div style="width:40px;height:40px;transform:rotate(${heading}deg);transition:transform .4s">
          <svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="18" fill="rgba(26,115,232,.15)"/>
          <path d="M20 6 L30 31 L20 25 L10 31 Z" fill="#1a73e8" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/></svg></div>`
      : `<div style="width:40px;height:40px;display:grid;place-items:center">
          <div style="width:44px;height:44px;border-radius:50%;background:rgba(26,115,232,.18);position:absolute"></div>
          <div style="width:18px;height:18px;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.5);position:relative"></div></div>`,
  });

export default function MapView({
  route,
  start,
  dest,
  picked,
  user,
  heading,
  navigating,
  fitKey,
  centerKey,
  onMapClick,
}: Props) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayer = useRef<L.LayerGroup | null>(null);
  const markerLayer = useRef<L.LayerGroup | null>(null);
  const userMarker = useRef<L.Marker | null>(null);
  const clickRef = useRef(onMapClick);
  const navRef = useRef(navigating);
  const wasNav = useRef(false);

  useEffect(() => {
    clickRef.current = onMapClick;
  }, [onMapClick]);
  useEffect(() => {
    navRef.current = navigating;
  }, [navigating]);

  // init
  useEffect(() => {
    if (!elRef.current || mapRef.current) return;
    const map = L.map(elRef.current, { zoomControl: false, attributionControl: true }).setView([23.78, 90.4], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    if (window.matchMedia("(min-width: 640px)").matches) L.control.zoom({ position: "topright" }).addTo(map);
    routeLayer.current = L.layerGroup().addTo(map);
    markerLayer.current = L.layerGroup().addTo(map);
    map.on("click", (e: L.LeafletMouseEvent) => clickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // route line
  useEffect(() => {
    const map = mapRef.current;
    const layer = routeLayer.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!route) return;
    const pts = route.coords.map((c) => [c.lat, c.lng] as [number, number]);
    L.polyline(pts, { color: "#0b4fb3", weight: 10, opacity: 0.9 }).addTo(layer);
    L.polyline(pts, { color: "#4285f4", weight: 6, opacity: 1 }).addTo(layer);
  }, [route]);

  // fit route on demand
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !route || fitKey === 0) return;
    map.fitBounds(
      L.latLngBounds(route.coords.map((c) => [c.lat, c.lng] as [number, number])),
      { padding: [60, 60], paddingTopLeft: [60, 200] as L.PointExpression },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // markers
  useEffect(() => {
    const layer = markerLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (start) L.marker([start.lat, start.lng], { icon: pin("#34a853", "A") }).addTo(layer);
    if (dest) L.marker([dest.lat, dest.lng], { icon: pin("#ea4335", "B") }).addTo(layer);
    if (picked) L.marker([picked.lat, picked.lng], { icon: pin("#5f6368", "•") }).addTo(layer);
  }, [start, dest, picked]);

  // user marker + follow
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!user) {
      userMarker.current?.remove();
      userMarker.current = null;
      return;
    }
    const icon = userIcon(navigating, heading);
    if (!userMarker.current) {
      userMarker.current = L.marker([user.lat, user.lng], { icon, zIndexOffset: 1000 }).addTo(map);
    } else {
      userMarker.current.setLatLng([user.lat, user.lng]);
      userMarker.current.setIcon(icon);
    }
    if (navigating) {
      if (!wasNav.current) map.setView([user.lat, user.lng], 17, { animate: true });
      else map.panTo([user.lat, user.lng], { animate: true, duration: 0.8 });
    }
    wasNav.current = navigating;
  }, [user, heading, navigating]);

  // recenter on user
  useEffect(() => {
    const map = mapRef.current;
    if (!map || centerKey === 0 || !user) return;
    map.setView([user.lat, user.lng], Math.max(map.getZoom(), 15), { animate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerKey]);

  return <div ref={elRef} className="absolute inset-0 z-0" />;
}
