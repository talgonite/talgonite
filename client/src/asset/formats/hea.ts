import { ByteReader } from "./binary";

export const HEA_MAX_LIGHT = 0x20;

export interface HeaFile {
    readonly screenWidth: number;
    readonly screenHeight: number;
    readonly tileWidth: number;
    readonly tileHeight: number;
    readonly scanlineWidth: number;
    readonly scanlineCount: number;
    readonly layerCount: number;
    readonly thresholds: Int32Array;
    /** Word offsets (multiply by 2 for a byte offset). */
    readonly scanlineOffsets: Int32Array;
    readonly rle: Uint8Array;
}

export function parseHea(bytes: Uint8Array): HeaFile {
    const reader = new ByteReader(bytes);
    reader.i32();
    const screenWidth = reader.i32();
    const screenHeight = reader.i32();
    reader.i32();
    reader.i32();
    const tileWidth = reader.i32();
    const tileHeight = reader.i32();
    const scanlineWidth = reader.i32();
    const scanlineCount = reader.i32();
    const layerCount = reader.i32();
    if (layerCount <= 0 || layerCount > 1024 || scanlineCount <= 0 || scanlineWidth <= 0)
        throw new Error("invalid HEA header");

    const thresholds = new Int32Array(layerCount);
    for (let i = 0; i < layerCount; i++) thresholds[i] = reader.i32();
    const scanlineOffsets = new Int32Array(layerCount * scanlineCount);
    for (let i = 0; i < scanlineOffsets.length; i++) scanlineOffsets[i] = reader.i32();
    return {
        screenWidth,
        screenHeight,
        tileWidth,
        tileHeight,
        scanlineWidth,
        scanlineCount,
        layerCount,
        thresholds,
        scanlineOffsets,
        rle: reader.rest(),
    };
}

export function rasterizeHea(hea: HeaFile): Uint8Array {
    const pixels = new Uint8Array(hea.scanlineWidth * hea.scanlineCount);
    for (let layer = 0; layer < hea.layerCount; layer++) {
        const start = hea.thresholds[layer]!;
        const end = layer + 1 < hea.layerCount ? hea.thresholds[layer + 1]! : hea.scanlineWidth;
        const width = end - start;
        for (let row = 0; row < hea.scanlineCount; row++) {
            const word = hea.scanlineOffsets[layer * hea.scanlineCount + row]!;
            let offset = word * 2;
            let x = 0;
            while (x < width && offset + 1 < hea.rle.length) {
                const value = hea.rle[offset]!;
                const count = hea.rle[offset + 1]!;
                offset += 2;
                if (count === 0) continue;
                const run = Math.min(count, width - x);
                pixels.fill(value, row * hea.scanlineWidth + start + x, row * hea.scanlineWidth + start + x + run);
                x += run;
            }
        }
    }
    return pixels;
}
