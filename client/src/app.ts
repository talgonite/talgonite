import type { Plugin, World } from "@dylanebert/shallot";
import {
    MaterialPlugin,
    MeshRenderPlugin,
    StandardRenderingPlugin,
} from "@dylanebert/shallot/standard/rendering";
import { BeginFrameSystem, CorePipelinePlugin } from "@dylanebert/shallot/rendering";
import { inferMapDimensions, buildMapData } from "./render/map";
import { EffectMaterial, FloorMaterial, PaletteCamera, SpriteMaterial, WallMaterial } from "./render/palette-material";
import { MapAnimationSystem, spawnMap, uploadMapTextures } from "./render/map-render";
import { spawnDemoActors } from "./render/demo-actors";
import { EffectAnimationSystem, spawnDemoEffects } from "./render/demo-effects";
import { SpriteAnimationSystem } from "./render/sprites";
import { createMinimap } from "./game/minimap";
import { DarknessPlugin, loadDarkness } from "./render/darkness";
import { CameraSystem, centerCameraOnMap, createCamera } from "./game/camera";
import { GameStats, StatsSystem } from "./game/stats";
import { GameData, initGameData } from "./game/game-data";

const FloorMaterialPlugin = MaterialPlugin(FloorMaterial);
const WallMaterialPlugin = MaterialPlugin(WallMaterial);
const SpriteMaterialPlugin = MaterialPlugin(SpriteMaterial);
const EffectMaterialPlugin = MaterialPlugin(EffectMaterial);

const PaletteUniformSystem = {
    name: "talgonite-palette-uniform",
    group: "draw" as const,
    after: [BeginFrameSystem],
    update(world: World) {
        const camera = world.resource(PaletteCamera);
        world.gpu.device.queue.writeBuffer(camera.buffer, 0, camera.values);
    },
};

async function loadDemoWorld(world: World, mapId: number) {
    const data = await initGameData(world);
    const stats = world.resource(GameStats);
    stats.label = data.info?.label ?? "local install";
    stats.maps = data.info?.maps ?? [];
    stats.mapId = mapId;

    const bytes = await data.source.readMap(mapId);
    let meta = await data.source.mapMeta(mapId);
    if (!meta) {
        const tileset = await data.cache.tileset("seo", "TILEA.BMP");
        meta = { id: mapId, ...inferMapDimensions(bytes, tileset.length), name: `Map ${mapId}` };
    }
    stats.mapName = meta.name ?? `Map ${mapId}`;
    stats.width = meta.width;
    stats.height = meta.height;

    const map = await buildMapData(data.cache, meta, bytes);
    uploadMapTextures(world, map);
    spawnMap(world, map);
    centerCameraOnMap(world, meta.width, meta.height);
    await loadDarkness(world, data.cache, mapId, meta);

    const actors = await spawnDemoActors(world, data.cache).catch((error) => {
        console.warn("talgonite: demo actors unavailable:", error);
        return { entities: 0 };
    });
    stats.sprites = actors.entities;
    stats.effects = await spawnDemoEffects(world, data.cache).catch((error) => {
        console.warn("talgonite: demo effects unavailable:", error);
        return 0;
    });
    createMinimap(world, meta.width, meta.height);

    stats.floorTiles = map.counts.floor;
    stats.wallTiles = map.counts.walls;
    stats.blendWalls = map.counts.blendWalls;
    stats.animated = map.counts.animated;
    stats.ready = true;
}

export const TalgonitePlugin: Plugin = {
    name: "Talgonite",
    gpu: {},
    dependencies: [
        CorePipelinePlugin,
        StandardRenderingPlugin,
        MeshRenderPlugin,
        FloorMaterialPlugin,
        WallMaterialPlugin,
        SpriteMaterialPlugin,
        EffectMaterialPlugin,
        DarknessPlugin,
    ],
    systems: [
        CameraSystem,
        MapAnimationSystem,
        SpriteAnimationSystem,
        EffectAnimationSystem,
        PaletteUniformSystem,
        StatsSystem,
    ],
    async initialize(world, onProgress) {
        createCamera(world);
        try {
            const data = await initGameData(world);
            const stats = world.resource(GameStats);
            stats.label = data.info?.label ?? "";
            stats.maps = data.info?.maps ?? [];

            const requested = Number(new URLSearchParams(location.search).get("map"));
            if (Number.isFinite(requested) && requested > 0) {
                await loadDemoWorld(world, requested);
                onProgress?.(1);
            } else {
                stats.ready = true;
                onProgress?.(1);
            }
        } catch (error) {
            world.resource(GameStats).error = String(error);
            throw error;
        }
    },
};
