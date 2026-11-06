# Development Guide

This file provides architectural context and development guidelines for AI assistants and developers working in this repository.

## Project Overview

Talgonite is a Rust-based game client for [Darkages](https://www.darkages.com). The architecture separates concerns into three distinct layers: Bevy for game logic (ECS only), a standalone wgpu rendering library, and Slint for UI.

## New shallot client

A parallel TypeScript rewrite lives in `client/`. It reads the original Dark
Ages `.dat` archives directly, uses shallot ECS + TypeGPU materials, and serves
UI with Svelte. The Rust/Slint client remains the reference until the rewrite
reaches parity.

```bash
cd client
cp .env.example .env     # set TALGONITE_DA_DIR to a Dark Ages install
npm install
npm run dev              # http://127.0.0.1:5173/?map=1
npm test
```

Architecture decisions, the asset mapping and the remaining phases are in
`SHALLOT_MIGRATION.md`; client-specific commands and layout are in
`client/README.md`.

## Build Commands

```bash
cargo build                    # Debug build (opt-level=1, deps at opt-level=3)
cargo build --release          # Release build (LTO, single codegen unit)
cargo test                     # Run all tests including rendering snapshots
cargo insta review             # Review snapshot test changes
```

Requires mold linker on Linux. WGPU validation disabled via `.cargo/config.toml`.

## Comment Style

Comments are a last resort; the code is the primary source of truth.

- Never restate what the code does ("Uploads the per-frame camera pose..."). If
  a comment is needed to understand a line, fix the names or structure instead.
- Don't document differences with, or behavior inherited from, the reference
  client. This is not a reimplementation diary.
- Module docs: at most a few lines. A binary-format table is only warranted if
  the parse code is genuinely hard to follow.
- Doc comments on public items: one line unless there is a real contract to
  pin down (e.g., a Rust struct that must stay byte-compatible with a WGSL
  uniform).
- Keep comments only where the code hides something non-obvious:
  coordinate-space conversions, magic constants, format quirks,
  layout/alignment invariants, or a deliberate deviation from the obvious
  approach (e.g., avoiding an optional device feature).
- In tests, comments may annotate fixture data; they should not narrate the
  assertions.

Rule of thumb: if deleting a comment loses no information, delete it.

## Inspecting Game Data

The installed game archive lives at `~/.local/share/Talgonite/data.squashfs`. It is a SquashFS v4.0
little-endian image (`backhand`'s `le_v4_0` kind) compressed with zstd (level 3, 8 KiB blocks), written by
the installer. Use the
`unsquashfs-backhand` CLI (from the `backhand-cli` toolchain, already on PATH) instead of
writing probe code:

```bash
unsquashfs-backhand -l ~/.local/share/Talgonite/data.squashfs               # list entries
unsquashfs-backhand -d /tmp/squashfs-out --path-filter /ia/sotp.dat \
    ~/.local/share/Talgonite/data.squashfs                                   # extract one entry
```

Paths use the same layout the game code reads (`ia/...`, `seo/...`), e.g. `ia/sotp.dat`,
`ia/stcani.tbl`, `seo/mpt.tbl.bin`.

## Tracing Performance

Timing is done with `tracing` spans (the standard Rust approach) and viewed as a Chrome trace:

```bash
TALGONITE_TRACE=1 cargo run          # writes talgonite-trace.json in the cwd
TALGONITE_TRACE=/tmp/trace.json cargo run
```

Then open the JSON with https://ui.perfetto.dev or `chrome://tracing` to see nested
durations as a flame chart. What gets recorded:

- A `talgonite.app_run` span covering the whole session, so the trace always has a
  time ruler.
- Every Bevy ECS system, via the `trace` feature on the `bevy` dependency.
- Explicit `#[tracing::instrument]` spans on the load/decode/entity paths:
  archive reads (`SquashfsArchive::get_file`, `get_files_parallel`), map prepare/bind
  (`MapRenderer::prepare_map`; `bind_map` splits into `bind_map.tile_atlas`,
  `tile_palette`, `floor_palettes`, `tile_batch`, `wall_atlas`, `wall_palette`,
  `wall_palettes`, `wall_batches`, `assemble`), player sprite preload/decode
  (`preload_player_sprites` with `player_sprites.finalize_batch`, per-sprite
  `stage_player_sheet`, batched GPU uploads as `texture_atlas.upload_batch`
  with per-slot `texture_atlas.allocate_slot`; sheets are pre-packed by the
  installer - see `installer::sheet_processor`),
  collision parse (`MapCollisionData::from_map_bytes`),
  asset-store init (`PlayerAssetStore`/`CreatureAssetStore`/`ItemAssetStore`/
  `EffectManager::new`), and entity construction (`handle_map_set_info`,
  `spawn_display_entities`, `spawn_display_player`).

Capture only exists in debug/dev builds. When it's active you'll see
`Chrome trace recording enabled - exit the app to flush ... trace_file=...` at startup,
and `Flushing Chrome trace to disk` on exit. If you don't see the startup line, you're
running a release/dist binary (compiled out by design) or `TALGONITE_TRACE` isn't set.
The file is written to the process working directory, so check where you launched the
binary from. To extend coverage, add `#[tracing::instrument(level = "info", skip_all, ...)]`
to the function you care about and it will appear in the same trace.

## Debug Console

`cargo run --features debug` opens a second Slint window with live per-frame
metrics: ECS update/draw time, render-pass and submit counts, scene instance
counts, instance-buffer GPU writes with dedup skips, Slint property sets (sent
vs attempted), model rebuilds, texture handoffs, and the top systems by CPU
time (which need Bevy's `debug` feature for real names). Counters live in
`FrameMetrics` (`src/resources.rs`); instance traffic is counted in the
rendering crate (`InstanceBatchStats`) and folded into last-frame values by
`finish_frame_metrics` in the `Last` schedule. Log lines can be pushed from any
system via `DebugLog::push`.

Release/dist builds compile the instrumentation out entirely: `tracing` is built with
`release_max_level_warn`, so info-level spans and events (all timing spans plus `info!`
logs) expand to nothing, and the chrome layer is `debug_assertions`-gated, so it doesn't
exist in release binaries. `warn!`/`error!` logs are still compiled in release.

## Architecture

### The Three Layers

**Bevy (ECS only, no rendering)**

- Game state machine (Loading, MainMenu, InGame)
- Entity management (players, creatures, items, effects)
- Game logic systems (pathfinding, movement, animation state)
- Event routing and input processing
- System scheduling via `GameSet` phases

**rendering crate (standalone wgpu, no Bevy dependency)**

- Pure graphics library that could work without Bevy
- Manages GPU resources, textures, shaders, batching
- Scene rendering: map tiles, walls, players, creatures, items, effects
- Isometric coordinate system conversion
- Instance batching for efficient GPU rendering

**Slint (owns the window and wgpu context)**

- Creates and owns the wgpu Device/Queue
- Provides GPU context to the game renderer (not vice versa)
- Renders all UI (login, inventory, chat, dialogs)
- Composites game texture with UI overlay
- Handles window events, forwards input to Bevy via channels

### Frame Flow

```
Slint rendering_notifier(BeforeRendering)
    │
    ├─► Bevy app.update()
    │      ├─ ECS systems process game logic
    │      └─ RenderSync phase: sync_*_to_renderer systems
    │         extract entity state into GPU instance buffers
    │
    ├─► draw_frame() (Bevy Last schedule)
    │      ├─ Render map, items, creatures, players, effects
    │      └─ Send rendered texture to Slint via FrameChannels
    │
    └─► Slint composites game texture + UI, displays to screen
```

### Workspace Crates

| Crate          | Purpose                                                         |
| -------------- | --------------------------------------------------------------- |
| **talgonite**  | Main app: ECS systems, Slint bridge, session management         |
| **rendering**  | Standalone wgpu renderer (no Bevy dependency)                   |
| **packets**    | Protocol definitions (100+ packet types in server/ and client/) |
| **network**    | Async networking, packet encryption/decryption                  |
| **formats**    | Game file parsers (EFA, EPF, MPF, HPF for Darkages archives)    |
| **game-ui**    | Slint UI definitions (.slint files) and Rust bindings           |
| **game-input** | Unified keyboard/gamepad input abstraction                      |
| **installer**  | Builds the game data archive (SquashFS `data.squashfs`) from the DA client exe |
| **game-types** | Shared types (hotbar, settings)                                 |

### Key Source Files

| File                                | Purpose                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------- |
| `src/slint_plugin.rs`               | Slint window bridge: rendering_notifier callback, frame exchange              |
| `src/webui/`                       | UI bridge (no Slint dependency): state resources, inbound dispatch, event bridges, login pipeline |
| `src/slint_support/state_bridge.rs`| Slint-specific UI state sync on top of the `webui` bridge                   |
| `src/ecs/systems/rendering.rs`      | Syncs ECS state to GPU batches each frame                                       |
| `src/ecs/plugin.rs`                 | System ordering via GameSet phases                                              |
| `src/session/runtime.rs`            | Network session, login flow, main game loop                                     |
| `rendering/src/scene/mod.rs`        | Scene pipeline, depth texture, bind groups                                      |
| `rendering/src/shaders/shader.wgsl` | Main vertex/fragment shaders                                                    |

### ECS System Ordering

Systems run in `GameSet` phases (defined in `src/ecs/plugin.rs`):

```
EventProcessing → Spawning → Despawning → Movement → Physics → Animation → Camera → RenderSync → Effects
```

The `RenderSync` phase is critical - it extracts ECS entity state into GPU instance buffers before `draw_frame()` runs in Bevy's Last schedule.

### Input Flow

- **Keyboard**: Slint captures → queued via channels → Bevy ButtonInput
- **Gamepad**: Directly through Bevy's gilrs integration (bypasses Slint)
- See `src/input/README.md` for the unified input system documentation

### Settings

Stored in platform data directory (`~/.local/share/Talgonite/` on Linux) as TOML files.

## Slint UI Guidelines

### Avoiding Binding Loops

Binding loops occur when property A depends on B, which depends on A. Avoid by:

- Don't set `height: child.preferred-height` — use layouts with padding instead
- Don't reference `root.height/width` in nested elements — use fixed values
- Don't mix `height` and `max-height` on the same element
- Don't reference `parent` dimensions in conditionally rendered elements

### Useful Patterns

```slint
// Hover states with animation
Rectangle {
    animate background { duration: 100ms; }
    touch := TouchArea { mouse-cursor: pointer; }
    states [ hover when touch.has-hover: { background: #ffffff10; } ]
}

// Multi-state button background (pressed → hover → default)
background: touch.pressed ? #fff3 : touch.has-hover ? #fff1 : #fff0;

// Bidirectional binding for inputs
LineEdit { text <=> root.input-text; }

// Iteration with index (for grids)
for entry[idx] in list: Rectangle { row: Math.floor(idx / 2); }

// Symmetric padding shorthand
padding-right: self.padding-left;

// Nine-slice panel images
Image { source: @image-url("panel.png", nine-slice(16)); colorize: #b08869; }

// Pixel art scaling (2x)
Image {
    width: self.source.width * 1phx * 2;
    image-rendering: pixelated;
}

// Manual centering (when layout won't work)
Icon { x: (parent.width - self.width) / 2; y: (parent.height - self.height) / 2; }

// Empty Rectangle as layout spacer
Rectangle { }
```

### General Tips

- Prefer layouts over manual positioning
- Use fixed dimensions for dialogs/popups
- Drop shadows only work on Rectangle (wrap Images in a Rectangle)

### State Management

- Keep UI state in dedicated globals (e.g., `NpcDialogState`, `PopupState`) rather than one giant `GameState`
- Export globals from `scene.slint` to make them available in Rust
- Use callbacks for user actions, properties for data display

## Data-Driven UI Philosophy

To ensure a robust and maintainable UI, follow the "Backend-as-Source" pattern:

- **Minimal Slint Logic**: Avoid calculating business logic in `.slint` files. If you find yourself using `idx + 1` or filtering arrays in Slint, that logic belongs in the Rust `state_bridge.rs` or ECS systems.
- **Pre-populated Models**: Initialize models (like inventory grids) in Rust with all constant metadata (IDs, slot indices) even for empty slots. Slint should only be responsible for rendering what it is given.
- **Dumb Components**: UI components should be "dumb" observers of state. If a value is needed for an action (like a slot index), it should be a property passed from the data model, not derived from the view's layout or iteration index.
- **Sync over Computation**: Prefer syncing a pre-computed value from Rust over using complex bindings or expressions in Slint.
