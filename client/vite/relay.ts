import type { Plugin } from "vite";
import { WebSocketServer } from "ws";
import net from "node:net";

const PATH = "/__talgonite-relay";

/**
 * Dev-only bridge from browser WebSockets to the game's raw TCP servers.
 * The dev server binds to loopback, so only the local machine can reach it.
 */
export function talgoniteRelay(): Plugin {
    return {
        name: "talgonite-relay",
        configureServer(server) {
            const sockets = new WebSocketServer({ noServer: true });
            server.httpServer?.on("upgrade", (request, socket, head) => {
                const url = new URL(request.url ?? "/", "http://localhost");
                if (url.pathname !== PATH) return;
                const host = url.searchParams.get("host") ?? "127.0.0.1";
                const port = Number(url.searchParams.get("port"));
                if (!Number.isInteger(port) || port <= 0 || port > 65535) {
                    socket.destroy();
                    return;
                }

                sockets.handleUpgrade(request, socket, head, (client) => {
                    const tcp = net.connect({ host, port });
                    const pending: Buffer[] = [];
                    let open = false;

                    tcp.setNoDelay(true);
                    tcp.on("connect", () => {
                        open = true;
                        for (const chunk of pending.splice(0)) tcp.write(chunk);
                    });
                    tcp.on("data", (chunk) => {
                        if (client.readyState === client.OPEN) client.send(chunk, { binary: true });
                    });
                    tcp.on("close", () => client.close());
                    tcp.on("error", () => client.close());

                    client.on("message", (data) => {
                        const chunk = Buffer.isBuffer(data)
                            ? data
                            : Array.isArray(data)
                              ? Buffer.concat(data)
                              : Buffer.from(data as ArrayBuffer);
                        if (open) tcp.write(chunk);
                        else pending.push(chunk);
                    });
                    client.on("close", () => tcp.destroy());
                    client.on("error", () => tcp.destroy());
                });
            });
        },
    };
}
