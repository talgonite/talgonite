import { ByteReader, rgb555, rgb565 } from "./binary";

export interface SpfFrame {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly centerX: number;
    readonly centerY: number;
    readonly hasCenterPoint: boolean;
    readonly width: number;
    readonly height: number;
    /** Palette indices when palettized, RGBA8 when colorized. */
    readonly data: Uint8Array;
    readonly colorized: boolean;
}

export interface SpfFile {
    readonly frames: SpfFrame[];
    readonly palettized: boolean;
    readonly primary: Uint8Array | null;
}

interface Header {
    left: number;
    top: number;
    right: number;
    bottom: number;
    centerX: number;
    centerY: number;
    flags: number;
    start: number;
    byteWidth: number;
    byteCount: number;
    imageByteCount: number;
}

function readHeader(reader: ByteReader): Header {
    return {
        left: reader.u16(),
        top: reader.u16(),
        right: reader.u16(),
        bottom: reader.u16(),
        centerX: reader.i16(),
        centerY: reader.i16(),
        flags: reader.u32(),
        start: reader.u32(),
        byteWidth: reader.u32(),
        byteCount: reader.u32(),
        imageByteCount: reader.u32(),
    };
}

function frameFrom(header: Header, data: Uint8Array, colorized: boolean): SpfFrame {
    return {
        ...header,
        hasCenterPoint: (header.flags & 1) !== 0,
        width: header.right - header.left,
        height: header.bottom - header.top,
        data,
        colorized,
    };
}

/** SPF: either RGB565 colorized frames or 256-colour palettized frames. */
export function parseSpf(bytes: Uint8Array): SpfFile {
    const reader = new ByteReader(bytes);
    reader.u32();
    reader.u32();
    const format = reader.u32();

    if (format === 0) {
        const primary = new Uint8Array(256 * 4);
        for (let i = 0; i < 256; i++) {
            const [r, g, b] = rgb565(reader.u16());
            primary[i * 4] = r;
            primary[i * 4 + 1] = g;
            primary[i * 4 + 2] = b;
            primary[i * 4 + 3] = 255;
        }
        for (let i = 0; i < 256; i++) reader.u16();

        const count = reader.u32();
        const headers = Array.from({ length: count }, () => readHeader(reader));
        const total = reader.u32();
        const dataStart = reader.offset;
        const frames = headers.map((header) => {
            const data = bytes.subarray(dataStart + header.start, dataStart + header.start + header.byteCount);
            return frameFrom(header, data, false);
        });
        void total;
        return { frames, palettized: true, primary };
    }

    const count = reader.u32();
    const headers = Array.from({ length: count }, () => readHeader(reader));
    const total = reader.u32();
    const dataStart = reader.offset;
    const frames = headers.map((header) => {
        const pixels = Math.max(0, (header.right - header.left) * (header.bottom - header.top));
        const source = bytes.subarray(dataStart + header.start, dataStart + header.start + pixels * 2);
        const rgba = new Uint8Array(pixels * 4);
        for (let i = 0; i < pixels; i++) {
            const [r, g, b] = rgb565(source[i * 2]! | (source[i * 2 + 1]! << 8));
            rgba[i * 4] = r;
            rgba[i * 4 + 1] = g;
            rgba[i * 4 + 2] = b;
            rgba[i * 4 + 3] = 255;
        }
        return frameFrom(header, rgba, true);
    });
    void total;
    return { frames, palettized: false, primary: null };
}
