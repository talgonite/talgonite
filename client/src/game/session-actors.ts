import type { Resource, World } from "@dylanebert/shallot";
import type { MeshHandle } from "@dylanebert/shallot";
import type { AssetCache } from "../asset/cache";
import { depth, iso, MapLayer } from "../render/geometry";
import { loadCreature, loadItem, loadPlayerPart, PlayerSlot, flushSpriteTextures, type SpriteAssetsState } from "../render/sprite-assets";
import type { CreatureSheet } from "../render/sprite-sheets";
import { spawnPlayerModel, type PlayerPartSpec } from "../render/player-model";
import {
    addSpriteAnimation,
    firstFrame,
    removeSpriteAnimations,
    spawnSprite,
    spriteMesh,
} from "../render/sprites";
import type { DisplayPlayer, VisibleEntity } from "../network/protocol";

export interface SessionActor {
    readonly id: number;
    readonly kind: "player" | "creature" | "item";
    name: string;
    tileX: number;
    tileY: number;
    direction: number;
    eids: number[];
    animationEids: number[];
    pending: boolean;
    player?: DisplayPlayer;
    entity?: VisibleEntity;
}

export interface SessionActorsState {
    mesh: MeshHandle;
    actors: Map<number, SessionActor>;
    localPlayerId: number;
    stackCounts: Map<string, number>;
}

export const SessionActors: Resource<SessionActorsState> = {
    create: () => ({
        mesh: 0 as unknown as MeshHandle,
        actors: new Map(),
        localPlayerId: 0,
        stackCounts: new Map(),
    }),
};

export function actorMesh(world: World): MeshHandle {
    const state = world.resource(SessionActors);
    if (!state.mesh) state.mesh = spriteMesh(world);
    return state.mesh;
}

export function clearActors(world: World): void {
    const state = world.resource(SessionActors);
    for (const actor of state.actors.values()) {
        for (const eid of actor.eids) world.destroy(eid);
    }
    removeSpriteAnimations(
        world,
        [...state.actors.values()].flatMap((actor) => actor.animationEids),
    );
    state.actors.clear();
    state.stackCounts.clear();
}

export function despawnActor(world: World, id: number): void {
    const state = world.resource(SessionActors);
    const actor = state.actors.get(id);
    if (!actor) return;
    for (const eid of actor.eids) world.destroy(eid);
    removeSpriteAnimations(world, actor.animationEids);
    state.actors.delete(id);
}

function nextStackOrder(world: World, tileX: number, tileY: number): number {
    const state = world.resource(SessionActors);
    const key = `${tileX},${tileY}`;
    const order = state.stackCounts.get(key) ?? 0;
    state.stackCounts.set(key, order + 1);
    return order;
}

function isCurrent(world: World, id: number, actor: SessionActor): boolean {
    return world.resource(SessionActors).actors.get(id) === actor;
}

function playerPartSpecs(player: DisplayPlayer): PlayerPartSpec[] {
    if (player.hidden) return [];
    if (player.isDead)
        return [
            { slot: PlayerSlot.BodyShape, id: 2, color: 0 },
            { slot: PlayerSlot.HelmetFg, id: player.headSprite, color: 0 },
        ];

    const parts: PlayerPartSpec[] = [];
    if (player.bodySprite < 0xa0) {
        const id = player.bodySprite >= 0x50 ? 5 : 1;
        parts.push({ slot: PlayerSlot.Body, id, color: player.bodyColor });
    }
    if (player.faceSprite > 0)
        parts.push({ slot: PlayerSlot.Face, id: player.faceSprite, color: player.bodyColor });
    parts.push({ slot: PlayerSlot.Emote, id: 1, color: player.bodyColor });
    if (player.pantsColor > 0)
        parts.push({ slot: PlayerSlot.Pants, id: 1, color: player.pantsColor });
    parts.push(
        { slot: PlayerSlot.HelmetBg, id: player.headSprite, color: player.headColor },
        { slot: PlayerSlot.HelmetExtra, id: player.headSprite, color: player.headColor },
        { slot: PlayerSlot.HelmetFg, id: player.headSprite, color: player.headColor },
    );
    if (player.weaponSprite > 0)
        parts.push({ slot: PlayerSlot.Weapon, id: player.weaponSprite, color: 0 });
    if (player.shieldSprite > 0 && player.shieldSprite !== 255)
        parts.push({ slot: PlayerSlot.Shield, id: player.shieldSprite, color: 0 });
    if (player.overcoatSprite > 0)
        parts.push({ slot: PlayerSlot.Armor, id: player.overcoatSprite, color: player.overcoatColor });
    else
        parts.push(
            { slot: PlayerSlot.Arms, id: player.armorSprite1, color: 0 },
            { slot: PlayerSlot.Armor, id: player.armorSprite2, color: 0 },
        );
    if (player.bootsSprite > 0)
        parts.push({ slot: PlayerSlot.Boots, id: player.bootsSprite, color: player.bootsColor });

    const accessories: [number, number][] = [
        [player.accessorySprite1, player.accessoryColor1],
        [player.accessorySprite2, player.accessoryColor2],
        [player.accessorySprite3, player.accessoryColor3],
    ];
    const accessorySlots = [
        [PlayerSlot.Accessory1Bg, PlayerSlot.Accessory1Fg],
        [PlayerSlot.Accessory2Bg, PlayerSlot.Accessory2Fg],
        [PlayerSlot.Accessory3Bg, PlayerSlot.Accessory3Fg],
    ];
    for (let i = 0; i < 3; i++) {
        const [sprite, color] = accessories[i]!;
        if (sprite <= 0) continue;
        const [bg, fg] = accessorySlots[i]!;
        parts.push({ slot: bg, id: sprite, color }, { slot: fg, id: sprite, color });
    }
    return parts;
}

