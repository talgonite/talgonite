/** Binary framing for one batched archive read: u32 count, u32 lengths, then entry bytes. */
export function encodeBatch(entries: readonly Uint8Array[]): Uint8Array {
    const header = 4 + entries.length * 4;
    const total = header + entries.reduce((sum, entry) => sum + entry.byteLength, 0);
    const buffer = new ArrayBuffer(total);
    const view = new DataView(buffer);
    const out = new Uint8Array(buffer);
    view.setUint32(0, entries.length, true);
    let offset = 4;
    for (const entry of entries) {
        view.setUint32(offset, entry.byteLength, true);
        offset += 4;
    }
    offset = header;
    for (const entry of entries) {
        out.set(entry, offset);
        offset += entry.byteLength;
    }
    return out;
}

export function decodeBatch(bytes: Uint8Array): Uint8Array[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(0, true);
    let offset = 4;
    const lengths: number[] = [];
    for (let i = 0; i < count; i++) {
        lengths.push(view.getUint32(offset, true));
        offset += 4;
    }
    const entries: Uint8Array[] = [];
    for (const length of lengths) {
        entries.push(bytes.subarray(offset, offset + length));
        offset += length;
    }
    return entries;
}
