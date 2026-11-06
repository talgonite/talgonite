export const TILE_WIDTH = 56;
export const TILE_HEIGHT = 27;
export const TILE_BYTES = TILE_WIDTH * TILE_HEIGHT;

/** `TILEA.BMP` is a raw concatenation of 56×27 palette-indexed tiles. */
export function parseTileset(bytes: Uint8Array): Uint8Array[] {
    const tiles: Uint8Array[] = [];
    for (let offset = 0; offset + TILE_BYTES <= bytes.length; offset += TILE_BYTES)
        tiles.push(bytes.subarray(offset, offset + TILE_BYTES));
    return tiles;
}
