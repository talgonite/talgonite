<script lang="ts">
    import type { System, World } from "@dylanebert/shallot";
    import { onMount } from "svelte";
    import { attachCanvas } from "@dylanebert/shallot/rendering";
    import { GameStats } from "../game/stats";
    import { Minimap } from "../game/minimap";
    import { Session, startLogin, disconnect } from "../game/session";

    let { world }: { world: World } = $props();
    let minimapCanvas: HTMLCanvasElement;
    const params = new URLSearchParams(location.search);
    let host = $state(params.get("host") ?? "127.0.0.1");
    let port = $state(params.get("port") ?? "2610");
    let username = $state("");
    let password = $state("");
    let session = $state({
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
    });
    let stats = $state({
        label: "",
        maps: [] as number[],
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
    });

    let attachedMinimap = 0;

    onMount(() => {
        const read: System = {
            name: "Talgonite/Hud",
            group: "draw",
            update(world) {
                const source = world.resource(GameStats);
                stats.label = source.label;
                stats.maps = source.maps;
                stats.mapId = source.mapId;
                stats.mapName = source.mapName;
                stats.width = source.width;
                stats.height = source.height;
                stats.cameraX = source.cameraX;
                stats.cameraY = source.cameraY;
                stats.zoom = source.zoom;
                stats.floorTiles = source.floorTiles;
                stats.wallTiles = source.wallTiles;
                stats.blendWalls = source.blendWalls;
                stats.animated = source.animated;
                stats.sprites = source.sprites;
                stats.effects = source.effects;
                stats.drawCalls = source.drawCalls;
                stats.fps = source.fps;
                stats.ready = source.ready;
                stats.error = source.error;

                const login = world.resource(Session);
                session.stage = login.stage;
                session.message = login.message;
                session.error = login.error;
                session.account = login.account;
                session.connected = login.connected;
                session.playerId = login.playerId;
                session.mapId = login.mapId;
                session.mapName = login.mapName;
                session.x = login.x;
                session.y = login.y;
                session.direction = login.direction;
                session.actors = login.actors;
                session.lastMessage = login.lastMessage;

                const minimap = world.resource(Minimap).entity;
                if (minimap && minimap !== attachedMinimap && minimapCanvas) {
                    attachedMinimap = minimap;
                    try {
                        attachCanvas(world, minimap, minimapCanvas);
                    } catch (error) {
                        console.warn("talgonite: minimap canvas unavailable:", error);
                    }
                }
            },
        };
        world.addSystem(read);
        return () => world.removeSystem(read);
    });

    function submitLogin(event: SubmitEvent) {
        event.preventDefault();
        const portNumber = Number(port);
        if (!Number.isInteger(portNumber) || portNumber <= 0 || portNumber > 65535) return;
        startLogin(world, {
            host: host.trim(),
            port: portNumber,
            username: username.trim(),
            password,
        });
    }

    function logOut() {
        disconnect(world);
    }

    let loginVisible = $derived(!stats.mapId && !session.connected);
    let loginPending = $derived(
        ["connecting", "version", "lobby", "world", "authenticating", "entering"].includes(
            session.stage,
        ),
    );

    function selectMap(event: Event) {
        const value = (event.currentTarget as HTMLSelectElement).value;
        const url = new URL(location.href);
        url.searchParams.set("map", value);
        location.href = url.toString();
    }
</script>

