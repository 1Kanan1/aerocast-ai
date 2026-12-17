# Optimization Log

Measured performance, quota, and footprint changes made to AeroCast AI, grouped
by layer. Reverted experiments stay recorded so we do not re-introduce them
blindly.

## Map & Frontend Rendering

| Commit | Change | Measured Result |
| --- | --- | --- |
| `16dab17` | Replaced 100-200 animated 60 fps SVG wind groups with prebuilt canvas paths at ~12 fps | Idle CPU (station selected, headless Chrome software render): **~27% -> ~11% of a core** |
| `5ff9e32`, `7bc3e9c`, `ebc4d40` | Carried overlay via CSS transform during pan/zoom, paused wind strokes mid-gesture, rebuilt only after `>10%` zoom settle | Over 9 LA-basin stations: **1,188 strokes/s at rest -> 99 strokes** over a 1 s drag; **17 ms p95** pan/zoom frame time, 0 long tasks |
| `a8b4787`, `68edf60` | Shared 240-blob radar tile cache across overlapping stations and prefetched tiles for up to 3 offered stations | First radar echo on click: **0.8-1.4 s cold -> 72 ms** |
| `81c9950` | Added 256-entry, 15-minute LRU/TTL memory cache in `fetchWeatherGrid` | Revisited stations and timeline scrubs draw immediately with **0** Open-Meteo refetches |
| `3adb776` | Paused wind canvas timer on `visibilitychange` / `document.hidden` | Background tabs drop to **0** canvas repaints |
| `2026-12-17` | Enabled `compression()` middleware (Brotli/Gzip) and `fingerprint: !isDevelopment` immutable `/assets/*` caching in Remix 3.5 | Direct `server.ts` `/` HTML: **92,095 B -> 16,984 B (`br`, -81.6%)**; production `/assets/*` switched from `no-cache` to `public, max-age=31536000, immutable` |
| `2026-12-17` | Deferred `maplibre-gl.css` out of global `<head>`, added `preconnect`/`preload`/`modulepreload` on `/`, parallelized MapLibre + OpenFreeMap style fetch, moved no-JS fallback into `<noscript>`, added immutable `/vendor/*` cache headers, and capped Brotli quality to 6 | Local `zlib.brotliCompressSync` on `maplibre-gl.mjs`: **1,036.6 ms -> 12.5 ms (-98.8%, 83x faster)** at 270 KB vs 241 KB; `/vendor/maplibre/*` now serves `public, max-age=31536000, immutable`; non-map routes drop `maplibre-gl.css` completely |

## LLM Latency & Quota

| Commit | Change | Measured Result |
| --- | --- | --- |
| `39688f9` -> `023d199` | Replaced serial failover (stalled models burned >25 s before a 9.6 s backup) and full parallel fan-out with **EWMA-ordered 1.5 s hedged requests** (`alpha = 0.3`, `1500 ms` prior) | Fast primary replies call **1 provider instead of all 5**; slow/failed rungs fail over within **1.5 s** |
| `91cb083` | Reused one module-level `httpx.AsyncClient` closed on FastAPI shutdown | Eliminated per-call DNS + TLS handshakes across provider rungs |
| `0b0c353` | Dropped serial pre-answer `classify_scope()` LLM call; kept deterministic verdict regexes and claim validation | Removed **1 full serial LLM round-trip** from every `/ask` and `/area/ask` |
| `42f7bac`, `c27bb12` *(reverted in `0b0c353`)* | 15-minute in-memory AI answer cache keyed on `(brief_hash, question)` | Cut repeat asks to **~1 ms**, but broke the UI **Regenerate** button by replaying identical answers; removed in favor of `15/min` per-IP rate limiting |

## Backend & PostgreSQL

| Commit | Change | Measured Result |
| --- | --- | --- |
| `d478a81`, `4fe375a` | Batched station lookups in `area_brief()` and `resolve` (`ANY(:icaos)` + single pre-parsed advisory fetch); folded 48 h METAR/TAF history into the same queries | Area briefs: **`3 * N` sequential queries -> 3 batched queries** regardless of station density; `resolve` code/candidate lookups: **1 round-trip each** |
| `1d6a8a0` | Ran independent METAR, TAF, and advisory queries concurrently with `asyncio.gather` | Station detail, brief, and area brief: **3 sequential DB waits -> 1 parallel wait** |
| `17de333` | Added daily `prune_history` job (31 d METARs, 7 d TAFs/advisories/PIREPs, 14 d `ingest_runs`) | Bounds steady-state DB growth to **~3.0-4.5 GB** instead of unbounded growth |

## Docker & Production Footprint

| Commit | Change | Measured Result |
| --- | --- | --- |
| `fe664b2`, `9e66a18` | Multi-stage Alpine builds (`bun:1-alpine` + `node:26.13.0-alpine`), BuildKit cache mounts, non-root runtime, pruned `.venv`/`node_modules` tests, `.pyi` stubs, C headers, and source maps | Combined `api` + `web` image size: **650 MB -> 512 MB (-138 MB, -21%)** with zero app code changes |
