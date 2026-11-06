import { ByteReader } from "../asset/formats/binary";
import { EncryptionType } from "./cipher";

export const ClientCodes = {
    Version: 0,
    CreateCharInitial: 2,
    Login: 3,
    CreateCharFinalize: 4,
    MapDataRequest: 5,
    ClientWalk: 6,
    ExitRequest: 11,
    DisplayEntityRequest: 12,
    PublicMessage: 14,
    SpellUse: 15,
    ClientRedirected: 16,
    Turn: 17,
    NoticeRequest: 75,
    ServerTableRequest: 87,
    RefreshRequest: 56,
    HeartBeat: 69,
    HomepageRequest: 104,
    SynchronizeTicks: 117,
    MetaDataRequest: 123,
} as const;

export const ServerCodes = {
    ConnectionInfo: 0,
    LoginMessage: 2,
    Redirect: 3,
    Location: 4,
    UserId: 5,
    DisplayVisibleEntities: 7,
    Attributes: 8,
    ServerMessage: 10,
    ClientWalkResponse: 11,
    CreatureWalk: 12,
    DisplayPublicMessage: 13,
    RemoveEntity: 14,
    EntityTurn: 17,
    MapInfo: 21,
    BodyAnimation: 26,
    MapChangeComplete: 31,
    LightLevel: 32,
    Animation: 41,
    Door: 50,
    DisplayPlayer: 51,
    Effect: 58,
    HeartBeatResponse: 59,
    MapData: 60,
    MapChangePending: 103,
    AcceptConnection: 126,
    LoginNotice: 96,
    LoginControl: 102,
    ServerTableResponse: 86,
    MapLoadComplete: 88,
    SynchronizeTicksResponse: 104,
    MetaData: 111,
} as const;

const CLIENT_NONE = new Set<number>([0, 16, 72]);
const CLIENT_NORMAL = new Set<number>([2, 3, 4, 11, 38, 45, 58, 66, 67, 75, 87, 98, 104, 113, 115, 123]);

const SERVER_NONE = new Set<number>([0, 3, 64, 126]);
const SERVER_NORMAL = new Set<number>([1, 2, 10, 86, 96, 98, 102, 111]);

export function clientEncryption(opcode: number): EncryptionType {
    if (CLIENT_NONE.has(opcode)) return EncryptionType.None;
    if (CLIENT_NORMAL.has(opcode)) return EncryptionType.Normal;
    return EncryptionType.Md5;
}

export function serverEncryption(opcode: number): EncryptionType {
    if (SERVER_NONE.has(opcode)) return EncryptionType.None;
    if (SERVER_NORMAL.has(opcode)) return EncryptionType.Normal;
    return EncryptionType.Md5;
}

export const PACKET_MAGIC = 0xaa;

const text949 = new TextDecoder("euc-kr");

/** Dark Ages strings are length-prefixed Windows-949; login fields are ASCII. */
export function decode949(bytes: Uint8Array): string {
    try {
        return text949.decode(bytes);
    } catch {
        return [...bytes].map((byte) => String.fromCharCode(byte)).join("");
    }
}

export function encode949(text: string): Uint8Array {
    const bytes: number[] = [];
    for (const char of text) {
        const code = char.codePointAt(0)!;
        if (code < 0x80) bytes.push(code);
        else bytes.push(0x3f);
    }
    return new Uint8Array(bytes);
}

export class PacketWriter {
    private readonly bytes: number[] = [];

    u8(value: number): this {
        this.bytes.push(value & 0xff);
        return this;
    }

    u16be(value: number): this {
        this.bytes.push((value >> 8) & 0xff, value & 0xff);
        return this;
    }

    u32be(value: number): this {
        this.bytes.push(
            (value >>> 24) & 0xff,
            (value >>> 16) & 0xff,
            (value >>> 8) & 0xff,
            value & 0xff,
        );
        return this;
    }

    raw(data: Uint8Array): this {
        for (const byte of data) this.bytes.push(byte);
        return this;
    }

    string949(value: string): this {
        const bytes = encode949(value);
        this.u8(bytes.length);
        return this.raw(bytes);
    }

    finish(): Uint8Array {
        return Uint8Array.from(this.bytes);
    }
}

