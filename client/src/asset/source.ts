import { decodeBatch } from "./batch";

export interface MapMeta {
    readonly id: number;
    readonly width: number;
    readonly height: number;
    readonly name?: string;
}

/** Everything the client needs from the asset backend. */
export interface GameSource {
    read(archive: string, entry: string): Promise<Uint8Array>;
    readMany(archive: string, entries: readonly string[]): Promise<Uint8Array[]>;
    list(archive: string): Promise<string[]>;
    readMap(id: number): Promise<Uint8Array>;
    mapMeta(id: number): Promise<MapMeta | null>;
    describe(): Promise<{ label: string; maps: number[] }>;
}

export class HttpGameSource implements GameSource {
    readonly root: string;

    constructor(root = "/game-data") {
        this.root = root;
    }

    private async response(path: string): Promise<Response> {
        const response = await fetch(`${this.root}/${path}`);
        if (!response.ok) throw new Error(`asset request failed: ${path} (${response.status})`);
        return response;
    }

    async read(archive: string, entry: string): Promise<Uint8Array> {
        return new Uint8Array(await (await this.response(`${archive}/${entry}`)).arrayBuffer());
    }

    async readMany(archive: string, entries: readonly string[]): Promise<Uint8Array[]> {
        const response = await fetch(`${this.root}/__batch`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ archive, entries }),
        });
        if (!response.ok) throw new Error(`batch asset request failed: ${archive}`);
        const frame = decodeBatch(new Uint8Array(await response.arrayBuffer()));
        if (frame.length !== entries.length) throw new Error("batch asset response mismatch");
        return frame;
    }

    async list(archive: string): Promise<string[]> {
        return (await (await this.response(`__list/${archive}`)).json()) as string[];
    }

    async readMap(id: number): Promise<Uint8Array> {
        return new Uint8Array(await (await this.response(`maps/lod${String(id).padStart(3, "0")}.map`)).arrayBuffer());
    }

    async mapMeta(id: number): Promise<MapMeta | null> {
        const response = await fetch(`${this.root}/map-meta/${id}`);
        if (!response.ok) return null;
        return (await response.json()) as MapMeta;
    }

    async describe(): Promise<{ label: string; maps: number[] }> {
        const response = await this.response("__meta");
        return (await response.json()) as { label: string; maps: number[] };
    }
}