export function showPlayer(
    world: World,
    cache: AssetCache,
    assets: SpriteAssetsState,
    player: DisplayPlayer,
): void {
    despawnActor(world, player.id);
    if (player.hidden) return;
    const state = world.resource(SessionActors);
    const actor: SessionActor = {
        id: player.id,
        kind: "player",
        name: player.name,
        tileX: player.x,
        tileY: player.y,
        direction: player.direction,
        eids: [],
        animationEids: [],
        pending: true,
        player,
    };
    state.actors.set(player.id, actor);
    const mesh = actorMesh(world);
    const gender = player.isMale ? "m" : "w";

    void (async () => {
        try {
            if (player.overrideSprite !== null) {
                const creature = await loadCreature(cache, assets, player.overrideSprite);
                if (!isCurrent(world, player.id, actor)) return;
                await flushSpriteTextures(world, cache, assets);
                await spawnCreatureFrames(
                    world,
                    mesh,
                    actor,
                    creature.sheet,
                    creature.paletteRow,
                    player.x,
                    player.y,
                    player.direction,
                );
                return;
            }

            const specs = playerPartSpecs(player);
            const loaded = await Promise.all(
                specs.map(async (spec) => ({
                    ...spec,
                    sheet: await loadPlayerPart(cache, assets, gender, spec.slot, spec.id)
                        .then((part) => part.sheet)
                        .catch(() => null),
                })),
            );
            if (!isCurrent(world, player.id, actor)) return;
            await flushSpriteTextures(world, cache, assets);
            const spawned = spawnPlayerModel(
                world,
                mesh,
                assets,
                gender,
                player.x,
                player.y,
                player.direction,
                loaded,
                nextStackOrder(world, player.x, player.y),
            );
            actor.eids.push(...spawned.eids);
        } finally {
            actor.pending = false;
        }
    })();
}

async function spawnCreatureFrames(
    world: World,
    mesh: MeshHandle,
    actor: SessionActor,
    sheet: CreatureSheet,
    paletteRow: number,
    tileX: number,
    tileY: number,
    direction: number,
): Promise<void> {
    const standing =
        sheet.animations.find((animation) => animation.type === 1) ?? sheet.animations[0];
    const towards = direction === 1 || direction === 2;
    const flip = direction === 2 || direction === 3;
    const start =
        (towards ? standing?.frameIndexTowards : standing?.frameIndexAway) ?? 0;
    const count = Math.max(1, standing?.frameCount ?? 1);
    const frames = [];
    for (let i = 0; i < count; i++) {
        const frame = sheet.frames[start + i];
        if (frame) frames.push(frame);
    }
    if (frames.length === 0) return;
    const [x, y] = iso(tileX, tileY);
    const frame = frames[0]!;
    const offsetX = flip ? frame.right - frame.centerX : frame.centerX - frame.left;
    const z = depth(tileX, tileY, MapLayer.Creatures);
    const spawned = spawnSprite(
        world,
        mesh,
        frame,
        x - offsetX,
        y - (frame.centerY - frame.top),
        z,
        paletteRow,
        -1,
        flip ? 2 : 0,
    );
    actor.eids.push(spawned.eid);
    if (frames.length > 1) {
        actor.animationEids.push(spawned.eid);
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
    }
}

export function showVisibleEntity(
    world: World,
    cache: AssetCache,
    assets: SpriteAssetsState,
    entity: VisibleEntity,
): void {
    despawnActor(world, entity.id);
    const state = world.resource(SessionActors);
    const actor: SessionActor = {
        id: entity.id,
        kind: entity.kind,
        name: entity.name ?? "",
        tileX: entity.x,
        tileY: entity.y,
        direction: entity.direction,
        eids: [],
        animationEids: [],
        pending: true,
        entity,
    };
    state.actors.set(entity.id, actor);
    const mesh = actorMesh(world);

    void (async () => {
        try {
            if (entity.kind === "creature") {
                const creature = await loadCreature(cache, assets, entity.sprite);
                if (!isCurrent(world, entity.id, actor)) return;
                await flushSpriteTextures(world, cache, assets);
                await spawnCreatureFrames(
                    world,
                    mesh,
                    actor,
                    creature.sheet,
                    creature.paletteRow,
                    entity.x,
                    entity.y,
                    entity.direction,
                );
            } else {
                const item = await loadItem(cache, assets, entity.sprite);
                if (!isCurrent(world, entity.id, actor)) return;
                await flushSpriteTextures(world, cache, assets);
                const [x, y] = iso(entity.x, entity.y);
                const spawned = spawnSprite(
                    world,
                    mesh,
                    item.frame,
                    x - Math.floor(item.sheetWidth / 2) + item.frame.left,
                    y - Math.floor(item.sheetHeight / 2) + item.frame.top - 2,
                    depth(entity.x, entity.y, MapLayer.Items),
                    item.paletteRow,
                    entity.color || -1,
                    0,
                );
                actor.eids.push(spawned.eid);
            }
        } finally {
            actor.pending = false;
        }
    })();
}

export function actorCount(world: World): number {
    return world.resource(SessionActors).actors.size;
}
