import type { Resource, World } from "@dylanebert/shallot";
import { GameConnection } from "../network/connection";
import { login, type LoginStage } from "../network/login";
import {
    ClientCodes,
    decode949,
    parseDisplayPlayer,
    parseLocation,
    parseMapInfo,
    parseRemoveEntity,
    parseUserId,
    parseVisibleEntities,
    ServerCodes,
} from "../network/protocol";
import { ByteReader } from "../asset/formats/binary";
import type { SpriteAssetsState } from "../render/sprite-assets";
import { GameStats } from "./stats";
import { Camera2D, centerCameraOnMap } from "./camera";
import { GameData } from "./game-data";
import { createMinimap } from "./minimap";
import { buildMapData, inferMapDimensions } from "../render/map";
import { clearMap, spawnMap, uploadMapTextures } from "../render/map-render";
import { loadDarkness } from "../render/darkness";
import { initSpriteAssets, flushSpriteTextures } from "../render/sprite-assets";
import {
    SessionActors,
    clearActors,
    despawnActor,
    showPlayer,
    showVisibleEntity,
} from "./session-actors";

export interface SessionState {
    stage: LoginStage | "idle" | "loading" | "playing" | "disconnected";
    message: string;
    error: string;
    account: string;
    connected: boolean;
    playerId: number;
    mapId: number;
    mapName: string;
    x: number;
    y: number;
    direction: number;
    actors: number;
    lastMessage: string;
    connection: GameConnection | null;
}

export const Session: Resource<SessionState> = {
    create: () => ({
        stage: "idle",
        message: "",
        error: "",
        account: "",
        connected: false,
        playerId: 0,
        mapId: 0,
        mapName: "",
        x: 0,
        y: 0,
        direction: 0,
        actors: 0,
        lastMessage: "",
        connection: null,
    }),
};

export interface LoginRequest {
    host: string;
    port: number;
    username: string;
    password: string;
}

let mapGeneration = 0;
let spriteAssets: SpriteAssetsState | null = null;
let keyHandler: ((event: KeyboardEvent) => void) | null = null;

function isoPosition(x: number, y: number): [number, number] {
    return [(x - y) * 28, (x + y) * 14];
}

function focusCamera(world: World, x: number, y: number): void {
    const camera = world.resource(Camera2D);
    const [px, py] = isoPosition(x, y);
    camera.x = px;
    camera.y = py;
    camera.follow = true;
}

function directionToPoint(x: number, y: number, direction: number): [number, number] {
    switch (direction & 3) {
        case 0:
            return [x, y - 1];
        case 1:
            return [x + 1, y];
        case 2:
            return [x, y + 1];
        default:
            return [x - 1, y];
    }
}

function refreshActor(world: World, actorId: number): void {
    const data = world.resource(GameData);
    const actor = world.resource(SessionActors).actors.get(actorId);
    if (!actor) return;
    if (actor.player)
        showPlayer(world, data.cache, spriteAssets!, {
            ...actor.player,
            x: actor.tileX,
            y: actor.tileY,
            direction: actor.direction,
        });
    else if (actor.entity)
        showVisibleEntity(world, data.cache, spriteAssets!, {
            ...actor.entity,
            x: actor.tileX,
            y: actor.tileY,
            direction: actor.direction,
        });
}

function moveLocal(
    world: World,
    session: SessionState,
    x: number,
    y: number,
    direction: number,
): void {
    session.x = x;
    session.y = y;
    session.direction = direction;
    focusCamera(world, x, y);
    const actor = world.resource(SessionActors).actors.get(session.playerId);
    if (actor) {
        actor.tileX = x;
        actor.tileY = y;
        actor.direction = direction;
        refreshActor(world, session.playerId);
    }
}

export async function loadMap(world: World, mapId: number): Promise<void> {
    const generation = ++mapGeneration;
    const session = world.resource(Session);
    const stats = world.resource(GameStats);
    const data = world.resource(GameData);
    session.stage = "loading";
    session.message = `Loading map ${mapId}…`;
    clearActors(world);
    clearMap(world);

    try {
        const bytes = await data.source.readMap(mapId);
        let meta = await data.source.mapMeta(mapId);
        if (!meta) {
            const tileset = await data.cache.tileset("seo", "TILEA.BMP");
            meta = { id: mapId, ...inferMapDimensions(bytes, tileset.length), name: `Map ${mapId}` };
        }
        const map = await buildMapData(data.cache, meta, bytes);
        if (generation !== mapGeneration) return;

        uploadMapTextures(world, map);
        spawnMap(world, map);
        centerCameraOnMap(world, meta.width, meta.height);
        const camera = world.resource(Camera2D);
        camera.follow = false;
        await loadDarkness(world, data.cache, mapId, meta);
        createMinimap(world, meta.width, meta.height);
        if (generation !== mapGeneration) return;

        session.mapId = mapId;
        session.mapName = meta.name ?? `Map ${mapId}`;
        session.stage = "playing";
        session.message = "";
        stats.mapId = mapId;
        stats.mapName = session.mapName;
        stats.width = meta.width;
        stats.height = meta.height;
        stats.floorTiles = map.counts.floor;
        stats.wallTiles = map.counts.walls;
        stats.blendWalls = map.counts.blendWalls;
        stats.animated = map.counts.animated;
        stats.ready = true;
        if (session.x || session.y) focusCamera(world, session.x, session.y);
    } catch (error) {
        if (generation !== mapGeneration) return;
        session.error = `Could not load map ${mapId}: ${String(error)}`;
        session.stage = "playing";
    }
}