export interface LoginMessage {
    readonly type: number;
    readonly message: string;
}

export interface Redirect {
    readonly host: string;
    readonly port: number;
    readonly serverType: number;
    readonly seed: number;
    readonly key: Uint8Array;
    readonly name: string;
    readonly id: number;
}

export interface ConnectionInfo {
    readonly checksum: number;
    readonly seed: number;
    readonly key: Uint8Array;
}

export interface MapInfo {
    readonly id: number;
    readonly width: number;
    readonly height: number;
    readonly flags: number;
    readonly checksum: number;
    readonly name: string;
}

export interface VisibleEntity {
    readonly kind: "item" | "creature";
    readonly x: number;
    readonly y: number;
    readonly id: number;
    readonly sprite: number;
    readonly color: number;
    readonly direction: number;
    readonly entityType: number;
    readonly name?: string;
}

export interface DisplayPlayer {
    readonly x: number;
    readonly y: number;
    readonly direction: number;
    readonly id: number;
    readonly name: string;
    readonly headSprite: number;
    readonly bodySprite: number;
    readonly pantsColor: number;
    readonly armorSprite1: number;
    readonly bootsSprite: number;
    readonly armorSprite2: number;
    readonly shieldSprite: number;
    readonly weaponSprite: number;
    readonly headColor: number;
    readonly bootsColor: number;
    readonly accessoryColor1: number;
    readonly accessorySprite1: number;
    readonly accessoryColor2: number;
    readonly accessorySprite2: number;
    readonly accessoryColor3: number;
    readonly accessorySprite3: number;
    readonly overcoatSprite: number;
    readonly overcoatColor: number;
    readonly bodyColor: number;
    readonly faceSprite: number;
    readonly isMale: boolean;
    readonly isDead: boolean;
    readonly overrideSprite: number | null;
    readonly hidden: boolean;
}

export function parseConnectionInfo(bytes: Uint8Array): ConnectionInfo | { tooLow: number; url: string } {
    const reader = new ByteReader(bytes);
    if (reader.u8() === 1) {
        const tooLow = reader.u16be();
        const length = reader.u8();
        return { tooLow, url: decode949(reader.read(length)) };
    }
    const checksum = reader.u32be();
    const seed = reader.u8();
    const key = reader.read(reader.u8());
    return { checksum, seed, key };
}

export function parseRedirect(bytes: Uint8Array): Redirect {
    const reader = new ByteReader(bytes);
    const ip = reader.u32();
    const host = [ip & 0xff, (ip >>> 8) & 0xff, (ip >>> 16) & 0xff, (ip >>> 24) & 0xff].join(".");
    const port = reader.u16be();
    const serverType = reader.u8();
    const seed = reader.u8();
    const key = reader.read(reader.u8());
    const name = decode949(reader.read(reader.u8()));
    const id = reader.u32be();
    return { host, port, serverType, seed, key, name, id };
}

export function parseLoginMessage(bytes: Uint8Array): LoginMessage {
    const reader = new ByteReader(bytes);
    const type = reader.u8();
    const message = decode949(reader.read(reader.u8()));
    return { type, message };
}

export function parseMapInfo(bytes: Uint8Array): MapInfo {
    const reader = new ByteReader(bytes);
    const id = reader.u16be();
    const width = reader.u8();
    const height = reader.u8();
    const flags = reader.u8();
    reader.u16be();
    const checksum = reader.u16be();
    const name = decode949(reader.read(reader.u8()));
    return { id, width, height, flags, checksum, name };
}

export function parseUserId(bytes: Uint8Array): { id: number; direction: number } {
    const reader = new ByteReader(bytes);
    const id = reader.u32be();
    const direction = reader.u8();
    reader.u8();
    reader.u8();
    return { id, direction };
}

export function parseLocation(bytes: Uint8Array): { x: number; y: number } {
    const reader = new ByteReader(bytes);
    return { x: reader.u16be(), y: reader.u16be() };
}

export function parseRemoveEntity(bytes: Uint8Array): number {
    return new ByteReader(bytes).u32be();
}

