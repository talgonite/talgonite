import type { Resource, System, World } from "@dylanebert/shallot";
import { Devices, StandardRenderer, Transform, Viewports } from "@dylanebert/shallot";
import {
    Camera,
    CameraMode,
    Tonemapping,
    TonemappingMethod,
} from "@dylanebert/shallot/rendering";
import { iso } from "../render/geometry";

export interface Camera2DState {
    x: number;
    y: number;
    zoom: number;
    entity: number;
    follow: boolean;
}

export const Camera2D: Resource<Camera2DState> = {
    create: () => ({ x: 0, y: 0, zoom: 1, entity: 0, follow: false }),
};

export function createCamera(world: World): number {
    const eid = world.create();
    world.add(eid, Transform, { translation: [0, 0, 5000] });
    world.add(eid, Camera, {
        mode: CameraMode.Orthographic,
        size: 240,
        near: 0.1,
        far: 20000,
        clearColor: 0x0b0a09,
        antialias: 0,
        order: 0,
    });
    world.add(eid, StandardRenderer);
    world.add(eid, Tonemapping, { method: TonemappingMethod.None });
    world.resource(Camera2D).entity = eid;
    return eid;
}

export function centerCameraOnMap(world: World, width: number, height: number): void {
    const [x, y] = iso(width / 2, height / 2);
    const camera = world.resource(Camera2D);
    camera.x = x;
    camera.y = y;
}

export const CameraSystem: System = {
    name: "talgonite-camera",
    group: "simulation",
    update(world) {
        const camera = world.resource(Camera2D);
        if (!camera.entity) return;
        const viewport = world.resource(Viewports).get(0);
        if (!viewport) return;

        const input = world.resource(Devices);
        const delta = world.time.deltaTime;
        let dx = 0;
        let dy = 0;
        const keys = input.keys.held;
        if (!camera.follow) {
            if (keys.has("KeyW") || keys.has("ArrowUp")) dy -= 1;
            if (keys.has("KeyS") || keys.has("ArrowDown")) dy += 1;
            if (keys.has("KeyA") || keys.has("ArrowLeft")) dx -= 1;
            if (keys.has("KeyD") || keys.has("ArrowRight")) dx += 1;
        }

        const speed = 700 * delta;
        camera.x += (dx * speed) / camera.zoom;
        camera.y += (dy * speed) / camera.zoom;

        if (input.pointer.left && !camera.follow) {
            camera.x -= input.pointer.deltaX / camera.zoom;
            camera.y -= input.pointer.deltaY / camera.zoom;
        }

        if (input.pointer.scroll) {
            const width = viewport.cssWidth;
            const height = viewport.cssHeight;
            const px = input.pointer.x - width / 2;
            const py = input.pointer.y - height / 2;
            const worldX = camera.x + px / camera.zoom;
            const worldY = camera.y + py / camera.zoom;
            const next = Math.max(0.25, Math.min(4, camera.zoom * Math.exp(-input.pointer.scroll * 0.0015)));
            camera.zoom = next;
            camera.x = worldX - px / next;
            camera.y = worldY - py / next;
        }

        world.storage(Transform).translation.set(camera.entity, camera.x, -camera.y, 5000);
        world.storage(Camera).size.set(camera.entity, viewport.cssHeight / (2 * camera.zoom));
    },
};
