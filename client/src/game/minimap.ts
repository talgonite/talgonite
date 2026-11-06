import type { Resource, System, World } from "@dylanebert/shallot";
import { StandardRenderer, Transform, Viewports } from "@dylanebert/shallot";
import {
    Camera,
    CameraMode,
    Tonemapping,
    TonemappingMethod,
} from "@dylanebert/shallot/rendering";
import { iso } from "../render/geometry";

export interface MinimapState {
    entity: number;
    mapWidth: number;
    mapHeight: number;
}

export const Minimap: Resource<MinimapState> = {
    create: () => ({ entity: 0, mapWidth: 0, mapHeight: 0 }),
};

export function createMinimap(world: World, width: number, height: number): number {
    const state = world.resource(Minimap);
    if (state.entity) world.destroy(state.entity);
    const eid = world.create();
    const [x, y] = iso(width / 2, height / 2);
    const extent = (width + height) * 28 + 56;
    world.add(eid, Transform, { translation: [x, -y, 5000] });
    world.add(eid, Camera, {
        mode: CameraMode.Orthographic,
        size: extent / 2,
        near: 0.1,
        far: 20000,
        clearColor: 0x0b0a09,
        antialias: 0,
        order: 1,
    });
    world.add(eid, StandardRenderer);
    world.add(eid, Tonemapping, { method: TonemappingMethod.None });
    state.entity = eid;
    state.mapWidth = width;
    state.mapHeight = height;
    return eid;
}
