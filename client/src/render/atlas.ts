import { TILE_HEIGHT, TILE_WIDTH } from "../asset/formats/tileset";
import { PALETTE_COLORS } from "../asset/formats/palette";

export const TILEMAP_COLUMNS = 128;
export const PALETTE_ATLAS_ROWS = 512;
export const SPRITE_PALETTE_ROWS = 4096;
export const WALL_ATLAS_WIDTH = 2048;
export const WALL_ATLAS_MAX_HEIGHT = 4096;
export const WALL_STRIP_WIDTH = 28;

export interface AtlasImage {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8Array;
}

export interface AtlasRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** Stack 256-colour palettes as rows; V is independent of load order. */
export class PaletteAtlas {
    private readonly rows: Uint8Array[] = [];
    private readonly byKey = new Map<string, number>();

    private readonly capacity: number;

    constructor(capacity = PALETTE_ATLAS_ROWS) {
        this.capacity = capacity;
    }

    add(key: string, rgba: Uint8Array): number {
        const existing = this.byKey.get(key);
        if (existing !== undefined) return existing;
        const row = this.rows.length;
        if (row >= this.capacity) throw new Error("palette atlas is full");
        this.rows.push(rgba);
        this.byKey.set(key, row);
        return row;
    }

    get rowCount(): number {
        return this.rows.length;
    }

    get rowCapacity(): number {
        return this.capacity;
    }

    sliceRows(start: number, end: number): Uint8Array {
        const data = new Uint8Array(PALETTE_COLORS * 4 * (end - start));
        for (let row = start; row < end; row++)
            data.set(this.rows[row]!, (row - start) * PALETTE_COLORS * 4);
        return data;
    }

    image(): AtlasImage {
        const data = new Uint8Array(PALETTE_COLORS * 4 * this.capacity);
        for (let row = 0; row < this.rows.length; row++)
            data.set(this.rows[row]!, row * PALETTE_COLORS * 4);
        return { width: PALETTE_COLORS, height: this.capacity, data };
    }
}

export function buildFloorAtlas(tiles: readonly Uint8Array[]): AtlasImage {
    const width = TILEMAP_COLUMNS * TILE_WIDTH;
    const rows = Math.max(1, Math.ceil(tiles.length / TILEMAP_COLUMNS));
    const height = rows * TILE_HEIGHT;
    const data = new Uint8Array(width * height);
    for (let id = 0; id < tiles.length; id++) {
        const tile = tiles[id]!;
        const x = (id % TILEMAP_COLUMNS) * TILE_WIDTH;
        const y = Math.floor(id / TILEMAP_COLUMNS) * TILE_HEIGHT;
        for (let row = 0; row < TILE_HEIGHT; row++)
            data.set(tile.subarray(row * TILE_WIDTH, (row + 1) * TILE_WIDTH), (y + row) * width + x);
    }
    return { width, height, data };
}

export function floorTileRect(id: number): AtlasRect {
    return {
        x: (id % TILEMAP_COLUMNS) * TILE_WIDTH,
        y: Math.floor(id / TILEMAP_COLUMNS) * TILE_HEIGHT,
        width: TILE_WIDTH,
        height: TILE_HEIGHT,
    };
}

/** Shelf-pack 28-wide wall strips into a fixed atlas. */
export class WallAtlas {
    readonly image: AtlasImage;
    private readonly placements = new Map<number, AtlasRect>();

    constructor(walls: ReadonlyMap<number, Uint8Array>) {
        const columns = WALL_ATLAS_WIDTH / WALL_STRIP_WIDTH;
        const cursors = new Int32Array(columns);
        const items = [...walls.entries()]
            .map(([id, bytes]) => ({ id, height: Math.floor(bytes.length / WALL_STRIP_WIDTH), bytes }))
            .sort((a, b) => b.height - a.height);

        const placed: { id: number; height: number; x: number; y: number }[] = [];
        for (const item of items) {
            if (item.height <= 0) continue;
            let best = -1;
            let bestY = Number.POSITIVE_INFINITY;
            for (let column = 0; column < columns; column++) {
                if (cursors[column]! + item.height > WALL_ATLAS_MAX_HEIGHT) continue;
                if (cursors[column]! < bestY) {
                    bestY = cursors[column]!;
                    best = column;
                }
            }
            if (best < 0) throw new Error(`wall atlas is full at wall ${item.id}`);
            const x = best * WALL_STRIP_WIDTH;
            const y = cursors[best]!;
            cursors[best] = y + item.height;
            placed.push({ id: item.id, height: item.height, x, y });
        }

        const usedHeight = Math.max(1, ...cursors);
        const height = Math.min(WALL_ATLAS_MAX_HEIGHT, Math.ceil(usedHeight / 64) * 64);
        const data = new Uint8Array(WALL_ATLAS_WIDTH * height);
        for (const p of placed) {
            const source = walls.get(p.id)!;
            for (let row = 0; row < p.height; row++)
                data.set(
                    source.subarray(row * WALL_STRIP_WIDTH, (row + 1) * WALL_STRIP_WIDTH),
                    (p.y + row) * WALL_ATLAS_WIDTH + p.x,
                );
        }

        this.image = { width: WALL_ATLAS_WIDTH, height, data };
        for (const p of placed)
            this.placements.set(p.id, {
                x: p.x,
                y: p.y,
                width: WALL_STRIP_WIDTH,
                height: p.height,
            });
    }

    get(id: number): AtlasRect | undefined {
        return this.placements.get(id);
    }
}
