# Handoff — shallot client

This is the working state of the TypeScript rewrite in `client/`. The Rust client
in the repository root remains the reference and is still the only client with
full game functionality.

## Run and verify

```bash
cd client
cp .env.example .env        # TALGONITE_DA_DIR=/path/to/Dark Ages
npm install
npm run dev                 # login screen at http://127.0.0.1:5173/
npm run dev                 # add ?map=1 for the self-contained demo world
npm run check
npm test
npm run build
```

`?map=<id>` bypasses login and loads that map from the local install with the
demo actors/effects. This is the fastest way to work on rendering without a
server.

Last verified locally:

- `npm run check` — clean.
- `npm test` — 20 tests passing (9 asset/map, 11 network).
- `npm run build` — succeeds.
- Browser smoke test: login screen renders; `?map=1` shows 2500 floors, 897
  walls, 19 sprites, 2 effects, 4 draws and no page errors.

## Layout

```text
client/
  src/asset/        .dat archive reader, format parsers, HTTP/node sources, cache
  src/render/       TypeGPU materials, atlases, map builder, sprites, effects, darkness
  src/game/         camera, stats, minimap, game data, session actors, session manager
  src/network/      packet crypto, framing, protocol parsers, login flow
  src/ui/           Svelte 5 HUD/login
  vite/             dev middleware: .dat entries and the WebSocket↔TCP relay
  tests/            asset/map and network tests
```

## Rendering state

- Floor and wall tiles are bulk-written `MapMaterialSource` rows, not
  `Materials.add` per tile. A whole map spawns in ~60 ms and renders in two
  draws (plus sprites/effects).
- Shared atlases: floor (`r8unorm`), wall (`r8unorm`), one unified sprite atlas
  (`r8unorm`), effect atlas (`rgba8unorm-srgb`), stacked palette atlas and dye
  atlas.
- The `paletteMaterial` TypeGPU material is reused by floor, wall, sprite and
  effect materials. Row fields: size, UV texel rect, palette row, dye row,
  flags, tint.
- Player paper doll, creature idle animation, items and EFA/EPF effects all use
  the unified sprite/effect paths.
- HEA darkness is a pre-tonemapping `EffectPass`; the minimap is a second
  shallot camera on its own canvas.
- Map textures, darkness textures and minimap entities are destroyed when a map
  is replaced so repeated map changes do not leak.
- Sprite palette uploads are incremental: only newly appended palette rows are
  written to the palette texture.

## Networking state

- Browser → raw TCP is impossible, so `vite/relay.ts` exposes
  `/__talgonite-relay?host=...&port=...`. Each WebSocket is one TCP connection.
  It is dev-only and only reachable from the loopback-bound dev server.
- `src/network/cipher.ts` ports the Rust XOR stream cipher, MD5 authenticator,
  normal/special-key modes and packet ordinal/random handling. It is verified
  byte-for-byte against the Rust implementation (golden vectors in
  `tests/network.test.ts`).
- `src/network/transport.ts` handles TCP chunk reassembly and packet framing.
- `src/network/protocol.ts` has the client/server opcode subset, encryption
  classification and parsers for connection info, redirects, login messages,
  map info, user id, location, visible entities, players and remove-entity.
- `src/network/login.ts` runs lobby → world → game-server login, including
  version, redirect, login notices/homepage prelude and the login packet.
- `src/game/session.ts` owns the game connection, dispatches heartbeat/tick,
  map, entity, chat and walk packets, loads the map from the local `.dat`
  archives, follows the local player with the camera and sends walk/turn input.
- `src/game/session-actors.ts` spawns/despawns session-driven players, creatures
  and items. It keeps the server display data so actors can be re-spawned when
  they move.
- The Svelte HUD now has a login overlay (server/port/character/password), stage
  messages, errors, a session bar and log out; the old stats card stays in demo
  mode.

## Known gaps and cautions

- The live login flow has not been exercised against a real server in this
  environment. The crypto, framing and login packet bytes are verified against
  the Rust reference and unit tests, but the first live integration test is the
  next thing to do.
- Server `MapData` segments are ignored; the client always loads the matching
  local `lodNNN.map`. This is intentional (original `.dat` files are the asset
  source), but it means a private server with patched map data needs a file
  override.
- Server-provided metadata checksums, map download/checksum validation and
  `MapLoadComplete` handling are not implemented. The client also always asks
  the lobby for server id `0` rather than showing a server list.
- No character creation, world list, inventory, spells, chat input, dialogs,
  boards or profiles yet. Only server messages are surfaced as `lastMessage`.
- Session player movement is optimistic on `ClientWalkResponse`; rejected walks
  are handled only by not moving, and there is no walk animation yet. Other
  players/creatures are re-spawned on `CreatureWalk`; smooth interpolation is
  not implemented.
- Server `Animation`/`BodyAnimation` effects are not spawned in the session;
  only the demo effects animate. Those demo effects are anchored to the two demo
  player tiles; the effect anchoring formulas match the Rust reference (EFA
  `left/top - center`, EPF `sheet centre + frame offset - 27`).
- Player name tags, health bars, hover names, targeting and X-ray/translucency
  flags are not rendered.
- Movement keys are global (`window` keydown) and remain active while the page
  has focus. Typing in the login form stops once connected, but a chat input
  will need to suppress game keys.
- The relay accepts any host/port reachable from the dev machine. Keep the dev
  server bound to loopback; do not expose it on a LAN interface.

## Next steps

1. Run the login flow against a private server and fix packet/sequence issues
   found in `src/game/session.ts`.
2. Add walk/idle animations for session players and smooth interpolation for
   other actors.
3. Spawn server `Animation` effects on the effect atlas.
4. Add name tags and chat input/output.
5. Port the remaining UI screens (server list, character select/create,
   inventory, skills/spells, dialogs, profile, boards).
6. Replace local-map fallback with server map data caching when needed.
7. Keep snapshot/visual tests against the Rust reference for palette, alpha,
   lighting and player layering.

## Notes for the next agent

- Start with `client/README.md` and `SHALLOT_MIGRATION.md`; this file is the
  current-state snapshot.
- Do not reintroduce per-tile `Materials.add` for map tiles; use
  `MapMaterialSource`.
- Keep the network crypto in `src/network` and add a golden-vector test for any
  change. The Rust reference is `network/src/cipher.rs` and
  `packets/src/`.
- Demo behavior is intentionally kept behind `?map=`; login is the default path.
