import type { Resource, World } from "@dylanebert/shallot";
import type { AssetCache } from "../asset/cache";
import { parsePalette, PaletteTable } from "../asset/formats/palette";
import { parseEpf } from "../asset/formats/epf";
import { parseMpf } from "../asset/formats/mpf";
import { parseColorTable } from "../asset/formats/tables";
import { PaletteAtlas, SPRITE_PALETTE_ROWS } from "./atlas";
import { SpriteAtlas, type SpriteSheet, type SpriteSheetFrame } from "./sprite-atlas";
import { packEpf, packMpf, type CreatureSheet } from "./sprite-sheets";
import { createTexture } from "./textures";
import { SpriteTextures } from "./palette-material";

export const PLAYER_PALETTE_CHARS = ["b", "c", "e", "f", "h", "l", "m", "u", "w"] as const;

export const PlayerSlot = {
    Accessory1Bg: "Accessory1Bg",
    Accessory1Fg: "Accessory1Fg",
    Accessory2Bg: "Accessory2Bg",
    Accessory2Fg: "Accessory2Fg",
    Accessory3Bg: "Accessory3Bg",
    Accessory3Fg: "Accessory3Fg",
    HelmetExtra: "HelmetExtra",
    HelmetBg: "HelmetBg",
    HelmetFg: "HelmetFg",
    Boots: "Boots",
    BodyShape: "BodyShape",
    Body: "Body",
    Pants: "Pants",
    Face: "Face",
    Shield: "Shield",
    Armor: "Armor",
    Arms: "Arms",
    Weapon: "Weapon",
    Emote: "Emote",
} as const;
export type PlayerSlot = (typeof PlayerSlot)[keyof typeof PlayerSlot];

export interface PlayerPaletteStack {
    readonly baseRow: number;
    readonly count: number;
    readonly table: PaletteTable;
    readonly male?: PaletteTable;
    readonly female?: PaletteTable;
}

export interface PlayerPart {
    readonly entry: string;
    readonly sheet: SpriteSheet;
}

export interface CreatureAsset {
    readonly id: number;
    readonly sheet: CreatureSheet;
    readonly paletteRow: number;
}

export interface ItemAsset {
    readonly spriteId: number;
    readonly sheet: SpriteSheet;
    readonly frame: SpriteSheetFrame;
    readonly paletteRow: number;
    readonly sheetWidth: number;
    readonly sheetHeight: number;
}

export interface SpriteAssetsState {
    readonly atlas: SpriteAtlas;
    readonly palettes: PaletteAtlas;
    readonly playerPalettes: Map<string, PlayerPaletteStack>;
    readonly playerParts: Map<string, Promise<PlayerPart>>;
    readonly creatures: Map<number, Promise<CreatureAsset>>;
    readonly items: Map<number, Promise<ItemAsset>>;
    paletteTexture: GPUTexture | null;
    dyeTexture: GPUTexture | null;
    uploadedPaletteRows: number;
}

export const SpriteAssets: Resource<SpriteAssetsState> = {
    create: (world) => ({
        atlas: new SpriteAtlas(world),
        palettes: new PaletteAtlas(SPRITE_PALETTE_ROWS),
        playerPalettes: new Map(),
        playerParts: new Map(),
        creatures: new Map(),
        items: new Map(),
        paletteTexture: null,
        dyeTexture: null,
        uploadedPaletteRows: 0,
    }),
};

function pad3(value: number): string {
    return String(value).padStart(3, "0");
}

function slotPrefix(slot: PlayerSlot, id: number): string {
    switch (slot) {
        case PlayerSlot.HelmetExtra:
            return "f";
        case PlayerSlot.HelmetBg:
            return "h";
        case PlayerSlot.HelmetFg:
            return "e";
        case PlayerSlot.Body:
            return "m";
        case PlayerSlot.BodyShape:
            return "b";
        case PlayerSlot.Arms:
            return id > 999 ? "j" : "a";
        case PlayerSlot.Shield:
            return "s";
        case PlayerSlot.Pants:
            return "n";
        case PlayerSlot.Armor:
            return id > 999 ? "i" : "u";
        case PlayerSlot.Boots:
            return "l";
        case PlayerSlot.Weapon:
            return "w";
        case PlayerSlot.Accessory1Bg:
        case PlayerSlot.Accessory2Bg:
        case PlayerSlot.Accessory3Bg:
            return "g";
        case PlayerSlot.Accessory1Fg:
        case PlayerSlot.Accessory2Fg:
        case PlayerSlot.Accessory3Fg:
            return "c";
        case PlayerSlot.Face:
            return "o";
        case PlayerSlot.Emote:
            return " ";
    }
}

