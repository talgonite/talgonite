import { parseTileAnimationTable, type TileAnimationEntry } from "../asset/formats/tables";
import { parsePalette } from "../asset/formats/palette";
import { parseHpf } from "../asset/formats/hpf";
import { TILE_HEIGHT, TILE_WIDTH } from "../asset/formats/tileset";
import type { AssetCache } from "../asset/cache";
import type { MapMeta } from "../asset/source";
import {
    buildFloorAtlas,
    floorTileRect,
    PaletteAtlas,
    WallAtlas,
    type AtlasImage,
    type AtlasRect,
} from "./atlas";
import { depth, floorPosition, MapLayer, wallPosition, type WallSide } from "./geometry";

export interface AnimationFrame {
    readonly id: number;
    readonly uvOrigin: readonly [number, number];
    readonly uvSize: readonly [number, number];
    readonly paletteRow: number;
    readonly height: number;
}

export interface MapTileData {
    readonly kind: "floor" | "wall";
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly left: number;
    readonly top: number;
    readonly z: number;
    readonly width: number;
    readonly height: number;
    readonly uvOrigin: readonly [number, number];
    readonly uvSize: readonly [number, number];
    readonly paletteRow: number;
    readonly blend: boolean;
    readonly animation: number;
    readonly frame: number;
}

export interface MapAnimationData {
    readonly frames: readonly AnimationFrame[];
    readonly instances: { readonly tile: number; frame: number }[];
    readonly intervalMs: number;
}

export interface BuiltMap {
    readonly meta: MapMeta;
    readonly floorAtlas: AtlasImage;
    readonly wallAtlas: WallAtlas;
    readonly paletteAtlas: PaletteAtlas;
    readonly tiles: MapTileData[];
    readonly animations: MapAnimationData[];
    readonly counts: { floor: number; walls: number; blendWalls: number; animated: number };
}

interface TileRow {
    readonly floor: Uint16Array;
    readonly wallLeft: Uint16Array;
    readonly wallRight: Uint16Array;
}

function readTiles(bytes: Uint8Array, width: number, height: number): TileRow {
    const count = width * height;
    const floor = new Uint16Array(count);
    const wallLeft = new Uint16Array(count);
    const wallRight = new Uint16Array(count);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < count && i * 6 + 6 <= bytes.byteLength; i++) {
        floor[i] = view.getUint16(i * 6, true);
        wallLeft[i] = view.getUint16(i * 6 + 2, true);
        wallRight[i] = view.getUint16(i * 6 + 4, true);
    }
    return { floor, wallLeft, wallRight };
}

function wallVisible(id: number): boolean {
    return id % 10000 > 2;
}

function pushWall(
    tiles: MapTileData[],
    animations: MapAnimationData[],
    animationIndex: Map<TileAnimationEntry, number>,
    side: WallSide,
    x: number,
    y: number,
    id: number,
    rect: AtlasRect & { paletteRow: number },
    blend: boolean,
    entry: TileAnimationEntry | undefined,
    framesFor: (entry: TileAnimationEntry) => AnimationFrame[],
): void {
    const [left, top] = wallPosition(side, x, y, rect.height);
    let animation = -1;
    let frame = 0;
    if (entry) {
        animation = animationIndex.get(entry) ?? -1;
        if (animation < 0) {
            animation = animations.length;
            animationIndex.set(entry, animation);
            animations.push({ frames: framesFor(entry), instances: [], intervalMs: entry.intervalMs });
        }
        frame = Math.max(0, entry.ids.indexOf(id));
        animations[animation]!.instances.push({ tile: tiles.length, frame });
    }
    tiles.push({
        kind: "wall",
        id,
        x,
        y,
        left,
        top,
        z: depth(x, y, MapLayer.Walls),
        width: rect.width,
        height: rect.height,
        uvOrigin: [rect.x, rect.y],
        uvSize: [rect.width, rect.height],
        paletteRow: rect.paletteRow,
        blend,
        animation,
        frame,
    });
}

const floorAtlasCache = new WeakMap<AssetCache, AtlasImage>();