<div class="hud">
    {#if loginVisible}
        <form class="login" onsubmit={submitLogin}>
            <div class="login-title">
                <span class="name">Talgonite</span>
                <span class="install">{stats.label || "Dark Ages"}</span>
            </div>
            <label>
                <span>server</span>
                <div class="server-row">
                    <input bind:value={host} placeholder="127.0.0.1" autocomplete="off" />
                    <input class="port" bind:value={port} placeholder="2610" inputmode="numeric" />
                </div>
            </label>
            <label>
                <span>character</span>
                <input bind:value={username} autocomplete="username" autocapitalize="off" />
            </label>
            <label>
                <span>password</span>
                <input type="password" bind:value={password} autocomplete="current-password" />
            </label>
            <button type="submit" disabled={loginPending || !username.trim()}>
                {loginPending ? "Signing in…" : "Log in"}
            </button>
            {#if session.message}
                <div class="status">{session.message}</div>
            {/if}
            {#if session.error}
                <div class="login-error">{session.error}</div>
            {/if}
        </form>
    {/if}
    {#if session.connected}
        <div class="session-bar">
            <span class="name">{username || session.account}</span>
            <span>{session.mapName || `map ${session.mapId}`}</span>
            <span>{Math.round(session.x)}, {Math.round(session.y)} · {session.actors} actors</span>
            <button class="link" onclick={logOut}>log out</button>
        </div>
    {/if}
    <div class="minimap-frame">
        <canvas class="minimap" bind:this={minimapCanvas}></canvas>
    </div>
    {#if !loginVisible}
        <div class="card">
        <div class="title">
            <span class="name">Talgonite</span>
            <span class="install">{stats.label || "loading"}</span>
        </div>
        <div class="grid">
            <span>map</span>
            <b>{stats.mapId} · {stats.mapName}</b>
            <span>size</span>
            <b>{stats.width} × {stats.height}</b>
            <span>camera</span>
            <b>{Math.round(stats.cameraX)}, {Math.round(stats.cameraY)} @ {stats.zoom.toFixed(2)}×</b>
            <span>tiles</span>
            <b>{stats.floorTiles} floor · {stats.wallTiles} wall · {stats.blendWalls} blend</b>
            <span>animated</span>
            <b>{stats.animated}</b>
            <span>sprites</span>
            <b>{stats.sprites}</b>
            <span>effects</span>
            <b>{stats.effects}</b>
            <span>draws</span>
            <b>{stats.drawCalls}</b>
            <span>fps</span>
            <b>{Math.round(stats.fps)}</b>
        </div>
        {#if stats.maps.length}
            <label class="map-picker">
                <span>switch map</span>
                <select value={String(stats.mapId)} onchange={selectMap}>
                    {#each stats.maps as map}
                        <option value={String(map)}>{map}</option>
                    {/each}
                </select>
            </label>
        {/if}
        </div>
    {/if}
    <div class="hint">
        {session.connected ? "WASD / arrows walk · wheel zoom" : "WASD / arrows pan · drag · wheel zoom"}
    </div>
    {#if stats.error}
        <div class="error">{stats.error}</div>
    {/if}
</div>

<style>
    .hud {
        position: absolute;
        inset: 0;
        pointer-events: none;
        font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace;
        color: #e7ded0;
    }
    .login {
        position: absolute;
        left: 50%;
        top: 50%;
        width: min(360px, calc(100vw - 32px));
        transform: translate(-50%, -50%);
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 22px 22px 18px;
        border: 1px solid #ffffff1a;
        border-radius: 14px;
        background: #141210e6;
        backdrop-filter: blur(10px);
        box-shadow: 0 20px 70px #000b;
        pointer-events: auto;
    }
    .login-title {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 12px;
        padding-bottom: 12px;
        border-bottom: 1px solid #ffffff14;
    }
    .login label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        color: #8d8377;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        font-size: 10px;
    }
    .server-row {
        display: flex;
        gap: 6px;
    }
    .server-row input:first-child {
        flex: 1;
    }
    .server-row .port {
        width: 78px;
    }
    .login input {
        padding: 8px 9px;
        border: 1px solid #ffffff1a;
        border-radius: 6px;
        background: #1b1815;
        color: #e7ded0;
        font: 13px/1.2 ui-monospace, monospace;
        outline: none;
    }
    .login input:focus {
        border-color: #d6b47a66;
        box-shadow: 0 0 0 2px #d6b47a1a;
    }
    .login button {
        margin-top: 4px;
        padding: 9px 12px;
        border: 1px solid #d6b47a55;
        border-radius: 7px;
        background: #d6b47a1a;
        color: #f0dfc2;
        font: 600 12px/1 ui-monospace, monospace;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        cursor: pointer;
    }
    .login button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .status {
        color: #8d8377;
        font-size: 11px;
    }
    .login-error {
        padding: 8px 10px;
        border: 1px solid #a34;
        border-radius: 6px;
        background: #2a1113;
        color: #ffb4b4;
        font-size: 11px;
        white-space: pre-wrap;
    }
    .session-bar {
        position: absolute;
        left: 50%;
        bottom: 12px;
        transform: translateX(-50%);
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 7px 12px;
        border: 1px solid #ffffff1a;
        border-radius: 8px;
        background: #141210cc;
        color: #8d8377;
        pointer-events: auto;
    }
    .session-bar .name {
        color: #d6b47a;
    }
    .link {
        border: 0;
        background: transparent;
        color: #8d8377;
        font: inherit;
        text-decoration: underline;
        cursor: pointer;
    }
    .card {
        position: absolute;
        left: 14px;
        top: 14px;
        min-width: 300px;
        padding: 12px 14px;
        border: 1px solid #ffffff1a;
        border-radius: 10px;
        background: #141210cc;
        backdrop-filter: blur(8px);
        box-shadow: 0 8px 30px #0008;
    }
    .title {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 16px;
        margin-bottom: 8px;
        padding-bottom: 8px;
        border-bottom: 1px solid #ffffff14;
    }
    .name {
        color: #d6b47a;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }
    .install {
        color: #8d8377;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 190px;
    }
    .grid {
        display: grid;
        grid-template-columns: 70px 1fr;
        gap: 2px 10px;
    }
    .grid span {
        color: #8d8377;
    }
    .grid b {
        color: #e7ded0;
        font-weight: 500;
    }
    .map-picker {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid #ffffff14;
        color: #8d8377;
        pointer-events: auto;
    }
    select {
        flex: 1;
        padding: 3px 6px;
        border: 1px solid #ffffff1a;
        border-radius: 5px;
        background: #1b1815;
        color: #e7ded0;
        font: inherit;
    }
    .minimap-frame {
        position: absolute;
        top: 14px;
        right: 14px;
        width: 224px;
        height: 224px;
        border: 1px solid #ffffff1a;
        border-radius: 10px;
        overflow: hidden;
        background: #0b0a09;
        box-shadow: 0 8px 30px #0008;
    }
    .minimap {
        display: block;
        width: 100%;
        height: 100%;
        filter: brightness(1.45) contrast(1.05);
    }
    .hint {
        position: absolute;
        left: 16px;
        bottom: 14px;
        color: #8d8377;
    }
    .error {
        position: absolute;
        left: 14px;
        right: 14px;
        bottom: 42px;
        padding: 10px 12px;
        border: 1px solid #a34;
        border-radius: 8px;
        background: #2a1113ee;
        color: #ffb4b4;
        white-space: pre-wrap;
    }
</style>