export function slotPaletteLetter(slot: PlayerSlot, id: number): string {
    switch (slot) {
        case PlayerSlot.Shield:
            return "w";
        case PlayerSlot.Pants:
            return "b";
        case PlayerSlot.Accessory1Bg:
        case PlayerSlot.Accessory2Bg:
        case PlayerSlot.Accessory3Bg:
            return "c";
        case PlayerSlot.Face:
        case PlayerSlot.Emote:
            return "m";
        case PlayerSlot.Arms:
        case PlayerSlot.Armor:
            return "u";
        default:
            return slotPrefix(slot, id);
    }
}

export function slotZPriority(slot: PlayerSlot, towards: boolean): number {
    if (towards) {
        switch (slot) {
            case PlayerSlot.Accessory1Fg: return 0.93;
            case PlayerSlot.Accessory2Fg: return 0.92;
            case PlayerSlot.Accessory3Fg: return 0.91;
            case PlayerSlot.Shield: return 0.7;
            case PlayerSlot.Arms: return 0.6;
            case PlayerSlot.Weapon: return 0.5;
            case PlayerSlot.HelmetFg: return 0.42;
            case PlayerSlot.Armor: return 0.38;
            case PlayerSlot.HelmetBg: return 0.3;
            case PlayerSlot.Boots: return 0.26;
            case PlayerSlot.Emote: return 0.23;
            case PlayerSlot.Face: return 0.22;
            case PlayerSlot.Pants: return 0.18;
            case PlayerSlot.Body:
            case PlayerSlot.BodyShape: return 0.12;
            case PlayerSlot.Accessory1Bg: return 0.09;
            case PlayerSlot.Accessory2Bg: return 0.08;
            case PlayerSlot.Accessory3Bg: return 0.07;
            case PlayerSlot.HelmetExtra: return 0.06;
        }
    }
    switch (slot) {
        case PlayerSlot.Accessory1Fg: return 0.93;
        case PlayerSlot.Accessory2Fg: return 0.92;
        case PlayerSlot.Accessory3Fg: return 0.91;
        case PlayerSlot.Arms: return 0.7;
        case PlayerSlot.Weapon: return 0.6;
        case PlayerSlot.HelmetExtra: return 0.55;
        case PlayerSlot.HelmetBg: return 0.5;
        case PlayerSlot.HelmetFg: return 0.45;
        case PlayerSlot.Armor: return 0.4;
        case PlayerSlot.Boots: return 0.325;
        case PlayerSlot.Pants: return 0.28;
        case PlayerSlot.Emote: return 0.245;
        case PlayerSlot.Face: return 0.24;
        case PlayerSlot.Body:
        case PlayerSlot.BodyShape: return 0.2;
        case PlayerSlot.Shield: return 0.15;
        case PlayerSlot.Accessory1Bg: return 0.09;
        case PlayerSlot.Accessory2Bg: return 0.08;
        case PlayerSlot.Accessory3Bg: return 0.07;
    }
}

export function slotOffsetX(slot: PlayerSlot): number {
    switch (slot) {
        case PlayerSlot.Weapon:
        case PlayerSlot.Accessory1Fg:
        case PlayerSlot.Accessory2Fg:
        case PlayerSlot.Accessory3Fg:
        case PlayerSlot.Accessory1Bg:
        case PlayerSlot.Accessory2Bg:
        case PlayerSlot.Accessory3Bg:
            return -27;
        default:
            return 0;
    }
}