export function parseVisibleEntities(bytes: Uint8Array): VisibleEntity[] {
    const reader = new ByteReader(bytes);
    const count = reader.u16be();
    const entities: VisibleEntity[] = [];
    for (let i = 0; i < count; i++) {
        const x = reader.u16be();
        const y = reader.u16be();
        const id = reader.u32be();
        const sprite = reader.u16be();
        if (sprite >= 0x8000) {
            const color = reader.u8();
            reader.skip(2);
            entities.push({
                kind: "item",
                x,
                y,
                id,
                sprite: sprite - 0x8000,
                color,
                direction: 0,
                entityType: 0,
            });
        } else if (sprite >= 0x4000) {
            reader.skip(4);
            const direction = reader.u8();
            reader.u8();
            const entityType = reader.u8();
            let name: string | undefined;
            if (entityType === 2) name = decode949(reader.read(reader.u8()));
            entities.push({
                kind: "creature",
                x,
                y,
                id,
                sprite: sprite - 0x4000,
                color: 0,
                direction,
                entityType,
                name,
            });
        } else {
            throw new Error(`unknown visible entity sprite ${sprite}`);
        }
    }
    return entities;
}

export function parseDisplayPlayer(bytes: Uint8Array): DisplayPlayer {
    const reader = new ByteReader(bytes);
    const x = reader.u16be();
    const y = reader.u16be();
    const direction = reader.u8();
    const id = reader.u32be();
    const headSprite = reader.u16be();

    const base = {
        x,
        y,
        direction,
        id,
        headSprite,
        bodySprite: 0,
        name: "",
        pantsColor: 0,
        armorSprite1: 0,
        bootsSprite: 0,
        armorSprite2: 0,
        shieldSprite: 0,
        weaponSprite: 0,
        headColor: 0,
        bootsColor: 0,
        accessoryColor1: 0,
        accessorySprite1: 0,
        accessoryColor2: 0,
        accessorySprite2: 0,
        accessoryColor3: 0,
        accessorySprite3: 0,
        overcoatSprite: 0,
        overcoatColor: 0,
        bodyColor: 0,
        faceSprite: 0,
        isMale: true,
        isDead: false,
        overrideSprite: null as number | null,
        hidden: false,
    };

    let appearance = base;
    if (headSprite === 0xffff) {
        const sprite = reader.u16be() & ~0x4000 & ~0x8000;
        const headColor = reader.u8();
        const bootsColor = reader.u8();
        reader.skip(6);
        appearance = { ...base, overrideSprite: sprite, headColor, bootsColor };
    } else {
        let bodySprite = reader.u8();
        const armorSprite1 = reader.u16be();
        const bootsSprite = reader.u8();
        const armorSprite2 = reader.u16be();
        const shieldSprite = reader.u8();
        const weaponSprite = reader.u16be();
        const headColor = reader.u8();
        const bootsColor = reader.u8();
        const accessoryColor1 = reader.u8();
        const accessorySprite1 = reader.u16be();
        const accessoryColor2 = reader.u8();
        const accessorySprite2 = reader.u16be();
        const accessoryColor3 = reader.u8();
        const accessorySprite3 = reader.u16be();
        reader.u8();
        reader.u8();
        const overcoatSprite = reader.u16be();
        const overcoatColor = reader.u8();
        const bodyColor = reader.u8();
        reader.u8();
        const faceSprite = reader.u8();

        const pantsColor = bodySprite % 16;
        if (pantsColor !== 0) bodySprite -= pantsColor;
        const isMale = [16, 48, 80, 112, 128, 160].includes(bodySprite);
        const isDead = bodySprite === 48 || bodySprite === 64;
        appearance = {
            ...base,
            bodySprite,
            pantsColor,
            armorSprite1,
            bootsSprite,
            armorSprite2,
            shieldSprite,
            weaponSprite,
            headColor,
            bootsColor,
            accessoryColor1,
            accessorySprite1,
            accessoryColor2,
            accessorySprite2,
            accessoryColor3,
            accessorySprite3,
            overcoatSprite,
            overcoatColor,
            bodyColor,
            faceSprite,
            isMale,
            isDead,
            hidden: bodySprite === 0,
        };
    }

    reader.u8();
    const name = decode949(reader.read(reader.u8()));
    if (reader.remaining > 0) reader.read(reader.u8());
    return { ...appearance, name };
}
