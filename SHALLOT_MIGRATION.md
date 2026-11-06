# Talgonite on shallot — migration plan

The new client lives in [`client/`](client/) and targets
[shallot](https://github.com/dylanebert/shallot) 0.10 with Svelte 5 for UI. The
existing Rust/Slint client stays in place as a reference until the new client
reaches parity; this is a parallel rewrite, not a big-bang deletion.

## Current status

The first vertical slice runs:

```bash
cd client
cp .env.example .env        # set TALGONITE_DA_DIR
npm install
npm run dev                 # http://127.0.0.1:5173/?map=1
```

It reads the configured install's original `.dat` archives and renders a real
map with two draws (one floor material, one wall material), shared 8-bit
atlases, shader palette lookups, a Svelte HUD, map picking, camera pan/zoom and
map animations. The unified sprite path is running too: players, creatures and
items share one sprite atlas and one material, and EFA/EPF effects share a
dedicated RGBA atlas, so the demo scene is four draws in total. A
pre-tonemapping HEA darkness composite adds the baked light maps and ambient
fallback. A live minimap renders through a second shallot camera on its own
canvas. Parser and map tests run with `npm test`. See
[`client/README.md`](client/README.md).

The session slice is now in place as well: a browser login flow with a
WebSocket↔TCP dev relay, the Dark Ages packet cipher/MD5 authenticator (verified
byte-for-byte against the Rust reference), map-info-driven map loading from the
local install, and session-driven players/creatures/items. The login path has
not yet been exercised against a live server; see
[`client/HANDOFF.md`](client/HANDOFF.md) for the exact state, gaps and next
steps.

## Goals

- Keep the renderer's current shape: 8-bit indexed art, palette lookups in the
  shader, shared atlases, very few draw calls, data-driven batches.
- Read the original Dark Ages `.dat` archives directly. No SquashFS, no
  prebaked `.sheet.bin`/`.ktx2` installer output.
- Make private-server asset patches trivial: point the client at a different
  install directory (or set of `.dat` files).
- Use browser/DOM technology for UI (Svelte + CSS), not Slint.
- Ship Linux, Windows and macOS. Android is deferred until shallot has a
  supported mobile path.

## Decisions

| Area | Decision |
| --- | --- |
| Runtime | TypeScript, shallot ECS/app/input/UI, TypeGPU materials |
| UI | Svelte 5 mounted into shallot's DOM overlay |
| Asset source | Original `.dat` archives, parsed at runtime |
| Renderer | TypeGPU `materialType` on shallot's standard mesh renderer |
| Batching | One material type per atlas; one indirect draw for the whole map or sprite set |
| Palettes | One stacked RGBA8 palette texture; shader `textureLoad`s `(index, paletteRow)` |
| Sprite atlas | One R8 atlas for players + creatures + items, like today |
| Installer | Replaced by `GameInstall` detection; optional `.exe` extraction later |
| Old client | Kept as `src/`, `rendering/`, etc. for reference until parity |

## Why this keeps the current renderer

The Rust renderer already has the right structure. The rewrite preserves it
rather than replacing it with a generic engine sprite system:

- A single indexed atlas + one palette texture means one material and one draw
  per class of geometry.
- The per-entity UV texel rect, palette row, dye row, flags and tint live in a
  typed material row. Shallot's material tables upload only dirty rows and
  batch every row that shares a material type and atlas into one indirect draw.
- The fragment shader does palette lookup, dye mixing and distance fog; the
  material row carries the X-ray/translucency flags for the actor phase.
- Map tiles and walls are also palette-indexed; floors and walls become two
  material types, not thousands of sprite materials or draws.

The initial draw list is expected to be:

1. floor tiles (1 draw)
2. opaque walls (1 draw)
3. screen-blend walls (1 draw)
4. players + creatures + items (1 draw)
5. effects (1 draw, RGBA atlas)
6. darkness / weather / minimap (fullscreen or small batches)

## New asset pipeline

All source data comes from the Dark Ages install directory, which normally
contains `client.exe` and these archives:

`cious.dat`, `hades.dat`, `ia.dat`, `khan.dat`, `khan2.dat`, `Legend.dat`,
`misc.dat`, `national.dat`, `roh.dat`, `seo.dat`, `setoa.dat`.

Each `.dat` is the original archive: a `u32` entry count, then `(u32 address,
13-byte name)` records, then a final `u32` end address, then concatenated entry
data. Names are case-insensitive; entries keep their original extensions.

The formats we parse directly:

| Asset | Source entry | Parser |
| --- | --- | --- |
| Floor tiles | `seo.dat` `TILEA.BMP` / `TILEAS.BMP` | raw 56×27 indexed tiles |
| Floor palette table | `seo.dat` `mptpal.tbl` | text ranges → palette id |
| Floor palettes | `seo.dat` `mptNNNN.pal` | 256 × RGB888 |
| Floor animations | `seo.dat` `gndani.tbl` | text sequences |
| Walls | `ia.dat` `stcNNNNN.hpf` / `stsNNNNN.hpf` | HPF (LZW-style) + 28-wide indexed strips |
| Wall palette table | `ia.dat` `stcpal.tbl` / `stspal.tbl` | text ranges → palette id |
| Wall palettes | `ia.dat` `stcNNNN.pal` / `stsNNNN.pal` | 256 × RGB888 |
| Wall animations | `ia.dat` `stcani.tbl` / `stsani.tbl` | text sequences |
| Wall flags | `ia.dat` `sotp.dat` | one byte per wall id |
| Light maps | `seo.dat` `NNNNNN.hea` | HEA RLE |
| Player parts | `khan.dat`/`khan2.dat`, or classic `khan{m,w}{ad,eh,im,ns,tz}.dat` | EPF |
| Player palettes | `khanpal.dat` / `khan.dat`, `pal{L}.pal`, `pal{L}_m.tbl`, `pal{L}_f.tbl` | PAL + text |
| Player emotes | `khan*.dat` emote entries | EPF |
| Creatures | `hades.dat` `MNSnnn.MPF` | MPF |
| Creature palettes | `hades.dat` `mnsnnn.pal` | PAL |
| Items | `Legend.dat` `itemNNN.epf` | EPF |
| Item palettes | `Legend.dat` `item.pal` / item table | PAL + text |
| Effects | `roh.dat` `efctNNN.epf`, `efctNNN.tbl`, palettes | EPF/EFA + text |
| Dyes | `Legend.dat` `color0.tbl` | text colour table |
| Metafiles | install `metafile/*` | original MetaFile format |

The old installer's only lasting job was converting these into squashfs
entries. The new client reads the originals, so a private server's patched
`.dat` just works.

### Asset access abstraction

The browser cannot read arbitrary files, so `client` defines a `GameSource`:

- `http` (development): a Vite middleware reads the install directory on disk
  and serves `GET /game-data/<archive>/<entry>` and a catalog.
- `node` (tests, tools): direct filesystem access.
- `bundle` (release/native): assets copied or packed at build time.

This keeps parsing identical across environments and leaves room for a future
File System Access / drag-and-drop source.

## Renderer design

### Coordinate system

World space is isometric pixels, `+x` right, `+y` down, exactly as today:

```
iso(x, y) = ((x - y) * 28, (x + y) * 14)
```

The camera is an orthographic pixel-space camera. Depth uses reversed-Z
(`depthCompare: "greater"`, clear 0) to match shallot's main pass. Each instance
gets a depth in `[0, 1)` derived from `x + y + layer`; larger means nearer.

### Material rows

Every tile or sprite is an entity with a shared quad, a `Transform` for position
and depth, and a material row. The row schema is intentionally small:

| Field | Type | Meaning |
| --- | --- | --- |
| `size` | `vec2f` | quad size in pixels |
| `uvOrigin` | `vec2u` | first atlas texel |
| `uvSize` | `vec2u` | atlas region size in texels |
| `paletteRow` | `u32` | palette row in the shared palette texture |
| `dyeRow` | `i32` | dye row, or `-1` |
| `flags` | `u32` | XRay/translucent/overlay bits |
| `tint` | `vec3f` | additive per-row tint |

The vertex shader scales the shared unit quad by `size` and transforms it with
the entity's `Xform`. The fragment shader uses `textureLoad` for both the R8
index atlas and the RGBA palette row, so there is no filtering, no mip
ambiguity, and no sampler state to keep in sync. Shallot's material table owns
row uploads and dirty-range batching; the map renderer never builds a raw
instance buffer.

### Shader

`client/src/render/palette-material.ts` defines one `materialType` per atlas
(floor, wall, unified sprites, later effects) using TypeGPU's TypeScript shader
DSL. The shared shader does:

1. `textureLoad` the R8 atlas at `uvOrigin + local` (clamped to `uvSize - 1`)
2. discard index 0
3. `textureLoad` the palette row
4. optional dye sample and mix
5. distance desaturation
6. X-ray ellipse + Bayer dither
7. additive camera/instance tint

Opaque and screen-blend walls use shallot's `AlphaMode` rows, so shallot
chooses the pipeline variant and transparent ordering. There is no raw WGSL
fallback in the new client.

### Atlases

| Atlas | Format | Size | Contents |
| --- | --- | --- | --- |
| floor | `r8unorm` | 7168 × (ceil(tiles/128) × 27) | `TILEA.BMP` sliced 128 wide |
| wall | `r8unorm` | 2048 × 4096 | 28-wide HPF strips, packed by height |
| sprite | `r8unorm` | 4096 × 4096 | player/creature/item frames, shelf-packed and growable |
| palette | `rgba8unorm-srgb` | 256 × 4096 | stacked 256-colour palettes |
| dye | `rgba8unorm-srgb` | 256 × 256 | `color0.tbl` entries |

Map atlases are built when a map loads; sprite/sheet atlases grow lazily. All
batches share the palette and dye textures, so their bind groups differ only in
the diffuse atlas.

### Draw grouping

- Floors: one instance range, one draw.
- Opaque walls: one instance range, one draw.
- Screen-blend walls: one range, drawn after opaque with a second pipeline.
- Players/creatures/items: one unified instance range, one draw, using the
  shared sprite atlas and stacked palette rows.
- Effects: separate RGBA atlas and pipeline.

No per-sprite material, mesh, or draw call is created.

## ECS model

```text
GameMap      { id, width, height, bytes }
Camera2D     { position, zoom, target }
Actor        { tileX, tileY, direction, animation, frameProgress }
PlayerPiece  { slot, spriteId, color, zPriority }
Creature     { spriteId, animation, ... }
Item         { spriteId, color, spawnOrder }
```

Render extraction is a draw-group system that diff-writes instance arrays. The
scene renderer itself is retained-mode and only rebuilds ranges that changed.

## Phases

### Phase 0 — scaffold ✅

- `client/` Vite + shallot + Svelte project.
- `runApp` bootstrap, camera, dev HUD, data source, typecheck/test scripts.
- Migration document.

### Phase 1 — asset foundation ✅

- DataArchive reader, byte reader.
- Parsers: EPF, MPF, SPF, EFA, HPF, HEA, PAL, palette tables, MetaFile, tile
  animation, effect table, colour table.
- `GameInstall` discovery (`TALGONITE_DA_DIR`, common paths).
- Node/HTTP sources and Vite dev middleware.
- Parser tests against real archives when present.

### Phase 2 — map vertical slice ✅

- Map bytes + dimensions, floor/wall extraction.
- Floor tile atlas, wall strip atlas, palette atlas.
- TypeGPU palette material, floor/wall material types, camera pan/zoom.
- Floor/wall animations and screen-blend walls.

### Phase 3 — unified sprites (in progress)

- ✅ Shared R8 sprite atlas with shelf packing and one batched upload per sheet.
- ✅ Player part resolution for the classic `khanmad.dat`/`khanwad.dat` split
  and the `khan.dat`/`khan2.dat` naming fallbacks.
- ✅ Player paper doll: layers, z priority, flipping and player palette/dye rows.
- ✅ Creatures: MPF frames, anchoring, creature palette rows and standing animation.
- ✅ Items: EPF sheets, 266-per-file mapping and item palette rows.
- ✅ One sprite material type, one atlas, one draw; per-frame row updates.
- ✅ Session-driven player/creature/item spawning from server packets.
- ⬜ Hover tint, X-ray and the dedicated translucent-player composite.
- ⬜ Walk/idle animation state and smooth movement interpolation for session actors.

### Phase 4 — atmosphere (in progress)

- ✅ Darkness: HEA light maps, ambient fallback and a pre-tonemapping composite.
- ⬜ Lantern masks and dynamic light sources in the darkness uniform.
- ⬜ Weather: snow/rain screen-space instances.
- ✅ Minimap: a second shallot camera on its own canvas.
- ⬜ Minmap parity: the original dual-grid atlas, fog and marker icons.
- ✅ Effects: EFA/EPF sheets, effect table sequences and a dedicated RGBA atlas.

### Phase 5 — UI and shell (in progress)

- ✅ Svelte login screen (server/port, character, password, stage/error state).
- ✅ Session bar with map, position, actor count and log out.
- ⬜ Svelte screens: server list, character selection/creation, chat, inventory,
  dialogs, boards, profile, menus.
- Port the backend-as-source pattern: Rust `state_bridge` equivalents become
  typed Svelte stores / resource snapshots.
- Input: keyboard, mouse, gamepad through shallot `Devices`.

### Phase 6 — networking and game state (in progress)

- ✅ Browser WebSocket↔TCP dev relay.
- ✅ Packet cipher/MD5 authenticator, framing and the login handshake ported
  from `network/` and `packets/`, with Rust golden-vector tests.
- ✅ Login/session flow, map-info loading from local `.dat`, entity/event
  pipeline for players, creatures, items, movement and chat messages.
- ⬜ Live-server integration testing and the remaining packets (metadata,
  server map segments, effects, inventory, dialogs).
- ⬜ Port ECS logic from `src/ecs` to shallot components/systems.

### Phase 7 — install and desktop

- `GameInstall` detects existing installs; optional `.exe` (WISE/Da741) payload
  extraction so a fresh user can point at `client.exe`.
- Shallot desktop builds (`wry`/CEF) for Linux, Windows, macOS.
- Bundle/copy the required asset subset; keep the "point at a private server"
  override.

### Phase 8 — parity and hardening

- Rendering snapshot tests (headless WebGPU) against the Rust reference.
- Performance budget: draw calls, instance upload bytes, atlas memory.
- Remove the Rust client only after feature parity is accepted.

## Risks and open questions

- **Shallot API churn.** Pin `@dylanebert/shallot` and keep render integration
  confined to `client/src/render`.
- **Native packaging.** Shallot's desktop shell runs a webview; WebGPU support
  varies by platform. Linux portable/CEF is the safest target. Verify early.
- **Android.** Shallot has no documented Android target; treat mobile as out of
  scope until it does.
- **Exact colour/alpha fidelity.** The old client composited through Slint. The
  new path goes through shallot's linear scene target and tonemapping; palette
  textures are sRGB and final presentation is display-encoded, but we still need
  snapshot comparisons for EFA add/screen blends and translucent players.
- **Large maps.** Instance buffers and map building need chunking for very
  large maps; start with one buffer and measure.
