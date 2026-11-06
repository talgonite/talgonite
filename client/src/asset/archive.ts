import { ByteReader, ascii } from "./formats/binary";

export interface ArchiveEntry {
    readonly name: string;
    readonly offset: number;
    readonly size: number;
}

/** A Dark Ages `.dat` archive: a directory of named byte ranges. */
export class DataArchive {
    readonly entries = new Map<string, ArchiveEntry>();

    private readonly bytes: Uint8Array;

    private constructor(bytes: Uint8Array) {
        this.bytes = bytes;
    }

    static parse(bytes: Uint8Array): DataArchive {
        const archive = new DataArchive(bytes);
        const reader = new ByteReader(bytes);
        const count = reader.i32() - 1;
        if (count < 0 || count > 1_000_000) throw new Error(`invalid archive entry count: ${count}`);

        const starts: number[] = [];
        const names: string[] = [];
        for (let i = 0; i < count; i++) {
            starts.push(reader.u32());
            names.push(ascii(reader.read(13)).trim());
        }
        const end = reader.u32();
        starts.push(end);

        for (let i = 0; i < count; i++) {
            const name = names[i]!;
            if (!name) continue;
            const start = starts[i]!;
            const size = starts[i + 1]! - start;
            if (start < 0 || size < 0 || start + size > bytes.byteLength) continue;
            archive.entries.set(name.toLowerCase(), { name, offset: start, size });
        }
        return archive;
    }

    has(name: string): boolean {
        return this.entries.has(name.toLowerCase());
    }

    get(name: string): Uint8Array | undefined {
        const entry = this.entries.get(name.toLowerCase());
        if (!entry) return undefined;
        return this.bytes.subarray(entry.offset, entry.offset + entry.size);
    }

    require(name: string): Uint8Array {
        const bytes = this.get(name);
        if (!bytes) throw new Error(`archive entry not found: ${name}`);
        return bytes;
    }

    list(extension?: string): ArchiveEntry[] {
        const suffix = extension?.toLowerCase();
        return [...this.entries.values()].filter(
            (entry) => !suffix || entry.name.toLowerCase().endsWith(suffix),
        );
    }
}

export function readArchiveFile(file: Uint8Array): DataArchive {
    return DataArchive.parse(file);
}
