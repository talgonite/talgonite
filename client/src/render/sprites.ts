import * as d from "typegpu/data";
import type { Resource, System, World } from "@dylanebert/shallot";
import type { MaterialHandle } from "@dylanebert/shallot/standard/rendering";
import {
    AlphaMode,
    type MeshHandle,
    MeshInstance,
    MeshMaterial,
    Meshes,
    Transform,
} from "@dylanebert/shallot";
import { SpriteMaterial } from "./palette-material";
import type { SpriteSheet, SpriteSheetFrame } from "./sprite-atlas";

const QUAD_VERTICES = new Float32Array([
    0, 0, 0, 0, 0, 0, 1, 0,
    1, 0, 0, 1, 0, 0, 1, 0,
    1, 1, 0, 1, 0, 0, 1, 1,
    0, 1, 0, 0, 0, 0, 1, 1,
]);
const QUAD_INDICES = new Uint32Array([0, 1, 2, 0, 2, 3]);

const SpriteQuad = {
    create: () => ({ mesh: 0 as unknown as MeshHandle }),
};

export function spriteMesh(world: World): MeshHandle {
    const state = world.resource(SpriteQuad);
    if (!state.mesh) {
        state.mesh = world.resource(Meshes).add({
            name: "talgonite-sprite-quad",
            vertices: QUAD_VERTICES,
            indices: QUAD_INDICES,
        });
    }
    return state.mesh;
}

export function firstFrame(sheet: SpriteSheet, preferred: number): SpriteSheetFrame | null {
    const frame = sheet.frames[preferred];
    if (frame) return frame;
    for (const candidate of sheet.frames) if (candidate) return candidate;
    return null;
}

export interface SpriteEntity {
    readonly eid: number;
    readonly material: MaterialHandle;
}

export function spawnSprite(
    world: World,
    mesh: MeshHandle,
    frame: SpriteSheetFrame,
    left: number,
    top: number,
    z: number,
    paletteRow: number,
    dyeRow: number,
    flags: number,
): SpriteEntity {
    const material = world.resource(SpriteMaterial).add(
        {
            size: d.vec2f(frame.rect.width, frame.rect.height),
            uvOrigin: d.vec2u(frame.rect.x, frame.rect.y),
            uvSize: d.vec2u(frame.rect.width, frame.rect.height),
            paletteRow,
            dyeRow,
            flags,
            tint: d.vec3f(0),
        },
        { alphaMode: AlphaMode.Mask(0.5), cullMode: "none" },
    );
    const eid = world.create();
    world.add(eid, Transform, { translation: [left, -top, z] });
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
    return { eid, material };
}

export interface AnimatedCreature {
    readonly eid: number;
    readonly material: MaterialHandle;
    readonly frames: readonly SpriteSheetFrame[];
    readonly ix: number;
    readonly iy: number;
    readonly z: number;
    readonly intervalMs: number;
    elapsed: number;
    frame: number;
}

export interface SpriteAnimationState {
    creatures: AnimatedCreature[];
}

export const SpriteAnimations: Resource<SpriteAnimationState> = {
    create: () => ({ creatures: [] }),
};

export function addSpriteAnimation(
    world: World,
    entity: AnimatedCreature,
): void {
    world.resource(SpriteAnimations).creatures.push(entity);
}

export function removeSpriteAnimations(world: World, eids: readonly number[]): void {
    const state = world.resource(SpriteAnimations);
    if (state.creatures.length === 0) return;
    const set = new Set(eids);
    state.creatures = state.creatures.filter((creature) => !set.has(creature.eid));
}

export function advanceSpriteAnimations(world: World): void {
    const state = world.resource(SpriteAnimations);
    if (state.creatures.length === 0) return;
    const delta = world.time.deltaTime * 1000;
    const transforms = world.storage(Transform);
    const instances = world.storage(MeshInstance);
    const material = world.resource(SpriteMaterial);

    for (const creature of state.creatures) {
        if (creature.frames.length < 2) continue;
        creature.elapsed += delta;
        if (creature.elapsed < creature.intervalMs) continue;
        creature.elapsed %= creature.intervalMs;
        creature.frame = (creature.frame + 1) % creature.frames.length;
        const frame = creature.frames[creature.frame]!;
        const left = creature.ix - (frame.centerX - frame.left);
        const top = creature.iy - (frame.centerY - frame.top);
        transforms.translation.x.set(creature.eid, left);
        transforms.translation.y.set(creature.eid, -top);
        transforms.translation.z.set(creature.eid, creature.z);
        material.update(creature.material, {
            size: d.vec2f(frame.rect.width, frame.rect.height),
            uvOrigin: d.vec2u(frame.rect.x, frame.rect.y),
            uvSize: d.vec2u(frame.rect.width, frame.rect.height),
        });
        instances.cullBounds.set(
            creature.eid,
            frame.rect.width / 2,
            -frame.rect.height / 2,
            0,
            Math.hypot(frame.rect.width, frame.rect.height) / 2,
        );
    }
}

export const SpriteAnimationSystem: System = {
    name: "talgonite-sprite-animation",
    group: "simulation",
    update(world) {
        advanceSpriteAnimations(world);
    },
};
