/** HPF wall strips: an optional custom LZW-like compression, then 28-byte rows. */
export function decompressHpf(buffer: Uint8Array): Uint8Array {
    let k = 7;
    let value = 0;
    let l = 0;
    const output: number[] = [];

    const intOdd = new Uint32Array(256);
    const intEven = new Uint32Array(256);
    const bytePair = new Uint8Array(513);

    for (let i = 0; i < 256; i++) {
        intOdd[i] = 2 * i + 1;
        intEven[i] = 2 * i + 2;
        bytePair[i * 2 + 1] = i;
        bytePair[i * 2 + 2] = i;
    }

    while (value !== 0x100) {
        value = 0;
        while (value <= 0xff) {
            if (k === 7) {
                l += 1;
                k = 0;
            } else {
                k += 1;
            }
            value = buffer[4 + l - 1]! & (1 << k) ? intEven[value]! : intOdd[value]!;
        }

        let v3 = value;
        let v2 = bytePair[value]!;

        while (v3 !== 0 && v2 !== 0) {
            const i = bytePair[v2]!;
            let j = intOdd[i]!;
            if (j === v2) {
                j = intEven[i]!;
                intEven[i] = v3;
            } else {
                intOdd[i] = v3;
            }
            if (intOdd[v2] === v3) {
                intOdd[v2] = j;
            } else {
                intEven[v2] = j;
            }
            bytePair[v3] = i;
            bytePair[j] = v2;
            v3 = i;
            v2 = bytePair[v3]!;
        }

        value = (value + 0xffffff00) >>> 0;
        if (value === 0x100) continue;
        output.push(value & 0xff);
    }

    return Uint8Array.from(output);
}

export interface HpfFile {
    readonly width: number;
    readonly height: number;
    /** Palette indices, row-major. */
    readonly data: Uint8Array;
}

export function parseHpf(bytes: Uint8Array): HpfFile {
    const signature = (bytes[0]! | (bytes[1]! << 8) | (bytes[2]! << 16) | (bytes[3]! << 24)) >>> 0;
    const data = signature === 0xff02aa55 ? decompressHpf(bytes).subarray(8) : bytes.subarray(8);
    const height = Math.floor(data.length / 28);
    return { width: 28, height, data };
}