export async function buildMapData(
    cache: AssetCache,
    meta: MapMeta,
    bytes: Uint8Array,
    options: { snow?: boolean } = {},
): Promise<BuiltMap> {
    const { width, height } = meta;
    const tiles = readTiles(bytes, width, height);
    const count = width * height;

    const [floorTable, wallTable, floorAnimations, wallAnimations, sotp, tileset] =
        await Promise.all([
            cache.paletteTable("seo", "mptpal.tbl"),
            cache.paletteTable("ia", options.snow ? "stspal.tbl" : "stcpal.tbl"),
            cache
                .read("seo", "gndani.tbl")
                .then(parseTileAnimationTable),
            cache
                .read("ia", options.snow ? "stsani.tbl" : "stcani.tbl")
                .then(parseTileAnimationTable)
                .catch(() => new Map<number, TileAnimationEntry>()),
            cache.read("ia", "sotp.dat"),
            cache.tileset("seo", "TILEA.BMP"),
        ]);

    const floorIds = new Set<number>();
    const wallIds = new Set<number>();
    for (let i = 0; i < count; i++) {
        if (tiles.floor[i]! > 0) floorIds.add(tiles.floor[i]!);
        for (const id of [tiles.wallLeft[i]!, tiles.wallRight[i]!]) if (wallVisible(id)) wallIds.add(id);
    }

    const floorAnimById = new Map<number, TileAnimationEntry>();
    for (const entry of new Set(floorAnimations.values())) {
        if (entry.ids.some((id) => floorIds.has(id)))
            for (const id of entry.ids) {
                floorAnimById.set(id, entry);
                floorIds.add(id);
            }
    }
    const wallAnimById = new Map<number, TileAnimationEntry>();
    for (const entry of new Set(wallAnimations.values())) {
        if (entry.ids.some((id) => wallIds.has(id)))
            for (const id of entry.ids) {
                wallAnimById.set(id, entry);
                wallIds.add(id);
            }
    }

    const palettes = new PaletteAtlas();
    const floorPaletteIds = new Set([...floorIds].map((id) => floorTable.get(id + 1)));
    const wallPaletteIds = new Set([...wallIds].map((id) => wallTable.get(id + 1)));
    const floorPaletteRows = new Map<number, number>();
    const wallPaletteRows = new Map<number, number>();
    const wallFiles = new Map<number, Uint8Array>();

    const pad4 = (value: number) => String(value).padStart(4, "0");
    const pad5 = (value: number) => String(value).padStart(5, "0");
    const paletteNumber = (value: number) => (value >= 1000 ? value - 1000 : value);
    const prefix = options.snow ? "sts" : "stc";
    const floorNames = [...floorPaletteIds].map((id) => `mpt${pad4(paletteNumber(id))}.pal`);
    const wallNames = [...wallPaletteIds].map((id) => `${prefix}${pad4(paletteNumber(id))}.pal`);
    const wallFileNames = [...wallIds].map((id) => `${prefix}${pad5(id)}.hpf`);

    const [floorBytes, wallPaletteBytes, wallFileBytes] = await Promise.all([
        cache.readMany("seo", floorNames),
        cache.readMany("ia", wallNames),
        cache.readMany("ia", wallFileNames),
    ]);

    for (const paletteId of floorPaletteIds) {
        const bytes = floorBytes.get(`mpt${pad4(paletteNumber(paletteId))}.pal`.toLowerCase());
        if (bytes?.length)
            floorPaletteRows.set(paletteId, palettes.add(`floor:${paletteId}`, parsePalette(bytes)));
    }
    for (const paletteId of wallPaletteIds) {
        const bytes = wallPaletteBytes.get(
            `${prefix}${pad4(paletteNumber(paletteId))}.pal`.toLowerCase(),
        );
        if (bytes?.length)
            wallPaletteRows.set(paletteId, palettes.add(`wall:${paletteId}`, parsePalette(bytes)));
    }
    for (const id of wallIds) {
        const bytes = wallFileBytes.get(`${prefix}${pad5(id)}.hpf`.toLowerCase());
        if (bytes?.length) wallFiles.set(id, parseHpf(bytes).data);
    }

    let floorAtlas = floorAtlasCache.get(cache);
    if (!floorAtlas) {
        floorAtlas = buildFloorAtlas(tileset);
        floorAtlasCache.set(cache, floorAtlas);
    }
    const wallAtlas = new WallAtlas(wallFiles);

    const paletteRow = (rows: ReadonlyMap<number, number>, paletteId: number): number => {
        return rows.get(paletteId) ?? 0;
    };
    const floorPalette = (id: number) => paletteRow(floorPaletteRows, floorTable.get(id + 1));
    const wallPalette = (id: number) => paletteRow(wallPaletteRows, wallTable.get(id + 1));

    const animationIndex = new Map<TileAnimationEntry, number>();
    const animations: MapAnimationData[] = [];
    const floorFrames = (entry: TileAnimationEntry): AnimationFrame[] =>
        entry.ids
            .filter((id) => id - 1 < tileset.length)
            .map((id) => {
                const uv = floorTileRect(id - 1);
                return {
                    id,
                    uvOrigin: [uv.x, uv.y] as const,
                    uvSize: [uv.width, uv.height] as const,
                    paletteRow: floorPalette(id),
                    height: TILE_HEIGHT,
                };
            });
    const wallFrames = (entry: TileAnimationEntry): AnimationFrame[] =>
        entry.ids
            .map((id) => {
                const rect = wallAtlas.get(id);
                if (!rect) return undefined;
                return {
                    id,
                    uvOrigin: [rect.x, rect.y] as const,
                    uvSize: [rect.width, rect.height] as const,
                    paletteRow: wallPalette(id),
                    height: rect.height,
                };
            })
            .filter((frame): frame is AnimationFrame => frame !== undefined);

    const result: MapTileData[] = [];
    let floors = 0;
    let walls = 0;
    let blendWalls = 0;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * width + x;
            const floorId = tiles.floor[i]!;
            if (floorId > 0 && floorId - 1 < tileset.length) {
                const uv = floorTileRect(floorId - 1);
                const entry = floorAnimById.get(floorId);
                let animation = -1;
                let frame = 0;
                if (entry) {
                    animation = animationIndex.get(entry) ?? -1;
                    if (animation < 0) {
                        animation = animations.length;
                        animationIndex.set(entry, animation);
                        animations.push({
                            frames: floorFrames(entry),
                            instances: [],
                            intervalMs: entry.intervalMs,
                        });
                    }
                    frame = Math.max(0, entry.ids.indexOf(floorId));
                    animations[animation]!.instances.push({ tile: result.length, frame });
                }
                const [left, top] = floorPosition(x, y);
                result.push({
                    kind: "floor",
                    id: floorId,
                    x,
                    y,
                    left,
                    top,
                    z: depth(x, y, MapLayer.Floor),
                    width: TILE_WIDTH,
                    height: TILE_HEIGHT,
                    uvOrigin: [uv.x, uv.y] as const,
                    uvSize: [uv.width, uv.height] as const,
                    paletteRow: floorPalette(floorId),
                    blend: false,
                    animation,
                    frame,
                });
                floors++;
            }

            for (const [side, id] of [
                ["left", tiles.wallLeft[i]!],
                ["right", tiles.wallRight[i]!],
            ] as const) {
                if (!wallVisible(id)) continue;
                const rect = wallAtlas.get(id);
                if (!rect) continue;
                const flags = id > 0 && id - 1 < sotp.length ? sotp[id - 1]! : 0;
                const blend = (flags & 0x80) !== 0;
                pushWall(
                    result,
                    animations,
                    animationIndex,
                    side,
                    x,
                    y,
                    id,
                    { ...rect, paletteRow: wallPalette(id) },
                    blend,
                    wallAnimById.get(id),
                    wallFrames,
                );
                if (blend) blendWalls++;
                else walls++;
            }
        }
    }

    return {
        meta,
        floorAtlas,
        wallAtlas,
        paletteAtlas: palettes,
        tiles: result,
        animations: animations.filter((animation) => animation.frames.length > 1),
        counts: {
            floor: floors,
            walls,
            blendWalls,
            animated: animations.reduce((total, animation) => total + animation.instances.length, 0),
        },
    };
}

