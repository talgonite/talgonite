import { PacketDecrypter, PacketEncrypter, EncryptionType } from "./cipher";
import { ClientCodes, clientEncryption, serverEncryption } from "./protocol";
import { encodeFrame, PacketStream, type Transport } from "./transport";

export interface DecodedPacket {
    readonly opcode: number;
    readonly payload: Uint8Array;
}

/** A framed Dark Ages connection with an optional packet cipher. */
export class GameConnection {
    readonly stream: PacketStream;
    private encrypter: PacketEncrypter | null = null;
    private decrypter: PacketDecrypter | null = null;

    constructor(transport: Transport) {
        this.stream = new PacketStream(transport);
    }

    setCrypto(key: Uint8Array, seed: number, specialSeed?: string): void {
        this.encrypter = new PacketEncrypter(key, seed, specialSeed);
        this.decrypter = new PacketDecrypter(key, seed, specialSeed);
    }

    send(opcode: number, payload: Uint8Array = new Uint8Array()): void {
        const data = new Uint8Array(payload.length + 1);
        data[0] = opcode;
        data.set(payload, 1);
        const type = this.encrypter ? clientEncryption(opcode) : EncryptionType.None;
        const encoded =
            this.encrypter && type !== EncryptionType.None
                ? this.encrypter.encrypt(data, type)
                : data;
        this.stream.transport.send(encodeFrame(encoded));
    }

    async next(timeoutMs?: number): Promise<DecodedPacket> {
        const packet = await this.stream.next(timeoutMs);
        const type = this.decrypter ? serverEncryption(packet.opcode) : EncryptionType.None;
        if (!this.decrypter || type === EncryptionType.None)
            return { opcode: packet.opcode, payload: packet.payload };
        return {
            opcode: packet.opcode,
            payload: this.decrypter.decrypt(packet.payload, type),
        };
    }

    /** Resolves with null when the connection closes. */
    async *packets(): AsyncGenerator<DecodedPacket> {
        while (!this.stream.isClosed) {
            try {
                yield await this.next();
            } catch {
                return;
            }
        }
    }

    close(): void {
        this.stream.close();
    }

    sendVersion(version: number): void {
        this.send(ClientCodes.Version, new Uint8Array([(version >> 8) & 0xff, version & 0xff, 0x4c, 0x4b, 0]));
    }
}
