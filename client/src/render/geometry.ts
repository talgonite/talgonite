import { TILE_HEIGHT, TILE_WIDTH } from "../asset/formats/tileset";

export const HALF_TILE_WIDTH = TILE_WIDTH / 2;
export const HALF_TILE_HEIGHT = Math.round(TILE_HEIGHT / 2);

export const MapLayer = {
    Floor: 0,
    Items: 0.1,
    Players: 0.1,
    Creatures: 0.21,
    Walls: 0.98,
    Effects: 1.0,
} as const;

export function iso(x: number, y: number): [number, number] {
    return [(x - y) * HALF_TILE_WIDTH, (x + y) * HALF_TILE_HEIGHT];
}

export function floorPosition(x: number, y: number): [number, number] {
    const [px, py] = iso(x, y);
    return [px - HALF_TILE_WIDTH, py - HALF_TILE_HEIGHT];
}

export type WallSide = "left" | "right";

export function wallPosition(side: WallSide, x: number, y: number, height: number): [number, number] {
    const [px, py] = iso(x + 1, y);
    const offset = side === "left" ? -HALF_TILE_WIDTH : 0;
    return [px + offset - HALF_TILE_WIDTH, py - height];
}

/** World z for an isometric tile: larger is nearer the camera. */
export function depth(x: number, y: number, layer: number): number {
    return x + y + layer;
}

export function directionToFlip(direction: number): boolean {
    return direction === 2 || direction === 3;
}
