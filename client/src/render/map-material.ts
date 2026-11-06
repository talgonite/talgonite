import * as d from "typegpu/data";
import type { Resource, World } from "@dylanebert/shallot";
import {
    AlphaModeCode,
    AlphaPipelineKey,
    CullModeCode,
    pipelineKey,
    type MaterialSource,
} from "@dylanebert/shallot/standard/rendering";
import { PaletteParams } from "./palette-params";

export interface MapMaterialRow {
    readonly size: readonly [number, number];
    readonly uvOrigin: readonly [number, number];
    readonly uvSize: readonly [number, number];
    readonly paletteRow: number;
    readonly blend: boolean;
}

const sizeOffset = d.memoryLayoutOf(PaletteParams, (row) => row.size).offset;
const originOffset = d.memoryLayoutOf(PaletteParams, (row) => row.uvOrigin).offset;
const uvSizeOffset = d.memoryLayoutOf(PaletteParams, (row) => row.uvSize).offset;
const paletteOffset = d.memoryLayoutOf(PaletteParams, (row) => row.paletteRow).offset;
const dyeOffset = d.memoryLayoutOf(PaletteParams, (row) => row.dyeRow).offset;
const flagsOffset = d.memoryLayoutOf(PaletteParams, (row) => row.flags).offset;
const tintOffset = d.memoryLayoutOf(PaletteParams, (row) => row.tint).offset;

const NONE_CULL_KEYS =
    (1 << pipelineKey(AlphaPipelineKey.Opaque, CullModeCode.None)) |
    (1 << pipelineKey(AlphaPipelineKey.Blend, CullModeCode.None));

/** One bulk-written parameter table for all floor or wall tiles. */
export class MapMaterialSource implements MaterialSource<typeof PaletteParams> {
    readonly table;
    private alphaModes = new Uint32Array(1);
    private bounds = new Float32Array(4);

    constructor(world: World, name: string) {
        this.table = world.table(name, PaletteParams);
        this.table.reserveSlots(1);
    }

    get pipelineKeys(): number {
        return NONE_CULL_KEYS;
    }

    alphaMode(row: number): number {
        return this.alphaModes[row] ?? AlphaModeCode.Opaque;
    }

    cullMode(): number {
        return CullModeCode.None;
    }

    cullBounds(row: number, out: Float32Array): void {
        const at = row * 4;
        out[0] = this.bounds[at]!;
        out[1] = this.bounds[at + 1]!;
        out[2] = this.bounds[at + 2]!;
        out[3] = this.bounds[at + 3]!;
    }

    reset(rows: readonly MapMaterialRow[]): void {
        const count = Math.max(1, rows.length);
        this.table.reserveSlots(count);
        this.alphaModes = new Uint32Array(count);
        this.bounds = new Float32Array(count * 4);
        const view = this.table.view;
        for (let row = 0; row < rows.length; row++) {
            this.write(view, row, rows[row]!);
            this.alphaModes[row] = rows[row]!.blend
                ? AlphaModeCode.Blend
                : AlphaModeCode.Opaque;
        }
        this.table.markRange(0, rows.length);
    }

    update(
        row: number,
        values: {
            size?: readonly [number, number];
            uvOrigin?: readonly [number, number];
            uvSize?: readonly [number, number];
            paletteRow?: number;
            blend?: boolean;
        },
    ): void {
        const view = this.table.view;
        const base = row * this.table.rowBytes;
        if (values.uvOrigin) {
            view.setUint32(base + originOffset, values.uvOrigin[0], true);
            view.setUint32(base + originOffset + 4, values.uvOrigin[1], true);
        }
        if (values.uvSize) {
            view.setUint32(base + uvSizeOffset, values.uvSize[0], true);
            view.setUint32(base + uvSizeOffset + 4, values.uvSize[1], true);
        }
        if (values.paletteRow !== undefined)
            view.setUint32(base + paletteOffset, values.paletteRow, true);
        if (values.size) {
            view.setFloat32(base + sizeOffset, values.size[0], true);
            view.setFloat32(base + sizeOffset + 4, values.size[1], true);
            this.setBounds(row, values.size);
        }
        if (values.blend !== undefined)
            this.alphaModes[row] = values.blend
                ? AlphaModeCode.Blend
                : AlphaModeCode.Opaque;
        this.table.markRange(row, 1);
    }

    private write(view: DataView, row: number, values: MapMaterialRow): void {
        const base = row * this.table.rowBytes;
        view.setFloat32(base + sizeOffset, values.size[0], true);
        view.setFloat32(base + sizeOffset + 4, values.size[1], true);
        view.setUint32(base + originOffset, values.uvOrigin[0], true);
        view.setUint32(base + originOffset + 4, values.uvOrigin[1], true);
        view.setUint32(base + uvSizeOffset, values.uvSize[0], true);
        view.setUint32(base + uvSizeOffset + 4, values.uvSize[1], true);
        view.setUint32(base + paletteOffset, values.paletteRow, true);
        view.setInt32(base + dyeOffset, -1, true);
        view.setUint32(base + flagsOffset, 0, true);
        view.setFloat32(base + tintOffset, 0, true);
        view.setFloat32(base + tintOffset + 4, 0, true);
        view.setFloat32(base + tintOffset + 8, 0, true);
        this.setBounds(row, values.size);
    }

    private setBounds(row: number, size: readonly [number, number]): void {
        const at = row * 4;
        this.bounds[at] = size[0] / 2;
        this.bounds[at + 1] = -size[1] / 2;
        this.bounds[at + 2] = 0;
        this.bounds[at + 3] = Math.hypot(size[0], size[1]) / 2;
    }
}

export const FloorSource = {
    create: (world: World) => new MapMaterialSource(world, "talgonite-floor-material"),
};

export const WallSource = {
    create: (world: World) => new MapMaterialSource(world, "talgonite-wall-material"),
};

export type FloorSourceResource = Resource<MapMaterialSource>;
