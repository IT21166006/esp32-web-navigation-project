"use client";

import { useEffect, useRef, useState } from "react";
import type { LatLng } from "@/lib/nav";

export type Place = { label: string; lat: number; lng: number };

type Props = {
  dot: "A" | "B";
  placeholder: string;
  text: string;
  onText: (t: string) => void;
  onPick: (p: Place) => void;
  bias: LatLng | null;
  extra?: { label: string; onClick: () => void };
  disabled?: boolean;
};

export default function PlaceInput({ dot, placeholder, text, onText, onPick, bias, extra, disabled }: Props) {
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dirty) return;
    const q = text.trim();
    if (q.length < 3) {
      setResults([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const b = bias ? `&lat=${bias.lat}&lng=${bias.lng}` : "";
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}${b}`, { signal: ctrl.signal });
        const data = await res.json();
        setResults(data.results ?? []);
        setOpen(true);
      } catch {
        /* aborted or offline */
      } finally {
        setBusy(false);
      }
    }, 450);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [text, dirty, bias]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div ref={wrap} className="relative">
      <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-2 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-200">
        <span
          className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white ${
            dot === "A" ? "bg-green-600" : "bg-red-500"
          }`}
        >
          {dot}
        </span>
        <input
          value={text}
          disabled={disabled}
          onChange={(e) => {
            setDirty(true);
            onText(e.target.value);
          }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
        />
        {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />}
        {text && !disabled && (
          <button
            type="button"
            aria-label="Clear"
            className="text-slate-400 hover:text-slate-700"
            onClick={() => {
              setDirty(false);
              onText("");
              setResults([]);
            }}
          >
            ✕
          </button>
        )}
      </div>
      {open && (extra || results.length > 0) && (
        <ul className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl">
          {extra && (
            <li>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-blue-700 hover:bg-blue-50"
                onClick={() => {
                  setOpen(false);
                  setDirty(false);
                  setResults([]);
                  extra.onClick();
                }}
              >
                <span>◎</span> {extra.label}
              </button>
            </li>
          )}
          {results.map((r, i) => (
            <li key={`${r.lat}-${r.lng}-${i}`}>
              <button
                type="button"
                className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
                onClick={() => {
                  setOpen(false);
                  setDirty(false);
                  setResults([]);
                  onPick(r);
                }}
              >
                <span className="mt-0.5 text-slate-400">📍</span>
                <span className="line-clamp-2">{r.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
