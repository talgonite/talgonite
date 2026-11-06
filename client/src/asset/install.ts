import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";

export interface GameInstall {
    readonly dir: string;
    readonly maps: readonly string[];
}

const CORE_ARCHIVES = ["seo.dat", "ia.dat", "hades.dat", "Legend.dat", "roh.dat"];

let envLoaded = false;
function loadDotEnv(): void {
    if (envLoaded) return;
    envLoaded = true;
    const file = [resolve("client/.env"), resolve(".env")].find((path) => existsSync(path));
    if (!file) return;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
        const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
        if (!match) continue;
        const [, key, raw] = match;
        if (!key || raw === undefined || process.env[key] !== undefined) continue;
        process.env[key] = raw.replace(/^(['"])(.*)\1$/, "$2");
    }
}

function hasKhanArchive(dir: string): boolean {
    try {
        return readdirSync(dir).some((name) => /^khan.*\.dat$/i.test(name));
    } catch {
        return false;
    }
}

export function isGameInstall(dir: string): boolean {
    return (
        CORE_ARCHIVES.every((archive) => existsSync(join(dir, archive))) && hasKhanArchive(dir)
    );
}

function mapDir(dir: string): string | null {
    const maps = join(dir, "maps");
    return existsSync(maps) ? maps : null;
}

export function describeInstall(dir: string): GameInstall {
    const maps = mapDir(dir);
    return {
        dir: resolve(dir),
        maps: maps ? readdirSync(maps).filter((name) => name.toLowerCase().endsWith(".map")) : [],
    };
}

/** `TALGONITE_DA_DIR` (also read from `client/.env`), then common install locations. */
export function findGameInstall(explicit?: string): string | null {
    loadDotEnv();
    const preferred = explicit ?? process.env.TALGONITE_DA_DIR;
    if (preferred) {
        const dir = resolve(preferred);
        return isGameInstall(dir) ? dir : null;
    }

    const home = homedir();
    const direct = [
        join(home, ".wine", "drive_c", "Program Files (x86)", "KRU", "Dark Ages"),
        join(home, ".wine", "drive_c", "Program Files", "KRU", "Dark Ages"),
        join(home, "Downloads", "Legends_Live_05202023", "Legends"),
        join(home, "Games", "Legends"),
        join(home, ".local", "share", "Talgonite"),
    ];
    for (const dir of direct) if (isGameInstall(dir)) return dir;

    for (const root of [join(home, "Downloads"), join(home, "Games")]) {
        if (!existsSync(root)) continue;
        let entries: string[] = [];
        try {
            entries = readdirSync(root);
        } catch {
            continue;
        }
        for (const entry of entries) {
            const candidate = join(root, entry);
            try {
                if (!statSync(candidate).isDirectory()) continue;
            } catch {
                continue;
            }
            if (isGameInstall(candidate)) return candidate;
            for (const child of readdirSync(candidate)) {
                const nested = join(candidate, child);
                try {
                    if (statSync(nested).isDirectory() && isGameInstall(nested)) return nested;
                } catch {
                    // ignore unreadable directories
                }
            }
        }
    }
    return null;
}

/** Physical archive names for a logical archive. Classic installs split khan across several files. */
export function archiveCandidates(dir: string, logical: string): string[] {
    const name = logical.toLowerCase().replace(/\.dat$/, "");
    const exact = join(dir, `${name}.dat`);
    if (existsSync(exact)) return [exact];
    try {
        const files = readdirSync(dir);
        const match = files.find((entry) => entry.toLowerCase() === `${name}.dat`);
        if (match) return [join(dir, match)];
        if (name !== "khan" && name !== "khanpal") return [];
        return files
            .filter((entry) => /^khan.*\.dat$/i.test(entry))
            .map((entry) => join(dir, entry));
    } catch {
        return [];
    }
}

export function locateMap(dir: string, mapId: number): string | null {
    const name = `lod${mapId}.map`.toLowerCase();
    const candidates = [join(dir, "maps", name), join(dir, name), join(dir, "maps", `lod${String(mapId).padStart(3, "0")}.map`.toLowerCase())];
    for (const candidate of candidates) if (existsSync(candidate)) return candidate;
    return null;
}

export function readInstallFile(dir: string, relative: string): Uint8Array {
    return readFileSync(join(dir, relative));
}

export function installLabel(dir: string): string {
    return basename(dir);
}