async function loadPlayerPalettes(cache: AssetCache, assets: SpriteAssetsState): Promise<void> {
    const entries = await cache.list("khanpal");
    const available = new Set(entries.map((name) => name.toLowerCase()));
    const plans: { letter: string; files: { name: string; number: number }[] }[] = [];

    for (const letter of PLAYER_PALETTE_CHARS) {
        const expression = new RegExp(`^pal${letter}(\\d{3})\\.pal$`, "i");
        const files = entries
            .map((name) => ({ name, number: Number(expression.exec(name)?.[1]) }))
            .filter((entry) => Number.isFinite(entry.number))
            .sort((a, b) => a.number - b.number);
        if (files.length > 0) plans.push({ letter, files });
    }

    const data = await cache.readMany(
        "khanpal",
        plans.flatMap((plan) => plan.files.map((file) => file.name)),
    );

    for (const plan of plans) {
        const baseRow = assets.palettes.rowCount;
        for (const file of plan.files) {
            const bytes = data.get(file.name.toLowerCase());
            if (bytes?.length)
                assets.palettes.add(
                    `player:${plan.letter}:${file.number}`,
                    parsePalette(bytes),
                );
        }
        const table = await cache
            .paletteTable("khanpal", `pal${plan.letter}.tbl`)
            .catch(() => new PaletteTable());
        const male = available.has(`pal${plan.letter}_m.tbl`)
            ? await cache.paletteTable("khanpal", `pal${plan.letter}_m.tbl`).catch(() => undefined)
            : undefined;
        const female = available.has(`pal${plan.letter}_f.tbl`)
            ? await cache.paletteTable("khanpal", `pal${plan.letter}_f.tbl`).catch(() => undefined)
            : undefined;
        assets.playerPalettes.set(plan.letter, {
            baseRow,
            count: plan.files.length,
            table,
            male,
            female,
        });
    }
}

export async function initSpriteAssets(world: World, cache: AssetCache): Promise<SpriteAssetsState> {
    const assets = world.resource(SpriteAssets);
    world.resource(SpriteTextures).atlas = assets.atlas.texture;
    if (assets.playerPalettes.size === 0) await loadPlayerPalettes(cache, assets);
    return assets;
}

export function playerPartPalette(
    assets: SpriteAssetsState,
    gender: "m" | "w",
    slot: PlayerSlot,
    id: number,
    dyeColor: number,
): { paletteRow: number; dyeRow: number } {
    const letter = slotPaletteLetter(slot, id);
    const stack = assets.playerPalettes.get(letter);
    if (!stack || stack.count === 0) return { paletteRow: 0, dyeRow: -1 };
    if (slot === PlayerSlot.Body || slot === PlayerSlot.Face || slot === PlayerSlot.Emote)
        return {
            paletteRow: stack.baseRow + Math.min(dyeColor, stack.count - 1),
            dyeRow: -1,
        };
    const table = gender === "w" ? (stack.female ?? stack.table) : (stack.male ?? stack.table);
    const palette = Math.min(table.get(id), stack.count - 1);
    return { paletteRow: stack.baseRow + palette, dyeRow: dyeColor };
}

export async function loadPlayerPart(
    cache: AssetCache,
    assets: SpriteAssetsState,
    gender: "m" | "w",
    slot: PlayerSlot,
    id: number,
): Promise<PlayerPart> {
    const base = `${gender}${slotPrefix(slot, id)}${pad3(id % 1000)}`;
    const key = `${gender}/${base}`;
    let promise = assets.playerParts.get(key);
    if (!promise) {
        promise = (async () => {
            const available = new Set((await cache.list("khan")).map((name) => name.toLowerCase()));
            const entry = [`${base}01.epf`, `${base}a.epf`, `${base}1.epf`].find((name) =>
                available.has(name.toLowerCase()),
            );
            if (!entry) throw new Error(`missing player part ${base}`);
            const sheet = packEpf(assets.atlas, parseEpf(await cache.read("khan", entry)));
            return { entry, sheet };
        })();
        assets.playerParts.set(key, promise);
    }
    return promise;
}

