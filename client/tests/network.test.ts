import { describe, expect, it } from "vitest";
import { md5Hex } from "../src/network/md5";
import {
    PacketDecrypter,
    PacketEncrypter,
    PacketCipher,
    EncryptionType,
    generateSpecialKeyTable,
} from "../src/network/cipher";
import { GameConnection } from "../src/network/connection";
import { clientEncryption, serverEncryption, PacketWriter, parseMapInfo } from "../src/network/protocol";
import { encodeFrame, PacketStream, type Transport } from "../src/network/transport";

const hex = (data: Uint8Array) => [...data].map((b) => b.toString(16).padStart(2, "0")).join("");
const KEY = new Uint8Array([1, 2, 3, 4, 5]);

describe("md5", () => {
    it("matches known vectors", () => {
        expect(md5Hex("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
        expect(md5Hex("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
        expect(md5Hex("The quick brown fox jumps over the lazy dog")).toBe(
            "9e107d9d372bb6826bd81d3542a419d6",
        );
    });
});

describe("packet cipher", () => {
    it("matches the Rust reference byte-for-byte", () => {
        const enc = new PacketEncrypter(KEY, 5);
        expect(hex(enc.encrypt(new Uint8Array([87, 0, 0]), EncryptionType.Normal))).toBe(
            "570103000135d0038a594775",
        );
        expect(
            hex(
                enc.encrypt(
                    new Uint8Array([3, ...new TextEncoder().encode("hello")]),
                    EncryptionType.Normal,
                ),
            ),
        ).toBe("03026d636b6c6e07f129533b53473d");
        expect(hex(enc.encrypt(new Uint8Array([69, 0x12, 0x34]), EncryptionType.Normal))).toBe(
            "4503153005b4ed3ea4ce476d",
        );
    });

    it("matches the Rust special-key cipher", () => {
        const enc = new PacketEncrypter(KEY, 5, "Test");
        expect(hex(enc.encrypt(new Uint8Array([87, 0, 0]), EncryptionType.Md5))).toBe(
            "5701326135349c4b690f594775",
        );
        expect(
            hex(
                enc.encrypt(
                    new Uint8Array([3, ...new TextEncoder().encode("hello")]),
                    EncryptionType.Md5,
                ),
            ),
        ).toBe("03025a075f0b5f3563942b08b553473d");
    });

    it("decrypts the Rust reference payload", () => {
        const dec = new PacketDecrypter(KEY, 5);
        expect(
            hex(dec.decrypt(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), EncryptionType.Normal)),
        ).toBe("010305030104");
    });

    it("round-trips through encrypt and decrypt", () => {
        const cipher = new PacketCipher(3);
        const data = new Uint8Array([9, 8, 7, 6, 5]);
        const original = data.slice();
        cipher.crypt(data, 4, KEY);
        expect(data).not.toEqual(original);
        cipher.crypt(data, 4, KEY);
        expect(data).toEqual(original);
    });

    it("generates the expected special key table size", () => {
        expect(generateSpecialKeyTable("Test")).toHaveLength(1024);
    });
});

describe("packet framing", () => {
    class FakeTransport implements Transport {
        sent: Uint8Array[] = [];
        ondata?: (data: Uint8Array) => void;
        onclose?: (reason: string) => void;
        send(data: Uint8Array) {
            this.sent.push(data);
        }
        close() {
            this.onclose?.("closed");
        }
    }

    it("reassembles packets split across chunks", async () => {
        const transport = new FakeTransport();
        const stream = new PacketStream(transport);
        const frame = encodeFrame(new Uint8Array([7, 1, 2, 3]));
        transport.ondata!(frame.subarray(0, 2));
        transport.ondata!(frame.subarray(2));
        const packet = await stream.next();
        expect(packet.opcode).toBe(7);
        expect([...packet.payload]).toEqual([1, 2, 3]);
    });

    it("rejects a bad magic byte", async () => {
        const transport = new FakeTransport();
        const stream = new PacketStream(transport);
        transport.ondata!(new Uint8Array([0xbb, 0, 1, 0]));
        await expect(stream.next()).rejects.toThrow("invalid packet magic");
    });

    it("decrypts server packets through a connection", async () => {
        const transport = new FakeTransport();
        const connection = new GameConnection(transport);
        connection.setCrypto(KEY, 5);
        const server = new PacketEncrypter(KEY, 5);
        const userId = new Uint8Array([0, 0, 0, 42, 2, 0, 0]);
        const encrypted = server.encrypt(new Uint8Array([5, ...userId]), serverEncryption(5));
        transport.ondata!(encodeFrame(encrypted));
        const packet = await connection.next();
        expect(packet.opcode).toBe(5);
        expect(packet.payload.subarray(0, userId.length)).toEqual(userId);
    });

    it("sends encrypted client packets", () => {
        const transport = new FakeTransport();
        const connection = new GameConnection(transport);
        connection.setCrypto(KEY, 5);
        connection.send(3, new Uint8Array([1, 2]));
        expect(transport.sent).toHaveLength(1);
        const frame = transport.sent[0]!;
        expect(frame[0]).toBe(0xaa);
        expect(frame[3]).toBe(3);
        expect(clientEncryption(3)).toBe(EncryptionType.Normal);
    });
});

describe("protocol", () => {
    it("parses map info", () => {
        const writer = new PacketWriter()
            .u16be(42)
            .u8(50)
            .u8(60)
            .u8(1)
            .u16be(0)
            .u16be(0x1234)
            .string949("Crypt");
        const info = parseMapInfo(writer.finish());
        expect(info).toMatchObject({
            id: 42,
            width: 50,
            height: 60,
            checksum: 0x1234,
            name: "Crypt",
        });
    });
});
