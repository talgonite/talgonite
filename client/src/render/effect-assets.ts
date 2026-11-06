import type { Resource, World } from "@dylanebert/shallot";
import type { AssetCache } from "../asset/cache";
import { parseEfa } from "../asset/formats/efa";
import { parseEpf } from "../asset/formats/epf";
import { parsePalette, PaletteTable } from "../asset/formats/palette";
import type { SpriteAtlasRect } from "./sprite-atlas";
import { SpriteAtlas } from "./sprite-atlas";
import { EffectTextures } from "./palette-material";

export interface EffectFrame {
    readonly rect: SpriteAtlasRect;
    readonly left: number;
    readonly top: number;
    readonly centerX: number;
    readonly centerY: number;
    readonly sheetWidth: number;
    readonly sheetHeight: number;
    readonly efa: boolean;
}

export interface EffectAsset {
    readonly id: number;
    readonly frames: (EffectFrame | null)[];
    readonly sequence: readonly number[];
    readonly intervalMs: number;
}

export interface EffectAssetsState {
    readonly atlas: SpriteAtlas;
    readonly effects: Map<number, Promise<EffectAsset>>;
    sequences: Promise<number[][]>;
    palettes: Promise<PaletteTable>;
}

export const EffectAssets: Resource<EffectAssetsState> = {
    create: (world) => ({
        atlas: new SpriteAtlas(world, {
            size: 2048,
            format: "rgba8unorm-srgb",
            bytesPerPixel: 4,
        }),
        effects: new Map(),
        sequences: Promise.resolve([]),
        palettes: Promise.resolve(new PaletteTable()),
    }),
};

function pad3(value: number): string {
    return String(value).padStart(3, "0");
}

interface RawEffectFrame {
    readonly width: number;
    readonly height: number;
    readonly left: number;
    readonly top: number;
    readonly centerX: number;
    readonly centerY: number;
    readonly sheetWidth: number;
    readonly sheetHeight: number;
    readonly efa: boolean;
    readonly data: Uint8Array;
}

function packFrames(
    atlas: SpriteAtlas,
    frames: readonly RawEffectFrame[],
): (EffectFrame | null)[] {
    const indices: number[] = [];
    const images = [];
    for (let i = 0; i < frames.length; i++) {
        const frame = frames[i]!;
        if (frame.width <= 0 || frame.height <= 0) continue;
        indices.push(i);
        images.push({ width: frame.width, height: frame.height, data: frame.data });
    }
    const rects = atlas.add(images);
    const result: (EffectFrame | null)[] = frames.map(() => null);
    for (let i = 0; i < indices.length; i++) {
        const frame = frames[indices[i]!]!;
        result[indices[i]!] = {
            rect: rects[i]!,
            left: frame.left,
            top: frame.top,
            centerX: frame.centerX,
            centerY: frame.centerY,
            sheetWidth: frame.sheetWidth,
            sheetHeight: frame.sheetHeight,
            efa: frame.efa,
        };
    }
    return result;
}

function expandIndexed(
    data: Uint8Array,
    width: number,
    height: number,
    palette: Uint8Array,
): Uint8Array {
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        const index = data[i] ?? 0;
        if (index === 0) continue;
        rgba[i * 4] = palette[index * 4]!;
        rgba[i * 4 + 1] = palette[index * 4 + 1]!;
        rgba[i * 4 + 2] = palette[index * 4 + 2]!;
        rgba[i * 4 + 3] = 255;
    }
    return rgba;
}

export async function initEffectAssets(world: World, cache: AssetCache): Promise<EffectAssetsState> {
    const assets = world.resource(EffectAssets);
    world.resource(EffectTextures).atlas = assets.atlas.texture;
    assets.sequences = cache.read("roh", "effect.tbl").then((bytes) => {
        const lines = new TextDecoder("utf-8").decode(bytes).split(/\r?\n/);
        lines.shift();
        return lines.map((line) =>
            line
                .trim()
                .split(/\s+/)
                .map(Number)
                .filter((value) => Number.isFinite(value)),
        );
    });
    assets.palettes = cache
        .paletteTable("roh", "effpal.tbl")
        .catch(() => new PaletteTable());
    return assets;
}

export async function loadEffect(
    cache: AssetCache,
    assets: EffectAssetsState,
    id: number,
): Promise<EffectAsset> {
    let promise = assets.effects.get(id);
    if (!promise) {
        promise = (async () => {
            const entries = await cache.list("roh");
            const available = new Set(entries.map((name) => name.toLowerCase()));
            const base = `efct${pad3(id)}`;
            const sequenceTable = await assets.sequences;
            const rawSequence = sequenceTable[id - 1] ?? [];
            const sequence =
                rawSequence.length > 0 && !(rawSequence.length === 1 && rawSequence[0] === 0)
                    ? rawSequence
                    : null;

            if (available.has(`${base}.efa`)) {
                const efa = parseEfa(await cache.read("roh", `${base}.efa`));
                const frames = packFrames(
                    assets.atlas,
                    efa.frames.map((frame) => ({
                        width: frame.width,
                        height: frame.height,
                        left: frame.left,
                        top: frame.top,
                        centerX: frame.centerX,
                        centerY: frame.centerY,
                        sheetWidth: 0,
                        sheetHeight: 0,
                        efa: true,
                        data: frame.data,
                    })),
                );
                return {
                    id,
                    frames,
                    sequence: sequence ?? frames.map((_, index) => index),
                    intervalMs: efa.frameIntervalMs,
                };
            }

            if (!available.has(`${base}.epf`)) throw new Error(`missing effect ${id}`);
            const epf = parseEpf(await cache.read("roh", `${base}.epf`));
            const paletteTable = await assets.palettes;
            const paletteNumber = paletteTable.get(id);
            let palette: Uint8Array = new Uint8Array(256 * 4);
            try {
                palette = parsePalette(
                    await cache.read("roh", `eff${pad3(paletteNumber)}.pal`),
                );
            } catch {
                // Missing effect palettes are transparent; the atlas still packs.
            }
            const frames = packFrames(
                assets.atlas,
                epf.frames.map((frame) => {
                    const width = frame.right - frame.left;
                    const height = frame.bottom - frame.top;
                    return {
                        width,
                        height,
                        left: frame.left,
                        top: frame.top,
                        centerX: 0,
                        centerY: 0,
                        sheetWidth: epf.pixelWidth,
                        sheetHeight: epf.pixelHeight,
                        efa: false,
                        data: width > 0 && height > 0
                            ? expandIndexed(frame.data, width, height, palette)
                            : new Uint8Array(),
                    };
                }),
            );
            return {
                id,
                frames,
                sequence: sequence ?? frames.map((_, index) => index),
                intervalMs: 100,
            };
        })();
        assets.effects.set(id, promise);
    }
    return promise;
}
