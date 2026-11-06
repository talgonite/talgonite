import { ByteReader } from "./binary";

export const PALETTE_COLORS = 256;

/** A `.pal` file: 256 RGB triplets. Returns tightly packed RGBA8. */
export function parsePalette(bytes: Uint8Array): Uint8Array {
    const reader = new ByteReader(bytes);
    const rgba = new Uint8Array(PALETTE_COLORS * 4);
    for (let i = 0; i < PALETTE_COLORS; i++) {
        rgba[i * 4] = reader.u8();
        rgba[i * 4 + 1] = reader.u8();
        rgba[i * 4 + 2] = reader.u8();
        rgba[i * 4 + 3] = 255;
    }
    return rgba;
}

/** A `.tbl` palette table: id/range → palette id. */
export class PaletteTable {
    private readonly ranges = new Map<number, number>();
    private readonly overrides = new Map<number, number>();
    private readonly male = new Map<number, number>();
    private readonly female = new Map<number, number>();

    static parse(bytes: Uint8Array): PaletteTable {
        const table = new PaletteTable();
        for (const line of new TextDecoder("utf-8").decode(bytes).split(/\r?\n/)) {
            const values = line.trim().split(/\s+/).filter(Boolean).map(Number);
            if (values.length < 2 || values.some((value) => !Number.isFinite(value))) continue;
            const [min, second, third] = values as [number, number, number | undefined];
            if (third === undefined) {
                table.overrides.set(min, second);
            } else if (third === -1) {
                table.male.set(min, second);
            } else if (third === -2) {
                table.female.set(min, second);
            } else {
                for (let id = min; id <= second; id++) table.ranges.set(id, third);
            }
        }
        return table;
    }

    get(id: number, gender: "male" | "female" = "male"): number {
        if (gender === "male" && this.male.has(id)) return this.male.get(id)!;
        if (gender === "female" && this.female.has(id)) return this.female.get(id)!;
        return this.overrides.get(id) ?? this.ranges.get(id) ?? 0;
    }

    uses(id: number): boolean {
        return this.overrides.has(id) || this.ranges.has(id) || this.male.has(id) || this.female.has(id);
    }
}
