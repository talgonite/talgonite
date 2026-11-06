import type { Plugin } from "vite";
import { NodeGameSource } from "../src/asset/node-source";
import { findGameInstall } from "../src/asset/install";
import { encodeBatch } from "../src/asset/batch";

const PREFIX = "/game-data/";

/** Serves entries from the configured Dark Ages install without copying the archives. */
export function gameData(): Plugin {
    let source: NodeGameSource | null = null;
    const root = () => {
        if (!source) {
            const dir = findGameInstall();
            if (!dir) throw new Error("no Dark Ages install found; set TALGONITE_DA_DIR in client/.env");
            source = new NodeGameSource(dir);
        }
        return source;
    };

    return {
        name: "talgonite-game-data",
        configureServer(server) {
            server.middlewares.use(async (request, response, next) => {
                const url = request.url;
                if (!url?.startsWith(PREFIX)) return next();
                const path = decodeURIComponent(url.slice(PREFIX.length).split("?")[0] ?? "");
                try {
                    if (path === "__batch" && request.method === "POST") {
                        const body = await new Promise<string>((resolve, reject) => {
                            let text = "";
                            request.setEncoding("utf8");
                            request.on("data", (chunk) => (text += chunk));
                            request.on("end", () => resolve(text));
                            request.on("error", reject);
                        });
                        const parsed = JSON.parse(body) as { archive: string; entries: string[] };
                        const entries = parsed.entries.map(String);
                        const bytes = await Promise.all(
                            entries.map((entry) =>
                                root().read(parsed.archive, entry).catch(() => new Uint8Array()),
                            ),
                        );
                        response.setHeader("content-type", "application/octet-stream");
                        response.end(Buffer.from(encodeBatch(bytes)));
                        return;
                    }

                    if (path.startsWith("__list/")) {
                        const archive = path.slice("__list/".length);
                        response.setHeader("content-type", "application/json");
                        response.end(JSON.stringify(await root().list(archive)));
                        return;
                    }

                    if (path === "__meta") {
                        response.setHeader("content-type", "application/json");
                        response.end(JSON.stringify(await root().describe()));
                        return;
                    }

                    if (path.startsWith("map-meta/")) {
                        const id = Number(path.slice("map-meta/".length));
                        const meta = await root().mapMeta(id);
                        if (!meta) {
                            response.statusCode = 404;
                            response.end();
                            return;
                        }
                        response.setHeader("content-type", "application/json");
                        response.end(JSON.stringify(meta));
                        return;
                    }

                    if (path.startsWith("maps/")) {
                        const id = Number(/lod(\d+)\.map$/i.exec(path)?.[1]);
                        if (!Number.isFinite(id)) throw new Error(`invalid map path: ${path}`);
                        const bytes = await root().readMap(id);
                        response.setHeader("content-type", "application/octet-stream");
                        response.end(bytes);
                        return;
                    }

                    const slash = path.indexOf("/");
                    if (slash <= 0) throw new Error(`invalid asset path: ${path}`);
                    const archive = path.slice(0, slash);
                    const entry = path.slice(slash + 1);
                    const bytes = await root().read(archive, entry);
                    response.setHeader("content-type", "application/octet-stream");
                    response.end(bytes);
                } catch (error) {
                    response.statusCode = 404;
                    response.end(String(error));
                }
            });
        },
    };
}
