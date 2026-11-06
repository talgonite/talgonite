# Talgonite client (shallot)

The new client. It reads a Dark Ages install's original `.dat` archives directly and
renders the isometric world with shallot materials, shared atlases and palette
lookups. No SquashFS, no installer output, no prebaked sprite sheets.

## Run it

```bash
cd client
cp .env.example .env        # set TALGONITE_DA_DIR
npm install
npm run dev                 # login screen at http://127.0.0.1:5173/
npm run dev                 # add ?map=1 for the demo world
```

`?map=<id>` loads that map directly from the local install with the demo
actors/effects, bypassing login. Without it the client shows the login screen.

`TALGONITE_DA_DIR` points at a directory containing `seo.dat`, `ia.dat`,
`hades.dat`, `Legend.dat`, `roh.dat` and a `maps/` folder. Both the 7.41
installer layout (`client.exe`, `khan.dat`, `khan2.dat`) and the classic layout
(`Darkages.exe`, `khanmad.dat`, `khanwad.dat`, ...) are accepted. The Vite dev
server reads the archives from disk; nothing is copied into the repo.

A non-committed `.env` can be used to point the client at a private server's
patched install without touching any game files.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server + game data middleware + TCP relay |
| `npm run build` | Production bundle |
| `npm run check` | TypeScript check |
| `npm test` | Asset/map and network tests against the configured install |
| `npm run inspect` | List archives / parse one entry |
| `npx tsx scripts/map-check.ts 1` | Build one map and print atlas/count stats |

## What works

- Original archive reader with case-insensitive entries and classic `khan*` splitting.
- EPF, MPF, SPF, EFA, HPF, HEA, PAL, palette tables, meta files and tile animations.
- Isometric map rendering: floors, walls, per-tile palettes, map dimensions and camera.
- Two draws for the whole map: one floor material and one wall material.
- Unified sprite path: one R8 atlas and one sprite material for players, creatures and items.
- Demo actors on map 1: two paper-doll players (away/towards), two animated creatures and an item.
- Four draws total for the demo scene (floor, walls, sprites, effects), plus a
  pre-tonemapping HEA darkness composite.
- Animated EFA/EPF effects from the `roh` archives, with the global effect frame table and a dedicated RGBA effect atlas.
- HEA light maps with ambient fallback; map 500 is a good example.
- Live minimap rendered by a second shallot camera on its own canvas (`attachCanvas`).
- Svelte HUD with map picker, camera state, tile/sprite counts, draw count and FPS.
- Camera pan (WASD/arrows, drag) and wheel zoom in demo mode; camera follow and
  walk input in the live session.
- Login flow: lobby → world → game server, with the Dark Ages packet cipher and
  MD5 authenticator ported from the Rust client. Golden cipher vectors are in
  `tests/network.test.ts`.
- Session entities: the local player, other players, creatures and items are
  spawned from `DisplayPlayer` / `DisplayVisibleEntities`; `RemoveEntity` and
  `CreatureWalk` update them.
- Live maps are loaded from the local `.dat` install when the server sends
  `MapInfo` (server `MapData` segments are not consumed yet).

## Networking in development

Browsers cannot open raw TCP sockets. The Vite plugin in `vite/relay.ts` exposes
`/__talgonite-relay?host=…&port=…` and pipes each WebSocket to one TCP
connection. The login screen defaults to `127.0.0.1:2610`. The relay is
dev-only and the dev server binds to loopback; do not expose it on a LAN.

## Current gaps

See [`HANDOFF.md`](HANDOFF.md) for the current state, known gaps and the next
steps. The short version: the login/session path is implemented but not yet
verified against a real server, and most game UI (character creation, inventory,
chat input, dialogs, profiles) is still missing.

## How the renderer stays efficient

There is no sprite-per-tile draw. Each map tile is an entity with:

- `Transform` — world position and depth;
- `MeshInstance` — the shared unit quad plus a cull sphere;
- `MeshMaterial` — one row in the floor or wall material table.

The row carries the atlas texel rect, palette row, dye row, size, flags and tint.
All rows of a material type share one atlas, one palette texture and one dye
texture, so shallot batches the map into one indirect draw per material type.
Palette and dye lookups happen in the fragment shader from the R8 index atlas;
there is no per-tile texture or material. The same `paletteMaterial` factory is
used for the unified player/creature/item atlas next.

Texture uploads are explicit and batched:

- floor atlas: built once per install, uploaded once;
- wall atlas: packed from only the walls used by the current map, uploaded once;
- palette atlas: all palettes used by the map in a single 256×512 RGBA8 upload;
- sprite atlas: grows lazily and uploads frame rects in batches.

Material row changes are written through shallot's material table, which uploads
only dirty ranges. Map animations update rows only when their frame interval
elapses.

## Layout

```text
src/asset/       archive, install discovery, original format parsers, cache
src/render/      palette material, atlases, map builder, map entity renderer
src/game/        camera, stats, minimap, session actors and session manager
src/network/     packet cipher, framing, protocol parsers, login flow
src/ui/          Svelte HUD and login
vite/            dev middleware that serves .dat entries and maps, plus the TCP relay
tests/           asset/map and network tests
```

See [`HANDOFF.md`](HANDOFF.md) for the current state and next steps, and
[`../SHALLOT_MIGRATION.md`](../SHALLOT_MIGRATION.md) for the full phased plan.
