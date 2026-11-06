import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { DataArchive } from "./archive";
import { archiveCandidates, findGameInstall, locateMap } from "./install";
import type { GameSource, MapMeta } from "./source";

/** Node-side source used by tests, tools and the Vite middleware. */
export class NodeGameSource implements GameSource {
    private readonly archives = new Map<string, DataArchive>();

    readonly dir: string;

    constructor(dir: string) {
        this.dir = dir;
    }

    static auto(): NodeGameSource {
        const dir = findGameInstall();
        if (!dir) throw new Error("set TALGONITE_DA_DIR to a Dark Ages install directory");
        return new NodeGameSource(dir);
    }

    private archive(path: string): DataArchive {
        let archive = this.archives.get(path);
        if (!archive) {
            archive = DataArchive.parse(readFileSync(path));
            this.archives.set(path, archive);
        }
        return archive;
    }

    async read(archive: string, entry: string): Promise<Uint8Array> {
        for (const path of archiveCandidates(this.dir, archive)) {
            const bytes = this.archive(path).get(entry);
            if (bytes) return bytes;
        }
        throw new Error(`missing ${archive}/${entry} in ${this.dir}`);
    }

    async readMany(archive: string, entries: readonly string[]): Promise<Uint8Array[]> {
        return Promise.all(entries.map((entry) => this.read(archive, entry).catch(() => new Uint8Array())));
    }

    async list(archive: string): Promise<string[]> {
        const names = new Set<string>();
        for (const path of archiveCandidates(this.dir, archive))
            for (const entry of this.archive(path).list()) names.add(entry.name);
        return [...names];
    }

    async readMap(id: number): Promise<Uint8Array> {
        const path = locateMap(this.dir, id);
        if (!path) throw new Error(`missing map ${id}`);
        return readFileSync(path);
    }

    async mapMeta(id: number): Promise<MapMeta | null> {
        const meta = readActiveMap();
        if (!meta || meta.map_id !== id) return null;
        return { id, width: meta.width, height: meta.height, name: meta.name };
    }

    async describe(): Promise<{ label: string; maps: number[] }> {
        const { existsSync, readdirSync } = await import("node:fs");
        const dir = join(this.dir, "maps");
        if (!existsSync(dir)) return { label: basename(this.dir), maps: [] };
        const maps = readdirSync(dir)
            .map((name) => /^lod(\d+)\.map$/i.exec(name)?.[1])
            .filter((value): value is string => value !== undefined)
            .map(Number)
            .sort((a, b) => a - b);
        return { label: basename(this.dir), maps };
    }
}

function readActiveMap(): { map_id: number; width: number; height: number; name?: string } | null {
    const home = process.env.HOME;
    if (!home) return null;
    try {
        return JSON.parse(
            readFileSync(join(home, ".local", "share", "Talgonite", "active_map.json"), "utf8"),
        );
    } catch {
        return null;
    }
}
