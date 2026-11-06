import type { World } from "@dylanebert/shallot";

const COPY_ALIGN = 256;
const DEFAULT_ATLAS_SIZE = 4096;

export interface SpriteFrameImage {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8Array;
}

export interface SpriteAtlasRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

interface Shelf {
    y: number;
    height: number;
    x: number;
}

/** Shelf-packed R8 atlas; each batch uploads every frame in one submit. */
export class SpriteAtlas {
    readonly texture: GPUTexture;
    private readonly device: GPUDevice;
    private readonly shelves: Shelf[] = [];
    private readonly size: number;
    private readonly bytesPerPixel: number;
    private nextY = 0;

    constructor(
        world: World,
        options: { size?: number; format?: GPUTextureFormat; bytesPerPixel?: number } = {},
    ) {
        this.device = world.gpu.device;
        this.size = options.size ?? DEFAULT_ATLAS_SIZE;
        this.bytesPerPixel = options.bytesPerPixel ?? 1;
        this.texture = this.device.createTexture({
            label: "talgonite-sprite-atlas",
            size: { width: this.size, height: this.size },
            format: options.format ?? "r8unorm",
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        });
        world.own(this.texture);
    }

    allocate(width: number, height: number): SpriteAtlasRect {
        if (width <= 0 || height <= 0 || width > this.size || height > this.size)
            throw new Error(`sprite frame ${width}x${height} does not fit the atlas`);
        for (const shelf of this.shelves) {
            if (shelf.height < height || shelf.x + width > this.size) continue;
            const x = shelf.x;
            shelf.x += width;
            return { x, y: shelf.y, width, height };
        }
        if (this.nextY + height > this.size)
            throw new Error("sprite atlas is full");
        const shelf = { y: this.nextY, height, x: width };
        this.shelves.push(shelf);
        this.nextY += height;
        return { x: 0, y: shelf.y, width, height };
    }

    add(frames: readonly SpriteFrameImage[]): SpriteAtlasRect[] {
        if (frames.length === 0) return [];
        const rects = frames.map((frame) => this.allocate(frame.width, frame.height));
        const strides = frames.map(
            (frame) => Math.ceil((frame.width * this.bytesPerPixel) / COPY_ALIGN) * COPY_ALIGN,
        );
        const offsets: number[] = [];
        let total = 0;
        for (let i = 0; i < frames.length; i++) {
            offsets.push(total);
            total += strides[i]! * frames[i]!.height;
        }

        const buffer = this.device.createBuffer({
            label: "talgonite-sprite-upload",
            size: total,
            usage: GPUBufferUsage.COPY_SRC,
            mappedAtCreation: true,
        });
        const mapped = new Uint8Array(buffer.getMappedRange());
        for (let i = 0; i < frames.length; i++) {
            const frame = frames[i]!;
            const stride = strides[i]!;
            const rowBytes = frame.width * this.bytesPerPixel;
            for (let row = 0; row < frame.height; row++)
                mapped.set(
                    frame.data.subarray(row * rowBytes, (row + 1) * rowBytes),
                    offsets[i]! + row * stride,
                );
        }
        buffer.unmap();

        const encoder = this.device.createCommandEncoder({ label: "talgonite-sprite-upload" });
        for (let i = 0; i < frames.length; i++) {
            const frame = frames[i]!;
            const rect = rects[i]!;
            encoder.copyBufferToTexture(
                { buffer, offset: offsets[i]!, bytesPerRow: strides[i]!, rowsPerImage: frame.height },
                { texture: this.texture, origin: { x: rect.x, y: rect.y } },
                { width: frame.width, height: frame.height },
            );
        }
        this.device.queue.submit([encoder.finish()]);
        void this.device.queue.onSubmittedWorkDone().then(() => buffer.destroy());
        return rects;
    }
}

export interface SpriteSheetFrame {
    readonly rect: SpriteAtlasRect;
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly centerX: number;
    readonly centerY: number;
}

export interface SpriteSheet {
    readonly frames: (SpriteSheetFrame | null)[];
    readonly pixelWidth: number;
    readonly pixelHeight: number;
}
