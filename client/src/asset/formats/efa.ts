import { unzlibSync } from "fflate";
import { ByteReader } from "./binary";

export const EfaBlendMode = {
    Luminance: 1,
    LessLuminance: 2,
    Unknown: 3,
} as const;
export type EfaBlendMode = (typeof EfaBlendMode)[keyof typeof EfaBlendMode];

export interface EfaFrame {
    readonly width: number;
    readonly height: number;
    readonly left: number;
    readonly top: number;
    readonly centerX: number;
    readonly centerY: number;
    /** RGBA8 */
    readonly data: Uint8Array;
}

export interface EfaFile {
    readonly frameIntervalMs: number;
    readonly blendMode: EfaBlendMode;
    readonly frames: EfaFrame[];
}

function alphaFor(color: readonly [number, number, number], mode: EfaBlendMode): number {
    if (mode === EfaBlendMode.Unknown) return 255;
    const [r, g, b] = color;
    const rl = (r / 255) ** 2;
    const gl = (g / 255) ** 2;
    const bl = (b / 255) ** 2;
    const luminance = Math.sqrt(0.299 * rl + 0.587 * gl + 0.114 * bl);
    const coefficient = mode === EfaBlendMode.LessLuminance ? 1.25 : 1;
    return Math.max(0, Math.min(255, Math.round(luminance * 255 * coefficient)));
}

/** EFA: zlib-compressed RGB565 effect frames with luminance-derived alpha. */
export function parseEfa(bytes: Uint8Array): EfaFile {
    const reader = new ByteReader(bytes);
    reader.i32();
    const frameCount = reader.i32();
    const frameIntervalMs = reader.i32();
    const blendMode = reader.u8() as EfaBlendMode;
    reader.read(51);

    const entries: {
        offset: number;
        compressedSize: number;
        byteWidth: number;
        byteCount: number;
        width: number;
        height: number;
        left: number;
        top: number;
        centerX: number;
        centerY: number;
    }[] = [];

    for (let i = 0; i < frameCount; i++) {
        reader.i32();
        const offset = reader.i32();
        const compressedSize = reader.i32();
        reader.i32();
        reader.i32();
        reader.i32();
        const byteWidth = reader.i32();
        reader.i32();
        const byteCount = reader.i32();
        reader.i32();
        const centerX = reader.i16();
        const centerY = reader.i16();
        reader.i32();
        const right = reader.i16();
        const bottom = reader.i16();
        const left = reader.i16();
        const top = reader.i16();
        reader.i16();
        reader.i16();
        reader.i32();
        entries.push({
            offset,
            compressedSize,
            byteWidth,
            byteCount,
            width: right - left,
            height: bottom - top,
            left,
            top,
            centerX,
            centerY,
        });
    }

    const dataStart = reader.offset;
    const frames: EfaFrame[] = [];
    for (const entry of entries) {
        const pixelCount = Math.max(0, entry.width * entry.height);
        if (entry.byteCount === 0) {
            frames.push({
                width: entry.width,
                height: entry.height,
                left: entry.left,
                top: entry.top,
                centerX: entry.centerX,
                centerY: entry.centerY,
                data: new Uint8Array(pixelCount * 4),
            });
            continue;
        }

        const compressed = bytes.subarray(
            dataStart + entry.offset,
            dataStart + entry.offset + entry.compressedSize,
        );
        const decompressed = unzlibSync(compressed);
        const data = new Uint8Array(pixelCount * 4);
        let out = 0;
        for (let y = 0; y < entry.height && out < data.length; y++) {
            const rowStart = y * entry.byteWidth;
            for (let x = 0; x < entry.width && out < data.length; x++) {
                const at = rowStart + x * 2;
                const value = decompressed[at]! | (decompressed[at + 1]! << 8);
                const r5 = (value >> 11) & 0x1f;
                const g6 = (value >> 5) & 0x3f;
                const b5 = value & 0x1f;
                const r = (r5 << 3) | (r5 >> 2);
                const g = (g6 << 2) | (g6 >> 4);
                const b = (b5 << 3) | (b5 >> 2);
                data[out++] = r;
                data[out++] = g;
                data[out++] = b;
                data[out++] = alphaFor([r, g, b], blendMode);
            }
        }
        frames.push({
            width: entry.width,
            height: entry.height,
            left: entry.left,
            top: entry.top,
            centerX: entry.centerX,
            centerY: entry.centerY,
            data,
        });
    }

    return { frameIntervalMs, blendMode, frames };
}
