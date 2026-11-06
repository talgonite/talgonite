import { parsePalette, PaletteTable } from "./formats/palette";
import { parseTileset } from "./formats/tileset";
import { parseHpf, type HpfFile } from "./formats/hpf";
import type { GameSource } from "./source";

const EMPTY_PALETTE = new Uint8Array(256 * 4).fill(255);

export class AssetCache {
    private readonly entries = new Map<string, Promise<Uint8Array>>();
    private readonly tables = new Map<string, Promise<PaletteTable>>();
    private readonly palettes = new Map<string, Promise<Uint8Array>>();
    private readonly hpfs = new Map<string, Promise<HpfFile>>();
    private readonly tilesets = new Map<string, Promise<Uint8Array[]>>();
    private readonly lists = new Map<string, Promise<string[]>>();

    readonly source: GameSource;

    constructor(source: GameSource) {
        this.source = source;
    }

    read(archive: string, entry: string): Promise<Uint8Array> {
        const key = `${archive}/${entry.toLowerCase()}`;
        let promise = this.entries.get(key);
        if (!promise) {
            promise = this.source.read(archive, entry);
            this.entries.set(key, promise);
        }
        return promise;
    }

    async readMany(archive: string, entries: readonly string[]): Promise<Map<string, Uint8Array>> {
        const unique = [...new Set(entries)];
        const missing = unique.filter((entry) => !this.entries.has(`${archive}/${entry.toLowerCase()}`));
        if (missing.length > 0) {
            const bytes = await this.source.readMany(archive, missing);
            for (let i = 0; i < missing.length; i++)
                this.entries.set(
                    `${archive}/${missing[i]!.toLowerCase()}`,
                    Promise.resolve(bytes[i]!),
                );
        }
        const result = new Map<string, Uint8Array>();
        for (const entry of unique) {
            const key = `${archive}/${entry.toLowerCase()}`;
            result.set(entry.toLowerCase(), await this.entries.get(key)!);
        }
        return result;
    }

    list(archive: string): Promise<string[]> {
        let promise = this.lists.get(archive);
        if (!promise) {
            promise = this.source.list(archive);
            this.lists.set(archive, promise);
        }
        return promise;
    }

    async text(archive: string, entry: string): Promise<string> {
        return new TextDecoder("utf-8").decode(await this.read(archive, entry));
    }

    paletteTable(archive: string, entry: string): Promise<PaletteTable> {
        const key = `${archive}/${entry.toLowerCase()}`;
        let promise = this.tables.get(key);
        if (!promise) {
            promise = this.read(archive, entry).then(PaletteTable.parse);
            this.tables.set(key, promise);
        }
        return promise;
    }

    palette(archive: string, prefix: string, id: number): Promise<Uint8Array> {
        const number = id >= 1000 ? id - 1000 : id;
        const key = `${archive}/${prefix}/${number}`;
        let promise = this.palettes.get(key);
        if (!promise) {
            promise = (async () => {
                try {
                    return parsePalette(
                        await this.read(archive, `${prefix}${String(number).padStart(4, "0")}.pal`),
                    );
                } catch {
                    try {
                        return parsePalette(await this.read(archive, `${prefix}${number}.pal`));
                    } catch {
                        return EMPTY_PALETTE;
                    }
                }
            })();
            this.palettes.set(key, promise);
        }
        return promise;
    }

    tileset(archive: string, entry: string): Promise<Uint8Array[]> {
        const key = `${archive}/${entry.toLowerCase()}`;
        let promise = this.tilesets.get(key);
        if (!promise) {
            promise = this.read(archive, entry).then(parseTileset);
            this.tilesets.set(key, promise);
        }
        return promise;
    }

    hpf(archive: string, id: number, prefix = "stc"): Promise<HpfFile> {
        const key = `${archive}/${prefix}/${id}`;
        let promise = this.hpfs.get(key);
        if (!promise) {
            promise = this.read(archive, `${prefix}${String(id).padStart(5, "0")}.hpf`).then(parseHpf);
            this.hpfs.set(key, promise);
        }
        return promise;
    }
}
