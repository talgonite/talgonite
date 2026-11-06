import type { Resource, System } from "@dylanebert/shallot";
import { Draws } from "@dylanebert/shallot/standard/rendering";
import { Camera2D } from "./camera";

export interface GameStatsState {
    label: string;
    maps: number[];
    mapId: number;
    mapName: string;
    width: number;
    height: number;
    cameraX: number;
    cameraY: number;
    zoom: number;
    floorTiles: number;
    wallTiles: number;
    blendWalls: number;
    animated: number;
    sprites: number;
    effects: number;
    drawCalls: number;
    fps: number;
    ready: boolean;
    error: string;
}

export const GameStats: Resource<GameStatsState> = {
    create: () => ({
        label: "",
        maps: [],
        mapId: 0,
        mapName: "",
        width: 0,
        height: 0,
        cameraX: 0,
        cameraY: 0,
        zoom: 1,
        floorTiles: 0,
        wallTiles: 0,
        blendWalls: 0,
        animated: 0,
        sprites: 0,
        effects: 0,
        drawCalls: 0,
        fps: 0,
        ready: false,
        error: "",
    }),
};

export const StatsSystem: System = {
    name: "talgonite-stats",
    group: "draw",
    update(world) {
        const stats = world.resource(GameStats);
        const camera = world.resource(Camera2D);
        stats.cameraX = camera.x;
        stats.cameraY = camera.y;
        stats.zoom = camera.zoom;
        stats.drawCalls = world.resource(Draws).size;
        stats.fps = world.time.realDeltaTime > 0 ? 1 / world.time.realDeltaTime : 0;
    },
};
