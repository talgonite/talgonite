import type { Resource, World } from "@dylanebert/shallot";
import { AssetCache } from "../asset/cache";
import { HttpGameSource } from "../asset/source";

export interface GameInfo {
    readonly label: string;
    readonly maps: number[];
}

export interface GameDataState {
    readonly source: HttpGameSource;
    readonly cache: AssetCache;
    info: GameInfo | null;
}

export const GameData: Resource<GameDataState> = {
    create: () => {
        const source = new HttpGameSource();
        return { source, cache: new AssetCache(source), info: null };
    },
};

export async function initGameData(world: World): Promise<GameDataState> {
    const state = world.resource(GameData);
    if (!state.info) state.info = await state.source.describe();
    return state;
}
