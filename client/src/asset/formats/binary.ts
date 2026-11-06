export class ByteReader {
    private readonly view: DataView;
    offset = 0;

    readonly bytes: Uint8Array;

    constructor(bytes: Uint8Array) {
        this.bytes = bytes;
        this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }

    get length(): number {
        return this.bytes.byteLength;
    }

    get remaining(): number {
        return this.length - this.offset;
    }

    seek(offset: number): this {
        if (offset < 0 || offset > this.length) throw new RangeError(`seek out of range: ${offset}`);
        this.offset = offset;
        return this;
    }

    skip(count: number): this {
        return this.seek(this.offset + count);
    }

    u8(): number {
        return this.view.getUint8(this.offset++);
    }

    i8(): number {
        return this.view.getInt8(this.offset++);
    }

    u16(): number {
        const value = this.view.getUint16(this.offset, true);
        this.offset += 2;
        return value;
    }

    i16(): number {
        const value = this.view.getInt16(this.offset, true);
        this.offset += 2;
        return value;
    }

    u32(): number {
        const value = this.view.getUint32(this.offset, true);
        this.offset += 4;
        return value;
    }

    i32(): number {
        const value = this.view.getInt32(this.offset, true);
        this.offset += 4;
        return value;
    }

    f32(): number {
        const value = this.view.getFloat32(this.offset, true);
        this.offset += 4;
        return value;
    }

    u16be(): number {
        const value = this.view.getUint16(this.offset, false);
        this.offset += 2;
        return value;
    }

    i16be(): number {
        const value = this.view.getInt16(this.offset, false);
        this.offset += 2;
        return value;
    }

    u32be(): number {
        const value = this.view.getUint32(this.offset, false);
        this.offset += 4;
        return value;
    }

    slice(offset: number, length: number): Uint8Array {
        if (offset < 0 || length < 0 || offset + length > this.length)
            throw new RangeError(`slice out of range: ${offset}+${length}/${this.length}`);
        return this.bytes.subarray(offset, offset + length);
    }

    read(count: number): Uint8Array {
        const value = this.slice(this.offset, count);
        this.offset += count;
        return value;
    }

    rest(): Uint8Array {
        return this.read(this.remaining);
    }
}

export function ascii(bytes: Uint8Array, start = 0, end = bytes.length): string {
    let text = "";
    for (let i = start; i < end && bytes[i]; i++) text += String.fromCharCode(bytes[i]!);
    return text;
}

export function rgb565(value: number): [number, number, number] {
    const r = (value >> 11) & 0x1f;
    const g = (value >> 5) & 0x3f;
    const b = value & 0x1f;
    return [r * 255 / 31, g * 255 / 63, b * 255 / 31].map(Math.round) as [
        number,
        number,
        number,
    ];
}

export function rgb555(value: number): [number, number, number] {
    const r = (value >> 10) & 0x1f;
    const g = (value >> 5) & 0x1f;
    const b = value & 0x1f;
    return [r * 255 / 31, g * 255 / 31, b * 255 / 31].map(Math.round) as [
        number,
        number,
        number,
    ];
}
