import { md5, md5Hex } from "./md5";

export const EncryptionType = {
    None: 0,
    Normal: 1,
    Md5: 2,
} as const;
export type EncryptionType = (typeof EncryptionType)[keyof typeof EncryptionType];

function generateSalt(seed: number): Uint8Array {
    const salt = new Uint8Array(256);
    const trunc = (value: number) => Math.trunc(value);
    for (let i = 0; i < 256; i++) {
        let value: number;
        switch (seed) {
            case 0:
                value = i;
                break;
            case 1:
                value = (i % 2 !== 0 ? -1 : 1) * trunc((i + 1) / 2) + 128;
                break;
            case 2:
                value = 255 - i;
                break;
            case 3:
                value = (i % 2 !== 0 ? -1 : 1) * trunc((255 - i) / 2) + 128;
                break;
            case 4:
                value = trunc(i / 16) * trunc(i / 16);
                break;
            case 5:
                value = (2 * i) % 256;
                break;
            case 6:
                value = 255 - ((2 * i) % 256);
                break;
            case 7:
                value = i > 127 ? 2 * i - 256 : 255 - 2 * i;
                break;
            case 8:
                value = i > 127 ? 511 - 2 * i : 2 * i;
                break;
            case 9: {
                const group = trunc((i - 128) / 8);
                value = 255 - ((group * group) % 256);
                break;
            }
            default:
                value = 0;
        }
        salt[i] = value & 0xff;
    }
    return salt;
}

export function generateSpecialKeyTable(seed: string): Uint8Array {
    let table = md5Hex(md5Hex(seed));
    for (let i = 0; i < 31; i++) table += md5Hex(table);
    return new TextEncoder().encode(table);
}

/** XOR stream cipher shared by every Dark Ages packet kind. */
export class PacketCipher {
    private readonly salt: Uint8Array;

    constructor(seed: number) {
        this.salt = generateSalt(seed);
    }

    crypt(data: Uint8Array, ordinal: number, key: Uint8Array): void {
        const keyLength = key.length;
        for (let i = 0; i < data.length; i++) {
            const tableKeyIndex = Math.floor(i / keyLength) % this.salt.length;
            let value = data[i]! ^ this.salt[tableKeyIndex]! ^ key[i % keyLength]!;
            if (tableKeyIndex !== ordinal) value ^= this.salt[ordinal]!;
            data[i] = value;
        }
    }
}

function keyFor(
    key: Uint8Array,
    special: Uint8Array | null,
    a: number,
    b: number,
    type: EncryptionType,
): Uint8Array {
    if (type === EncryptionType.Normal || !special) return key;
    const out = new Uint8Array(9);
    for (let i = 0; i < 9; i++) {
        const index = (i * (9 * i + b * b) + a) % special.length;
        out[i] = special[index]!;
    }
    return out;
}

export class PacketEncrypter {
    private readonly key: Uint8Array;
    private readonly special: Uint8Array | null;
    private readonly cipher: PacketCipher;
    private randState = 1;
    private ordinal = 0;

    constructor(key: Uint8Array, seed: number, specialSeed?: string) {
        this.key = key;
        this.cipher = new PacketCipher(seed);
        this.special = specialSeed === undefined ? null : generateSpecialKeyTable(specialSeed);
    }

    encrypt(data: Uint8Array, type: EncryptionType = EncryptionType.Normal): Uint8Array {
        const rand = this.nextRand();
        this.ordinal = (this.ordinal + 1) & 0xff;
        return this.encryptWithRandom(this.ordinal, data, rand, type);
    }

    private encryptWithRandom(
        ordinal: number,
        data: Uint8Array,
        specialKeySeed: number,
        type: EncryptionType,
    ): Uint8Array {
        const opcode = data[0]!;
        let a = ((specialKeySeed % 65277) + 256) & 0xffff;
        const b = 100;

        const padded = new Uint8Array(data.length + (this.special ? 2 : 1));
        padded.set(data);
        if (this.special) padded[data.length + 1] = opcode;

        const encrypted = padded.subarray(1);
        this.cipher.crypt(encrypted, ordinal, keyFor(this.key, this.special, a, b, type));

        const body = new Uint8Array(padded.length + 1);
        body[0] = opcode;
        body[1] = ordinal;
        body.set(padded.subarray(1), 2);

        const hash = md5(body);
        a ^= 0x7470;
        const tail = new Uint8Array(7);
        tail[0] = hash[13]!;
        tail[1] = hash[3]!;
        tail[2] = hash[11]!;
        tail[3] = hash[7]!;
        tail[4] = a & 0xff;
        tail[5] = b ^ 0x23;
        tail[6] = (a >> 8) & 0xff;
        const out = new Uint8Array(body.length + tail.length);
        out.set(body);
        out.set(tail, body.length);
        return out;
    }

    private nextRand(): number {
        this.randState = (Math.imul(this.randState, 0x343fd) + 0x269ec3) >>> 0;
        return (this.randState >>> 16) & 0x7fff;
    }
}

export class PacketDecrypter {
    private readonly key: Uint8Array;
    private readonly special: Uint8Array | null;
    private readonly cipher: PacketCipher;

    constructor(key: Uint8Array, seed: number, specialSeed?: string) {
        this.key = key;
        this.cipher = new PacketCipher(seed);
        this.special = specialSeed === undefined ? null : generateSpecialKeyTable(specialSeed);
    }

    decrypt(payload: Uint8Array, type: EncryptionType = EncryptionType.Normal): Uint8Array {
        if (payload.length < 4) return new Uint8Array();
        const ordinal = payload[0]!;
        const last = payload.length;
        const a = (((payload[last - 1]! << 8) | payload[last - 3]!) ^ 0x6474) & 0xffff;
        const b = payload[last - 2]! ^ 0x24;
        const body = payload.slice(1, last - 3);
        this.cipher.crypt(body, ordinal, keyFor(this.key, this.special, a, b, type));
        return body;
    }
}
