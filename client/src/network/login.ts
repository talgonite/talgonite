import { GameConnection } from "./connection";
import {
    ClientCodes,
    parseConnectionInfo,
    parseLoginMessage,
    parseRedirect,
    PacketWriter,
    ServerCodes,
    type Redirect,
} from "./protocol";
import { RelayTransport } from "./transport";

export const LOGIN_VERSION = 741;

const LOGIN_MESSAGE_NAMES: Record<number, string> = {
    3: "Clear the name field and try again.",
    4: "That name already exists or is reserved.",
    5: "Clear the password field and try again.",
    14: "That character does not exist.",
    15: "Wrong password.",
};

export type LoginStage =
    | "connecting"
    | "version"
    | "lobby"
    | "world"
    | "authenticating"
    | "entering";

export interface LoginOptions {
    host: string;
    port: number;
    username: string;
    password: string;
    onStage?: (stage: LoginStage, detail?: string) => void;
}

export interface LoginResult {
    readonly connection: GameConnection;
    readonly redirect: Redirect;
    readonly username: string;
}

async function openConnection(
    host: string,
    port: number,
): Promise<GameConnection> {
    const transport = await RelayTransport.connect(host, port);
    return new GameConnection(transport);
}

async function expectInitial(connection: GameConnection): Promise<void> {
    const packet = await connection.next(15000);
    if (packet.opcode !== ServerCodes.AcceptConnection)
        throw new Error(`unexpected greeting packet ${packet.opcode}`);
}

function sendRedirectResponse(connection: GameConnection, redirect: Redirect): void {
    const writer = new PacketWriter()
        .u8(redirect.seed)
        .u8(redirect.key.length)
        .raw(redirect.key)
        .string949(redirect.name)
        .u32be(redirect.id);
    connection.send(ClientCodes.ClientRedirected, writer.finish());
}

async function flushPrelude(connection: GameConnection): Promise<void> {
    for (;;) {
        let packet;
        try {
            packet = await connection.next(250);
        } catch {
            return;
        }
        if (packet.opcode === ServerCodes.LoginNotice) {
            if (packet.payload[0] === 0) connection.send(ClientCodes.NoticeRequest);
        } else if (packet.opcode === ServerCodes.LoginControl) {
            connection.send(ClientCodes.HomepageRequest, new Uint8Array([1]));
        }
    }
}

/** Runs the lobby/world handshake and returns a live game-server connection. */
export async function login(options: LoginOptions): Promise<LoginResult> {
    const stage = options.onStage ?? (() => {});
    stage("connecting", `Connecting to ${options.host}:${options.port}…`);

    let lobby = await openConnection(options.host, options.port);
    await expectInitial(lobby);

    stage("version", "Checking client version…");
    lobby.sendVersion(LOGIN_VERSION);
    const infoPacket = await lobby.next(15000);
    if (infoPacket.opcode !== ServerCodes.ConnectionInfo)
        throw new Error(`unexpected connection info packet ${infoPacket.opcode}`);
    const info = parseConnectionInfo(infoPacket.payload);
    if ("tooLow" in info)
        throw new Error(`server requires client version ${info.tooLow} (${info.url})`);

    lobby.setCrypto(info.key, info.seed);
    stage("lobby", "Requesting server list…");
    lobby.send(ClientCodes.ServerTableRequest, new Uint8Array([0, 0]));

    const redirectPacket = await lobby.next(15000);
    if (redirectPacket.opcode !== ServerCodes.Redirect)
        throw new Error(`unexpected lobby packet ${redirectPacket.opcode}`);
    const lobbyRedirect = parseRedirect(redirectPacket.payload);
    lobby.close();

    stage("world", `Connecting to ${lobbyRedirect.host}:${lobbyRedirect.port}…`);
    const world = await openConnection(lobbyRedirect.host, lobbyRedirect.port);
    await expectInitial(world);
    sendRedirectResponse(world, lobbyRedirect);
    world.setCrypto(lobbyRedirect.key, lobbyRedirect.seed);
    await flushPrelude(world);

    stage("authenticating", "Signing in…");
    const credentials = new PacketWriter()
        .string949(options.username)
        .string949(options.password)
        .raw(
            new Uint8Array([
                31, 82, 135, 160, 197, 234, 232, 183, 126, 125, 110, 79, 73, 170, 1, 0,
            ]),
        );
    world.send(ClientCodes.Login, credentials.finish());

    let gameRedirect: Redirect | null = null;
    const deadline = Date.now() + 20000;
    while (!gameRedirect) {
        if (Date.now() > deadline) throw new Error("timed out waiting for login response");
        const packet = await world.next(20000);
        if (packet.opcode === ServerCodes.LoginNotice) {
            if (packet.payload[0] === 0) world.send(ClientCodes.NoticeRequest);
        } else if (packet.opcode === ServerCodes.LoginControl) {
            world.send(ClientCodes.HomepageRequest, new Uint8Array([1]));
        } else if (packet.opcode === ServerCodes.LoginMessage) {
            const message = parseLoginMessage(packet.payload);
            if (message.type !== 0)
                throw new Error(
                    LOGIN_MESSAGE_NAMES[message.type] ??
                        message.message ??
                        `login rejected (code ${message.type})`,
                );
        } else if (packet.opcode === ServerCodes.Redirect) {
            gameRedirect = parseRedirect(packet.payload);
        }
    }
    world.close();

    stage("entering", "Entering the world…");
    const game = await openConnection(gameRedirect.host, gameRedirect.port);
    await expectInitial(game);
    sendRedirectResponse(game, gameRedirect);
    if (gameRedirect.key.length > 0)
        game.setCrypto(gameRedirect.key, gameRedirect.seed, gameRedirect.name);

    return { connection: game, redirect: gameRedirect, username: options.username };
}
