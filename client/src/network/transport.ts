export interface Transport {
    send(data: Uint8Array): void;
    close(): void;
    ondata?: (data: Uint8Array) => void;
    onclose?: (reason: string) => void;
}

/** One WebSocket maps to one raw TCP connection through the dev relay. */
export class RelayTransport implements Transport {
    private readonly socket: WebSocket;
    ondata?: (data: Uint8Array) => void;
    onclose?: (reason: string) => void;

    private constructor(socket: WebSocket) {
        this.socket = socket;
        socket.binaryType = "arraybuffer";
        socket.onmessage = (event) => {
            if (typeof event.data === "string") return;
            this.ondata?.(new Uint8Array(event.data as ArrayBuffer));
        };
        socket.onclose = () => this.onclose?.("relay closed");
        socket.onerror = () => this.onclose?.("relay error");
    }

    static connect(host: string, port: number): Promise<RelayTransport> {
        return new Promise((resolve, reject) => {
            const protocol = location.protocol === "https:" ? "wss:" : "ws:";
            const url = `${protocol}//${location.host}/__talgonite-relay?host=${encodeURIComponent(host)}&port=${port}`;
            const socket = new WebSocket(url);
            const transport = new RelayTransport(socket);
            socket.onopen = () => resolve(transport);
            socket.onerror = () => reject(new Error(`relay connection to ${host}:${port} failed`));
            socket.onclose = () => {
                transport.onclose?.("relay closed");
                reject(new Error(`relay connection to ${host}:${port} closed`));
            };
        });
    }

    send(data: Uint8Array): void {
        this.socket.send(data.slice().buffer as ArrayBuffer);
    }

    close(): void {
        this.socket.close();
    }
}

export interface RawPacket {
    readonly opcode: number;
    readonly payload: Uint8Array;
}

/** Buffers TCP chunks into Dark Ages packets. */
export class PacketStream {
    private buffer = new Uint8Array(0);
    private readonly queue: RawPacket[] = [];
    private waiter: { resolve: (packet: RawPacket) => void; reject: (error: Error) => void } | null =
        null;
    private closed: string | null = null;
    readonly transport: Transport;

    constructor(transport: Transport) {
        this.transport = transport;
        transport.ondata = (chunk) => this.feed(chunk);
        transport.onclose = (reason) => this.close(reason);
    }

    feed(chunk: Uint8Array): void {
        if (chunk.length === 0) return;
        const joined = new Uint8Array(this.buffer.length + chunk.length);
        joined.set(this.buffer);
        joined.set(chunk, this.buffer.length);
        this.buffer = joined;
        this.drain();
    }

    close(reason = "connection closed"): void {
        if (this.closed) return;
        this.closed = reason;
        if (this.waiter) {
            const waiter = this.waiter;
            this.waiter = null;
            waiter.reject(new Error(reason));
        }
    }

    get isClosed(): boolean {
        return this.closed !== null;
    }

    next(timeoutMs?: number): Promise<RawPacket> {
        const packet = this.queue.shift();
        if (packet) return Promise.resolve(packet);
        if (this.closed) return Promise.reject(new Error(this.closed));

        return new Promise((resolve, reject) => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const settle = (packet: RawPacket) => {
                if (timer !== undefined) clearTimeout(timer);
                this.waiter = null;
                resolve(packet);
            };
            this.waiter = { resolve: settle, reject };
            if (timeoutMs !== undefined) {
                timer = setTimeout(() => {
                    if (this.waiter?.reject !== reject) return;
                    this.waiter = null;
                    reject(new Error("timed out waiting for a packet"));
                }, timeoutMs);
            }
        });
    }

    private drain(): void {
        while (this.buffer.length >= 3) {
            if (this.buffer[0] !== 0xaa) {
                this.close(`invalid packet magic ${this.buffer[0]}`);
                return;
            }
            const length = (this.buffer[1]! << 8) | this.buffer[2]!;
            if (this.buffer.length < 3 + length) return;
            const payload = this.buffer.slice(3, 3 + length);
            this.buffer = this.buffer.subarray(3 + length);
            const packet = { opcode: payload[0] ?? 0, payload: payload.subarray(1) };
            const waiter = this.waiter;
            if (waiter) {
                this.waiter = null;
                waiter.resolve(packet);
            } else {
                this.queue.push(packet);
            }
        }
    }
}

export function encodeFrame(bytes: Uint8Array): Uint8Array {
    const frame = new Uint8Array(3 + bytes.length);
    frame[0] = 0xaa;
    frame[1] = (bytes.length >> 8) & 0xff;
    frame[2] = bytes.length & 0xff;
    frame.set(bytes, 3);
    return frame;
}
