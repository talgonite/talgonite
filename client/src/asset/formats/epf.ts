import { ByteReader } from "./binary";

export interface EpfFrame {
    readonly top: number;
    readonly left: number;
    readonly bottom: number;
    readonly right: number;
    readonly data: Uint8Array;
}

export interface EpfFile {
    readonly pixelWidth: number;
    readonly pixelHeight: number;
    readonly frames: EpfFrame[];
}

/** EPF: palette-indexed frames with a footer TOC. */
export function parseEpf(bytes: Uint8Array): EpfFile {
    const reader = new ByteReader(bytes);
    const frameCount = reader.u16();
    const pixelWidth = reader.u16();
    const pixelHeight = reader.u16();
    reader.u16();
    const toc = reader.u32();
    const body = bytes.subarray(12);
    const bodyReader = new ByteReader(body);

    const frames: EpfFrame[] = [];
    for (let i = 0; i < frameCount; i++) {
        bodyReader.seek(toc + i * 16);
        const top = bodyReader.i16();
        const left = bodyReader.i16();
        const bottom = bodyReader.i16();
        const right = bodyReader.i16();
        const start = bodyReader.u32();
        const end = bodyReader.u32();
        const width = right - left;
        const height = bottom - top;

        let data: Uint8Array;
        if (width <= 0 || height <= 0) {
            data = new Uint8Array();
        } else {
            const pixels = width * height;
            let length = pixels;
            if (start < 0 || start >= body.length) length = 0;
            else length = Math.min(length, body.length - start);
            data = body.subarray(start, start + length);
        }
        frames.push({ top, left, bottom, right, data });
    }
    return { pixelWidth, pixelHeight, frames };
}