/** Guess map dimensions when no MapInfo is available (offline/dev maps). */
export function inferMapDimensions(
    bytes: Uint8Array,
    tileCount: number,
): { width: number; height: number } {
    const tiles = Math.floor(bytes.length / 6);
    let best = { width: 1, height: tiles, score: -Infinity };
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let width = 1; width <= Math.min(255, tiles); width++) {
        if (tiles % width !== 0) continue;
        const height = tiles / width;
        if (height > 255) continue;
        let floorValid = 0;
        let wallValid = 0;
        for (let i = 0; i < tiles; i++) {
            const floor = view.getUint16(i * 6, true);
            const left = view.getUint16(i * 6 + 2, true);
            const right = view.getUint16(i * 6 + 4, true);
            if (floor === 0 || floor - 1 < tileCount) floorValid++;
            if (left === 0 || left < 30000) wallValid++;
            if (right === 0 || right < 30000) wallValid++;
        }
        const aspect = Math.min(width, height) / Math.max(width, height);
        const score =
            (floorValid / tiles) * 2 +
            wallValid / (tiles * 2) +
            aspect * 0.5 -
            Math.abs(Math.log(width / height)) * 0.05;
        if (score > best.score) best = { width, height, score };
    }
    return { width: best.width, height: best.height };
}
