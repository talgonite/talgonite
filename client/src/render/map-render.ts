import type { Resource, System, World } from "@dylanebert/shallot";
import {
    type MeshHandle,
    MeshInstance,
    MeshMaterial,
    Meshes,
    Transform,
} from "@dylanebert/shallot";
import {
    AlphaModeCode,
    CullModeCode,
    materialTypeId,
} from "@dylanebert/shallot/standard/rendering";
import { PaletteAtlas, type AtlasImage } from "./atlas";
import {
    FloorMaterial,
    MapTextures,
    PaletteTextures,
    WallMaterial,
} from "./palette-material";
import type { BuiltMap, MapAnimationData, MapTileData } from "./map";
import { createTexture } from "./textures";
import {
    FloorSource,
    WallSource,
    type MapMaterialRow,
    type MapMaterialSource,
} from "./map-material";

const QUAD_VERTICES = new Float32Array([
    0, 0, 0, 0, 0, 0, 1, 0,
    1, 0, 0, 1, 0, 0, 1, 0,
    1, 1, 0, 1, 0, 0, 1, 1,
    0, 1, 0, 0, 0, 0, 1, 1,
]);
const QUAD_INDICES = new Uint32Array([0, 1, 2, 0, 2, 3]);

export interface RenderedTile {
    readonly eid: number;
    readonly source: MapMaterialSource;
    readonly row: number;
    readonly data: MapTileData;
    top: number;
    height: number;
    readonly bottom: number;
}

export interface RuntimeAnimation {
    readonly data: MapAnimationData;
    readonly tiles: { readonly rendered: RenderedTile; frame: number }[];
    elapsed: number;
}

export interface MapRendererState {
    mesh: MeshHandle;
    tiles: RenderedTile[];
    animations: RuntimeAnimation[];
}

export const MapRenderer: Resource<MapRendererState> = {
    create: () => ({ mesh: 0 as unknown as MeshHandle, tiles: [], animations: [] }),
};


export function uploadMapTextures(world: World, map: BuiltMap) {
    const palette = map.paletteAtlas.image();
    const textures = world.resource(MapTextures);
    textures.floor?.destroy();
    textures.wall?.destroy();
    const paletteTextures = world.resource(PaletteTextures);
    paletteTextures.palette?.destroy();
    paletteTextures.dye?.destroy();

    const paletteTexture = createTexture(world, palette, "rgba8unorm-srgb", "talgonite-palette");
    const dye = new Uint8Array(256 * 256 * 4);
    const dyeTexture = createTexture(
        world,
        { width: 256, height: 256, data: dye },
        "rgba8unorm-srgb",
        "talgonite-dye",
    );

    textures.floor = createTexture(world, map.floorAtlas, "r8unorm", "talgonite-floor");
    textures.wall = createTexture(world, map.wallAtlas.image, "r8unorm", "talgonite-wall");

    paletteTextures.palette = paletteTexture;
    paletteTextures.dye = dyeTexture;
}

export function clearMap(world: World): void {
    const state = world.resource(MapRenderer);
    for (const tile of state.tiles) world.destroy(tile.eid);
    state.tiles.length = 0;
    state.animations.length = 0;
}

export function spawnMap(world: World, map: BuiltMap) {
    const state = world.resource(MapRenderer);
    if (!state.mesh)
        state.mesh = world.resource(Meshes).add({
            name: "talgonite-quad",
            vertices: QUAD_VERTICES,
            indices: QUAD_INDICES,
        });
    state.tiles.length = 0;
    state.animations.length = 0;

    const floorSource = world.resource(FloorSource);
    const wallSource = world.resource(WallSource);
    const floorRows: MapMaterialRow[] = [];
    const wallRows: MapMaterialRow[] = [];

    for (const tile of map.tiles) {
        const rows = tile.kind === "floor" ? floorRows : wallRows;
        rows.push({
            size: [tile.width, tile.height],
            uvOrigin: tile.uvOrigin,
            uvSize: tile.uvSize,
            paletteRow: tile.paletteRow,
            blend: tile.blend,
        });
    }
    floorSource.reset(floorRows);
    wallSource.reset(wallRows);

    const floorType = materialTypeId(world, FloorMaterial);
    const wallType = materialTypeId(world, WallMaterial);
    let floorRow = 0;
    let wallRow = 0;

    for (const tile of map.tiles) {
        const source = tile.kind === "floor" ? floorSource : wallSource;
        const row = tile.kind === "floor" ? floorRow++ : wallRow++;
        const eid = world.create();
        world.add(eid, Transform, { translation: [tile.left, -tile.top, tile.z] });
        world.add(eid, MeshInstance, {
            mesh: state.mesh,
            cullBounds: [
                tile.width / 2,
                -tile.height / 2,
                0,
                Math.hypot(tile.width, tile.height) / 2,
            ],
        });
        world.add(eid, MeshMaterial, {
            type: tile.kind === "floor" ? floorType : wallType,
            material: row,
            alphaMode: tile.blend ? AlphaModeCode.Blend : AlphaModeCode.Opaque,
            alphaCutoff: 0.5,
            cullMode: CullModeCode.None,
        });
        state.tiles.push({
            eid,
            source,
            row,
            data: tile,
            top: tile.top,
            height: tile.height,
            bottom: tile.top + tile.height,
        });
    }

    for (const animation of map.animations) {
        const tiles = animation.instances.flatMap((instance) => {
            const rendered = state.tiles[instance.tile];
            return rendered ? [{ rendered, frame: instance.frame }] : [];
        });
        state.animations.push({ data: animation, tiles, elapsed: 0 });
    }
}

function updateCullBounds(world: World, tile: RenderedTile) {
    world.storage(MeshInstance).cullBounds.set(
        tile.eid,
        tile.data.width / 2,
        -tile.height / 2,
        0,
        Math.hypot(tile.data.width, tile.height) / 2,
    );
}

export function advanceMapAnimations(world: World): void {
    const state = world.resource(MapRenderer);
    const delta = world.time.deltaTime * 1000;
    const transforms = world.storage(Transform);

    for (const runtime of state.animations) {
        const animation = runtime.data;
        if (animation.frames.length < 2 || animation.intervalMs <= 0) continue;
        runtime.elapsed += delta;
        if (runtime.elapsed < animation.intervalMs) continue;
        runtime.elapsed %= animation.intervalMs;

        for (const entry of runtime.tiles) {
            entry.frame = (entry.frame + 1) % animation.frames.length;
            const frame = animation.frames[entry.frame]!;
            const tile = entry.rendered;
            if (tile.data.kind === "floor") {
                tile.source.update(tile.row, {
                    uvOrigin: frame.uvOrigin,
                    uvSize: frame.uvSize,
                    paletteRow: frame.paletteRow,
                });
                continue;
            }

            tile.height = frame.height;
            tile.top = tile.bottom - frame.height;
            transforms.translation.y.set(tile.eid, -tile.top);
            tile.source.update(tile.row, {
                size: [tile.data.width, frame.height],
                uvOrigin: frame.uvOrigin,
                uvSize: frame.uvSize,
                paletteRow: frame.paletteRow,
            });
            updateCullBounds(world, tile);
        }
    }
}

export const MapAnimationSystem: System = {
    name: "talgonite-map-animation",
    group: "simulation",
    update(world) {
        if (world.resource(MapRenderer).animations.length) advanceMapAnimations(world);
    },
};