export async function loadCreature(
    cache: AssetCache,
    assets: SpriteAssetsState,
    id: number,
): Promise<CreatureAsset> {
    let promise = assets.creatures.get(id);
    if (!promise) {
        promise = (async () => {
            const available = new Set((await cache.list("hades")).map((name) => name.toLowerCase()));
            const sheetName = `mns${pad3(id)}.mpf`;
            if (!available.has(sheetName)) throw new Error(`missing creature ${id}`);
            const sheet = packMpf(assets.atlas, parseMpf(await cache.read("hades", sheetName)));
            const paletteName = `mns${pad3(id)}.pal`;
            let palette: Uint8Array = new Uint8Array(256 * 4).fill(255);
            if (available.has(paletteName))
                palette = parsePalette(await cache.read("hades", paletteName));
            return { id, sheet, paletteRow: assets.palettes.add(`creature:${id}`, palette) };
        })();
        assets.creatures.set(id, promise);
    }
    return promise;
}

export async function loadItem(
    cache: AssetCache,
    assets: SpriteAssetsState,
    spriteId: number,
): Promise<ItemAsset> {
    let promise = assets.items.get(spriteId);
    if (!promise) {
        promise = (async () => {
            const sheetIndex = Math.floor((spriteId - 1) / 266) + 1;
            const frameIndex = (spriteId - 1) % 266;
            const available = new Set((await cache.list("Legend")).map((name) => name.toLowerCase()));
            const sheetName = `item${pad3(sheetIndex)}.epf`;
            if (!available.has(sheetName)) throw new Error(`missing item sheet ${sheetIndex}`);
            const epf = parseEpf(await cache.read("Legend", sheetName));
            const sheet = packEpf(assets.atlas, epf);
            const frame = sheet.frames[frameIndex];
            if (!frame) throw new Error(`item ${spriteId} has no frame ${frameIndex}`);
            const paletteName = `item${pad3(sheetIndex)}.pal`;
            let palette: Uint8Array = new Uint8Array(256 * 4).fill(255);
            if (available.has(paletteName))
                palette = parsePalette(await cache.read("Legend", paletteName));
            return {
                spriteId,
                sheet,
                frame,
                paletteRow: assets.palettes.add(`item:${sheetIndex}`, palette),
                sheetWidth: epf.pixelWidth,
                sheetHeight: epf.pixelHeight,
            };
        })();
        assets.items.set(spriteId, promise);
    }
    return promise;
}

export async function flushSpriteTextures(
    world: World,
    cache: AssetCache,
    assets: SpriteAssetsState,
): Promise<void> {
    if (!assets.paletteTexture) {
        const image = assets.palettes.image();
        assets.paletteTexture = createTexture(
            world,
            image,
            "rgba8unorm-srgb",
            "talgonite-sprite-palette",
        );
        assets.uploadedPaletteRows = assets.palettes.rowCount;
    } else if (assets.palettes.rowCount > assets.uploadedPaletteRows) {
        const start = assets.uploadedPaletteRows;
        const end = assets.palettes.rowCount;
        const rows = assets.palettes.sliceRows(start, end);
        world.gpu.device.queue.writeTexture(
            { texture: assets.paletteTexture, origin: { x: 0, y: start } },
            rows,
            { bytesPerRow: 256 * 4, rowsPerImage: end - start },
            { width: 256, height: end - start },
        );
        assets.uploadedPaletteRows = end;
    }
    const texture = assets.paletteTexture;

    if (!assets.dyeTexture) {
        const dyeData = new Uint8Array(256 * 256 * 4);
        try {
            const table = parseColorTable(await cache.read("Legend", "color0.tbl"));
            for (const entry of table.values()) {
                for (let i = 0; i < entry.colors.length; i++) {
                    const color = entry.colors[i]!;
                    const at = (entry.index * 256 + 98 + i) * 4;
                    dyeData[at] = color[0];
                    dyeData[at + 1] = color[1];
                    dyeData[at + 2] = color[2];
                    dyeData[at + 3] = 255;
                }
            }
        } catch {
            // A missing dye table leaves every dye texel transparent.
        }
        assets.dyeTexture = createTexture(
            world,
            { width: 256, height: 256, data: dyeData },
            "rgba8unorm-srgb",
            "talgonite-sprite-dye",
        );
    }
    const dye = assets.dyeTexture;

    const textures = world.resource(SpriteTextures);
    textures.palette = texture;
    textures.dye = dye;
}
