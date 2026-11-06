export interface TileAnimationEntry {
    readonly ids: readonly number[];
    readonly intervalMs: number;
}

/** Text tables such as `gndani.tbl` and `stcani.tbl`. */
export function parseTileAnimationTable(bytes: Uint8Array): Map<number, TileAnimationEntry> {
    const lookup = new Map<number, TileAnimationEntry>();
    const text = new TextDecoder("utf-8").decode(bytes);
    for (const line of text.split(/\r?\n/)) {
        const values = line.trim().split(/\s+/).filter(Boolean).map(Number);
        if (values.length < 2 || values.some((value) => !Number.isFinite(value))) continue;
        const interval = values.pop()! * 100;
        const entry: TileAnimationEntry = { ids: values, intervalMs: interval };
        for (const id of values) lookup.set(id, entry);
    }
    return lookup;
}

export interface EffectTableEntry {
    readonly frames: readonly number[];
}

/** `roh.dat` effect.tbl: first line is a count, then one frame sequence per effect. */
export function parseEffectTable(bytes: Uint8Array): EffectTableEntry[] {
    const lines = new TextDecoder("utf-8").decode(bytes).split(/\r?\n/);
    lines.shift();
    const entries: EffectTableEntry[] = [];
    for (const line of lines) {
        if (!line.trim()) {
            entries.push({ frames: [] });
            continue;
        }
        entries.push({
            frames: line
                .trim()
                .split(/\s+/)
                .map(Number)
                .filter((value) => Number.isFinite(value)),
        });
    }
    return entries;
}

export interface ColorTableEntry {
    readonly index: number;
    readonly colors: readonly [number, number, number][];
}

/** `Legend.dat` colour tables used for dyes. */
export function parseColorTable(bytes: Uint8Array): Map<number, ColorTableEntry> {
    const lines = new TextDecoder("utf-8").decode(bytes).split(/\r?\n/);
    const perEntry = Number(lines.shift() ?? 0);
    const entries = new Map<number, ColorTableEntry>();
    let cursor = 0;
    while (cursor < lines.length) {
        const index = Number(lines[cursor++]?.trim());
        if (!Number.isFinite(index)) continue;
        const colors: [number, number, number][] = [];
        for (let i = 0; i < perEntry && cursor < lines.length; i++) {
            const line = lines[cursor++]?.trim() ?? "";
            const parts = line.split(",").map(Number);
            colors.push(
                parts.length === 3 && parts.every(Number.isFinite)
                    ? [parts[0]! % 256, parts[1]! % 256, parts[2]! % 256]
                    : [0, 0, 0],
            );
        }
        entries.set(index, { index, colors });
    }
    return entries;
}
