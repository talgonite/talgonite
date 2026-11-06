import type { World } from "@dylanebert/shallot";
import type { MeshHandle } from "@dylanebert/shallot";
import type { AssetCache } from "../asset/cache";
import { depth, iso, MapLayer } from "./geometry";
import { firstFrame, addSpriteAnimation, spawnSprite, spriteMesh } from "./sprites";
import {
    flushSpriteTextures,
    initSpriteAssets,
    loadCreature,
    loadItem,
    loadPlayerPart,
    playerPartPalette,
    PlayerSlot,
    slotOffsetX,
    slotZPriority,
    type SpriteAssetsState,
} from "./sprite-assets";

export interface DemoActorSummary {
    entities: number;
}

export async function spawnDemoActors(
    world: World,
    cache: AssetCache,
): Promise<DemoActorSummary> {
    const assets = await initSpriteAssets(world, cache);
    const mesh = spriteMesh(world);
    const [creature, creature2, item] = await Promise.all([
        loadCreature(cache, assets, 10),
        loadCreature(cache, assets, 14),
        loadItem(cache, assets, 1),
    ]);
    const parts = await Promise.all(
        playerLoadout().map(async (part) => ({
            ...part,
            asset: await loadPlayerPart(cache, assets, "m", part.slot, part.id).catch(() => null),
        })),
    );
    await flushSpriteTextures(world, cache, assets);

    let entities = 0;

    const spawnCreature = (asset: typeof creature, tileX: number, tileY: number) => {
        const standing =
            asset.sheet.animations.find((animation) => animation.type === 1) ??
            asset.sheet.animations[0];
        const start = standing?.frameIndexAway ?? 0;
        const count = Math.max(1, standing?.frameCount ?? 1);
        const frames = [];
        for (let i = 0; i < count; i++) {
            const frame = asset.sheet.frames[start + i];
            if (frame) frames.push(frame);
        }
        if (frames.length === 0) return;
        const frame = frames[0]!;
        const [x, y] = iso(tileX, tileY);
        const z = depth(tileX, tileY, MapLayer.Creatures);
        const spawned = spawnSprite(
            world,
            mesh,
            frame,
            x - (frame.centerX - frame.left),
            y - (frame.centerY - frame.top),
            z,
            asset.paletteRow,
            -1,
            0,
        );
        if (frames.length > 1)
            addSpriteAnimation(world, {
                eid: spawned.eid,
                material: spawned.material,
                frames,
                ix: x,
                iy: y,
                z,
                intervalMs: 300,
                elapsed: 0,
                frame: 0,
            });
        entities++;
    };
    spawnCreature(creature, 25, 22);
    spawnCreature(creature2, 22, 26);

    const itemFrame = item.frame;
    const [itemX, itemY] = iso(25, 26);
    spawnSprite(
        world,
        mesh,
        itemFrame,
        itemX - Math.floor(item.sheetWidth / 2) + itemFrame.left,
        itemY - Math.floor(item.sheetHeight / 2) + itemFrame.top - 2,
        depth(25, 26, MapLayer.Items),
        item.paletteRow,
        -1,
        0,
    );
    entities++;

    entities += spawnPlayer(world, mesh, assets, 24, 24, 0, parts);
    entities += spawnPlayer(world, mesh, assets, 27, 24, 2, parts);

    return { entities };
}

interface LoadoutPart {
    readonly slot: PlayerSlot;
    readonly id: number;
    readonly color: number;
}

function playerLoadout(): LoadoutPart[] {
    return [
        { slot: PlayerSlot.Body, id: 1, color: 0 },
        { slot: PlayerSlot.Face, id: 1, color: 0 },
        { slot: PlayerSlot.Pants, id: 1, color: 0 },
        { slot: PlayerSlot.Boots, id: 1, color: 0 },
        { slot: PlayerSlot.Armor, id: 1, color: 0 },
        { slot: PlayerSlot.Arms, id: 8, color: 0 },
        { slot: PlayerSlot.Weapon, id: 1, color: 0 },
        { slot: PlayerSlot.HelmetFg, id: 26, color: 0 },
    ];
}

function spawnPlayer(
    world: World,
    mesh: MeshHandle,
    assets: SpriteAssetsState,
    tileX: number,
    tileY: number,
    direction: number,
    parts: readonly { slot: PlayerSlot; id: number; color: number; asset: { sheet: import("./sprite-atlas").SpriteSheet } | null }[],
): number {
    const towards = direction === 1 || direction === 2;
    const flip = direction === 2 || direction === 3;
    const [ix, iy] = iso(tileX + (flip ? 1 : 0), tileY + (flip ? -1 : 0));
    let entities = 0;

    for (const part of parts) {
        if (!part.asset) continue;
        const frame = firstFrame(part.asset.sheet, towards ? 5 : 0);
        if (!frame) continue;
        const palette = playerPartPalette(assets, "m", part.slot, part.id, part.color);
        const frameX = flip ? -(frame.left + frame.rect.width) : frame.left;
        const pieceX = flip ? -slotOffsetX(part.slot) : slotOffsetX(part.slot);
        const left = ix + frameX + pieceX - 28;
        const top = iy + frame.top - 70;
        const z = depth(
            tileX,
            tileY,
            MapLayer.Players + slotZPriority(part.slot, towards) * 0.1,
        );
        spawnSprite(
            world,
            mesh,
            frame,
            left,
            top,
            z,
            palette.paletteRow,
            palette.dyeRow,
            flip ? 2 : 0,
        );
        entities++;
    }
    return entities;
}
