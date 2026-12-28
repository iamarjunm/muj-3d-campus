# Manipal University Jaipur (MUJ) — Walkable 3D Campus & GHS Digital Twin

An interactive, real-scale walkable 3D digital twin of **Manipal University Jaipur (MUJ)** and **Good Host Spaces (GHS)** hostels built with **Next.js 15**, **TypeScript**, and **Three.js**.

Built directly from real OpenStreetMap building footprints, road networks, sports pitches, and campus tour video references — complete with solid wall collisions, multi-floor interiors, day/sunset/night lighting, ambient chill audio, and interactive campus mini-games.

## Highlights & Landmarks

### Academic Campus
- **MUJ Main Gate 2** — Four-pillar mustard-ochre gatehouse with white chhatris, animated boom barriers, aligned flush along the widened Dehmi Kalan road, and pedestrian **biometric face-scan lanes** inside the center arch.
- **The Saffron Dome Building & Atrium** — Raised 1.2m plinth with North, South VIP, and East exterior stairs; double-height interior rotunda with a walkable 22-step marble staircase to the 2nd-floor circular mezzanine balcony.
- **Central Library (Internal Access)** — Entered exclusively from inside the Dome Atrium via the enclosed gallery, featuring crimson core walls, illuminated reading pods, bookshelves, and study desks.
- **New Knowledge Centre** — Enterable multi-story glass-curtain library wrapped in vertical charcoal louver fins and cantilevered overhang.
- **Grand Staircase** — Solid twin terracotta-runner staircase rising to a standalone open-air chhatri rooftop viewing terrace.
- **Old Mess Food Court** — Separate two-story open-air yellow-column food court pavilion (Tea Post, Nescafé, Chaat & Maggi, Amul Parlour, Stationery & Xerox).
- **Dr. Ramdas Pai Amphitheatre (AB2)** — 7-tier semicircular sandstone seating bowl, circular stage, silver aluminum overhead truss arch, 3-arch ochre backdrop, bougainvillea planters, and open side entryways.
- **Central Engineering Workshop** — Mustard-ochre industrial hall with 4 saw-tooth pitched skylight bays and rolling shutter doors.
- **Covered Student Subway (Underpass)** — Sunken block-print pedestrian underpass connecting the academic side and GHS hostels, complete with security booth, scalloped arch, and biometric entry lane.

### GHS (Good Host Spaces)
- **Open-Sky GHS Main Gate** — Mustard-ochre piers crowned with 4-sided royal-blue `GHS` lightboxes, `24°C` LED board, wrought-iron gates, adjacent amber-yellow biometric flap-barrier station, and sealed perimeter fencing.
- **TEDx Chowk & Central Street** — Widened asphalt junction with painted road emblem, curved striped curbs, floodlight pole, and colonnade shopfronts including **Pizza Baker's** (with projecting circular blade sign), **Burger Farm**, **Degree Cafe**, **Rim Zim**, **Belgian Waffle Co.**, **SBI ATM**, and **BABA Food Court**.
- **Blue Spring Mess & Gym** — Enterable open-air ground-floor dining hall (maroon Warli-art columns, circular ceiling medallions, yellow tables) with internal stairs to the single enclosed 1st-floor gym.
- **Blue Dove Mess & Gym** — Enterable open-air ground-floor dining hall (coral stencil columns with TVs, peacock garden mural, red geometric ceiling lattice, yellow chairs) with accessible stainless ramp and internal stairs to the enclosed 1st-floor gym.

### Interactive Features & Controls
- **Move**: `W A S D` / Arrow Keys · **Sprint**: `Shift` · **Jump**: `Space`
- **Look**: Click & drag or click canvas for pointer lock
- **Modes**: `V` Drone Fly · `F` E-Scooter · `T` Teleport Map Drawer · `P` Photo Mode
- **Audio**: `B` Toggle Chill Campus Music · `M` Mute / Unmute
- **Mini-Games & Collectibles**:
  - **8 Spinning Golden MUJ Medallions** scattered across campus & GHS (HUD tracker + chime)
  - **B1 Basketball Free-Throw Challenge** with live streak scoring
  - Toggleable **Oneiros Festival Concert Stage** & **Day / Sunset / Night** time-of-day slider

## Performance Architecture
- **2-Light Dynamic Pooling** — Evaluates only the 2 nearest interior/ambient `PointLight`s per frame instead of 20+ lights across every pixel.
- **On-Demand Shadow Mapping** — `1024×1024` `PCFShadowMap` rebaked only when moving >12m, switching time of day, or toggling concert mode.
- **Instanced Batching & Frozen Static Matrices** — Fences, trees, books, dining chairs, street furniture, and planters are batched via `InstancedMesh`.
- **Staged Pre-Warming Loader** — Yields to browser paint across build stages and pre-warms WebGL shaders across 4 campus sightlines before revealing the canvas.
- **Damped Physics & Camera** — Sub-stepped continuous collision resolution prevents wall tunneling while exponential damping smooths look rotation and stair elevation transitions.

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Production Build

```bash
npx tsc --noEmit
npm run build
npm run start
```

## Deploying to Vercel
This project is a 100% static Next.js 15 App Router build (`next.config.ts` uses `images: { unoptimized: true }` with no server-side APIs or secret environment variables). Push to GitHub and import directly into Vercel with the default Next.js preset.

## Tech Stack
- **Next.js 15.5** (App Router, TypeScript)
- **React 19**
- **Three.js** (WebGL, custom GLSL sky dome, procedural canvas PBR textures)
- **Lucide React** icons

## License
MIT
