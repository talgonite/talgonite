import * as d from "typegpu/data";
import type { Resource, System, World } from "@dylanebert/shallot";
import {
    AlphaMode,
    type MeshHandle,
    MeshInstance,
    MeshMaterial,
    Meshes,
    Transform,
} from "@dylanebert/shallot";
import type { MaterialHandle } from "@dylanebert/shallot/standard/rendering";
import type { AssetCache } from "../asset/cache";
import { depth, iso, MapLayer } from "./geometry";
import { EffectMaterial } from "./palette-material";
import { initEffectAssets, loadEffect, type EffectAsset, type EffectFrame } from "./effect-assets";

const QUAD_VERTICES = new Float32Array([
    0, 0, 0, 0, 0, 0, 1, 0,
    1, 0, 0, 1, 0, 0, 1, 0,
    1, 1, 0, 1, 0, 0, 1, 1,
    0, 1, 0, 0, 0, 0, 1, 1,
]);
const QUAD_INDICES = new Uint32Array([0, 1, 2, 0, 2, 3]);

const EffectQuad = {
    create: () => ({ mesh: 0 as unknown as MeshHandle }),
};

function effectMesh(world: World): MeshHandle {
    const state = world.resource(EffectQuad);
    if (!state.mesh) {
        state.mesh = world.resource(Meshes).add({
            name: "talgonite-effect-quad",
            vertices: QUAD_VERTICES,
            indices: QUAD_INDICES,
        });
    }
    return state.mesh;
}

export interface AnimatedEffect {
    readonly eid: number;
    readonly material: MaterialHandle;
    readonly asset: EffectAsset;
    readonly tileX: number;
    readonly tileY: number;
    readonly zOffset: number;
    readonly intervalMs: number;
    elapsed: number;
    cursor: number;
}

export interface EffectAnimationState {
    readonly effects: AnimatedEffect[];
}

export const EffectAnimations: Resource<EffectAnimationState> = {
    create: () => ({ effects: [] }),
};

function framePosition(
    frame: EffectFrame,
    tileX: number,
    tileY: number,
): { left: number; top: number; z: number } {
    const [x, y] = iso(tileX, tileY);
    const left = frame.efa
        ? x + frame.left - frame.centerX
        : x - Math.floor(frame.sheetWidth / 2) + frame.left;
    const top = frame.efa
        ? y + frame.top - frame.centerY
        : y - Math.floor(frame.sheetHeight / 2) + frame.top - 27;
    return { left, top, z: depth(tileX, tileY, MapLayer.Effects) };
}

function spawnEffect(
    world: World,
    mesh: MeshHandle,
    asset: EffectAsset,
    tileX: number,
    tileY: number,
    zOffset = 0,
): number | null {
    const sequence = asset.sequence.length > 0 ? asset.sequence : asset.frames.map((_, i) => i);
    const first = sequence.find((index) => asset.frames[index]);
    if (first === undefined) return null;
    const frame = asset.frames[first]!;
    const position = framePosition(frame, tileX, tileY);
    const material = world.resource(EffectMaterial).add(
        {
            size: d.vec2f(frame.rect.width, frame.rect.height),
            uvOrigin: d.vec2u(frame.rect.x, frame.rect.y),
            uvSize: d.vec2u(frame.rect.width, frame.rect.height),
            tint: d.vec3f(0),
            opacity: 1,
        },
        { alphaMode: AlphaMode.Blend, cullMode: "none" },
    );
    const eid = world.create();
    world.add(eid, Transform, {
        translation: [position.left, -position.top, position.z + zOffset],
    });
    world.add(eid, MeshInstance, {
        mesh,
        cullBounds: [
            frame.rect.width / 2,
            -frame.rect.height / 2,
            0,
            Math.hypot(frame.rect.width, frame.rect.height) / 2,
        ],
    });
    world.add(eid, MeshMaterial, material);
    if (sequence.length > 1)
        world.resource(EffectAnimations).effects.push({
            eid,
            material,
            asset,
            tileX,
            tileY,
            zOffset,
            intervalMs: asset.intervalMs,
            elapsed: 0,
            cursor: sequence.indexOf(first),
        });
    return eid;
}

export async function spawnDemoEffects(world: World, cache: AssetCache): Promise<number> {
    const assets = await initEffectAssets(world, cache);
    const mesh = effectMesh(world);
    const [spark, spell] = await Promise.all([
        loadEffect(cache, assets, 1).catch(() => null),
        loadEffect(cache, assets, 231).catch(() => null),
    ]);
    let entities = 0;
    if (spark && spawnEffect(world, mesh, spark, 24, 24) !== null) entities++;
    if (spell && spawnEffect(world, mesh, spell, 27, 24) !== null) entities++;
    return entities;
}

export const EffectAnimationSystem: System = {
    name: "talgonite-effect-animation",
    group: "simulation",
    update(world) {
        const state = world.resource(EffectAnimations);
        if (state.effects.length === 0) return;
        const delta = world.time.deltaTime * 1000;
        const transforms = world.storage(Transform);
        const instances = world.storage(MeshInstance);
        const material = world.resource(EffectMaterial);

        for (const effect of state.effects) {
            effect.elapsed += delta;
            if (effect.elapsed < effect.intervalMs) continue;
            effect.elapsed %= effect.intervalMs;
            const sequence = effect.asset.sequence;
            for (let attempt = 0; attempt < sequence.length; attempt++) {
                effect.cursor = (effect.cursor + 1) % sequence.length;
                const frame = effect.asset.frames[sequence[effect.cursor]!];
                if (!frame) continue;
                const position = framePosition(frame, effect.tileX, effect.tileY);
                transforms.translation.x.set(effect.eid, position.left);
                transforms.translation.y.set(effect.eid, -position.top);
                transforms.translation.z.set(effect.eid, position.z + effect.zOffset);
                material.update(effect.material, {
                    size: d.vec2f(frame.rect.width, frame.rect.height),
                    uvOrigin: d.vec2u(frame.rect.x, frame.rect.y),
                    uvSize: d.vec2u(frame.rect.width, frame.rect.height),
                });
                instances.cullBounds.set(
                    effect.eid,
                    frame.rect.width / 2,
                    -frame.rect.height / 2,
                    0,
                    Math.hypot(frame.rect.width, frame.rect.height) / 2,
                );
                break;
            }
        }
    },
};
