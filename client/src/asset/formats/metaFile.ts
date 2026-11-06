import { ByteReader } from "./binary";

export interface MetaFileEntry {
    readonly name: string;
    readonly fields: readonly string[];
}

const decoder = new TextDecoder("euc-kr");

/** Original Dark Ages meta files: Windows-949 names and values. */
export class MetaFile {
    readonly entries: MetaFileEntry[] = [];

    private constructor(bytes: Uint8Array) {
        if (bytes.byteLength === 0) return;
        const reader = new ByteReader(bytes);
        const count = reader.u16be();
        for (let i = 0; i < count; i++) {
            const nameLength = reader.u8();
            const name = decoder.decode(reader.read(nameLength));
            const fieldCount = reader.u16be();
            const fields: string[] = [];
            for (let j = 0; j < fieldCount; j++) {
                const length = reader.u16be();
                fields.push(decoder.decode(reader.read(length)));
            }
            this.entries.push({ name, fields });
        }
    }

    static parse(bytes: Uint8Array): MetaFile {
        return new MetaFile(bytes);
    }

    find(name: string): MetaFileEntry | undefined {
        const lower = name.toLowerCase();
        return this.entries.find((entry) => entry.name.toLowerCase() === lower);
    }
}