function walkActor(world: World, session: SessionState, id: number, direction: number): void {
    const actor = world.resource(SessionActors).actors.get(id);
    if (!actor) return;
    const [x, y] = directionToPoint(actor.tileX, actor.tileY, direction);
    actor.tileX = x;
    actor.tileY = y;
    actor.direction = direction;
    if (id === session.playerId) moveLocal(world, session, x, y, direction);
    else if (spriteAssets) refreshActor(world, id);
}

async function handlePacket(
    world: World,
    packet: { opcode: number; payload: Uint8Array },
): Promise<void> {
    const session = world.resource(Session);
    const data = world.resource(GameData);

    switch (packet.opcode) {
        case ServerCodes.HeartBeatResponse: {
            const value = (packet.payload[0]! << 8) | packet.payload[1]!;
            session.connection?.send(
                ClientCodes.HeartBeat,
                new Uint8Array([value & 0xff, value >> 8]),
            );
            break;
        }
        case ServerCodes.SynchronizeTicksResponse: {
            const reader = new ByteReader(packet.payload);
            const ticks = reader.u32be();
            const payload = new Uint8Array(8);
            new DataView(payload.buffer).setUint32(0, ticks);
            new DataView(payload.buffer).setUint32(4, performance.now() >>> 0);
            session.connection?.send(ClientCodes.SynchronizeTicks, payload);
            break;
        }
        case ServerCodes.UserId: {
            const user = parseUserId(packet.payload);
            session.playerId = user.id;
            session.direction = user.direction;
            break;
        }
        case ServerCodes.Location: {
            const location = parseLocation(packet.payload);
            moveLocal(world, session, location.x, location.y, session.direction);
            break;
        }
        case ServerCodes.MapInfo: {
            const info = parseMapInfo(packet.payload);
            session.mapId = info.id;
            session.mapName = info.name;
            void loadMap(world, info.id);
            break;
        }
        case ServerCodes.MapChangePending:
            clearActors(world);
            break;
        case ServerCodes.DisplayVisibleEntities: {
            if (!spriteAssets) break;
            for (const entity of parseVisibleEntities(packet.payload))
                showVisibleEntity(world, data.cache, spriteAssets, entity);
            session.actors = world.resource(SessionActors).actors.size;
            break;
        }
        case ServerCodes.DisplayPlayer: {
            if (!spriteAssets) break;
            const player = parseDisplayPlayer(packet.payload);
            showPlayer(world, data.cache, spriteAssets, player);
            if (player.id === session.playerId) {
                session.x = player.x;
                session.y = player.y;
                session.direction = player.direction;
                focusCamera(world, player.x, player.y);
            }
            session.actors = world.resource(SessionActors).actors.size;
            break;
        }
        case ServerCodes.RemoveEntity:
            despawnActor(world, parseRemoveEntity(packet.payload));
            session.actors = world.resource(SessionActors).actors.size;
            break;
        case ServerCodes.CreatureWalk: {
            const reader = new ByteReader(packet.payload);
            const id = reader.u32be();
            reader.u16be();
            reader.u16be();
            walkActor(world, session, id, reader.u8());
            break;
        }
        case ServerCodes.ClientWalkResponse: {
            const direction = packet.payload[0]!;
            if (direction > 3) break;
            const [x, y] = directionToPoint(session.x, session.y, direction);
            moveLocal(world, session, x, y, direction);
            break;
        }
        case ServerCodes.ServerMessage: {
            const reader = new ByteReader(packet.payload);
            reader.u8();
            session.lastMessage = decode949(reader.read(reader.u16be()));
            break;
        }
        case ServerCodes.DisplayPublicMessage: {
            const reader = new ByteReader(packet.payload);
            reader.u8();
            reader.u32be();
            session.lastMessage = decode949(reader.read(reader.u8()));
            break;
        }
        default:
            break;
    }
}

export function startLogin(world: World, request: LoginRequest): void {
    const session = world.resource(Session);
    if (session.connection) return;
    session.error = "";
    session.account = request.username;
    session.stage = "connecting";
    const cache = world.resource(GameData).cache;

    void (async () => {
        try {
            spriteAssets = await initSpriteAssets(world, cache);
            await flushSpriteTextures(world, cache, spriteAssets);

            const result = await login({
                ...request,
                onStage(stage, detail) {
                    session.stage = stage;
                    session.message = detail ?? "";
                },
            });
            session.connection = result.connection;
            session.connected = true;
            session.message = "Connected";
            world.resource(Camera2D).follow = true;

            if (!keyHandler) {
                keyHandler = (event) => {
                    if (!session.connection || event.repeat) return;
                    const direction =
                        event.code === "KeyW" || event.code === "ArrowUp"
                            ? 0
                            : event.code === "KeyD" || event.code === "ArrowRight"
                              ? 1
                              : event.code === "KeyS" || event.code === "ArrowDown"
                                ? 2
                                : event.code === "KeyA" || event.code === "ArrowLeft"
                                  ? 3
                                  : -1;
                    if (direction < 0) return;
                    event.preventDefault();
                    session.direction = direction;
                    session.connection.send(
                        ClientCodes.ClientWalk,
                        new Uint8Array([direction, 0]),
                    );
                };
                window.addEventListener("keydown", keyHandler);
            }

            for await (const packet of result.connection.packets()) {
                try {
                    await handlePacket(world, packet);
                } catch (error) {
                    session.error = String(error);
                }
            }
            session.connected = false;
            session.connection = null;
            session.stage = "disconnected";
            session.message = "Disconnected";
        } catch (error) {
            session.error = error instanceof Error ? error.message : String(error);
            session.stage = "idle";
            session.connected = false;
            session.connection = null;
        }
    })();
}

export function disconnect(world: World): void {
    const session = world.resource(Session);
    session.connection?.close();
    session.connection = null;
    session.connected = false;
    session.stage = "idle";
    session.message = "Disconnected";
}
