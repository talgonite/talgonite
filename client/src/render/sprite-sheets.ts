import type { EpfFile } from "../asset/formats/epf";
import type { MpfFile } from "../asset/formats/mpf";
import type { SpriteAtlas, SpriteFrameImage, SpriteSheet, SpriteSheetFrame } from "./sprite-atlas";

interface RawFrame {
    readonly width: number;
    readonly height: number;
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly centerX: number;
    readonly centerY: number;
    readonly data: Uint8Array;
}

function packedData(data: Uint8Array, pixels: number): Uint8Array {
    if (data.length === pixels) return data;
    const out = new Uint8Array(pixels);
    out.set(data.subarray(0, Math.min(data.length, pixels)));
    return out;
}

function packFrames(atlas: SpriteAtlas, frames: readonly RawFrame[]): (SpriteSheetFrame | null)[] {
    const indices: number[] = [];
    const images: SpriteFrameImage[] = [];
    for (let i = 0; i < frames.length; i++) {
        const frame = frames[i]!;
        if (frame.width <= 0 || frame.height <= 0) continue;
        indices.push(i);
        images.push({
            width: frame.width,
            height: frame.height,
            data: packedData(frame.data, frame.width * frame.height),
        });
    }
    const rects = atlas.add(images);
    const result: (SpriteSheetFrame | null)[] = frames.map(() => null);
    for (let i = 0; i < indices.length; i++) {
        const frame = frames[indices[i]!]!;
        result[indices[i]!] = {
            rect: rects[i]!,
            left: frame.left,
            top: frame.top,
            right: frame.right,
            bottom: frame.bottom,
            centerX: frame.centerX,
            centerY: frame.centerY,
        };
    }
    return result;
}

export function packEpf(atlas: SpriteAtlas, epf: EpfFile): SpriteSheet {
    const frames: RawFrame[] = epf.frames.map((frame) => {
        const width = frame.right - frame.left;
        const height = frame.bottom - frame.top;
        return {
            width,
            height,
            left: frame.left,
            top: frame.top,
            right: frame.right,
            bottom: frame.bottom,
            centerX: 0,
            centerY: 0,
            data: frame.data,
        };
    });
    return { frames: packFrames(atlas, frames), pixelWidth: epf.pixelWidth, pixelHeight: epf.pixelHeight };
}

export interface CreatureSheet extends SpriteSheet {
    readonly animations: MpfFile["animations"];
    readonly paletteNumber: number;
}

export function packMpf(atlas: SpriteAtlas, mpf: MpfFile): CreatureSheet {
    const frames: RawFrame[] = mpf.frames.map((frame) => ({
        width: frame.right - frame.left,
        height: frame.bottom - frame.top,
        left: frame.left,
        top: frame.top,
        right: frame.right,
        bottom: frame.bottom,
        centerX: frame.centerX,
        centerY: frame.centerY,
        data: frame.data,
    }));
    return {
        frames: packFrames(atlas, frames),
        pixelWidth: mpf.width,
        pixelHeight: mpf.height,
        animations: mpf.animations,
        paletteNumber: mpf.paletteNumber,
    };
}
