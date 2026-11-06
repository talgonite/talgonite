import type { World } from "@dylanebert/shallot";
import type { MeshHandle } from "@dylanebert/shallot";
import { depth, iso, MapLayer } from "./geometry";
import { firstFrame, spawnSprite } from "./sprites";
import {
    playerPartPalette,
    PlayerSlot,
    slotOffsetX,
    slotZPriority,
    type SpriteAssetsState,
} from "./sprite-assets";
import type { SpriteSheet } from "./sprite-atlas";

export interface PlayerPartSpec {
    readonly slot: PlayerSlot;
    readonly id: number;
    readonly color: number;
}

export interface LoadedPlayerPart extends PlayerPartSpec {
    readonly sheet: SpriteSheet | null;
}

export interface SpawnedPlayer {
    readonly eids: number[];
}

function orientation(direction: number): { towards: boolean; flip: boolean } {
    switch (direction & 3) {
        case 1:
            return { towards: true, flip: false };
        case 2:
            return { towards: true, flip: true };
        case 3:
            return { towards: false, flip: true };
        default:
            return { towards: false, flip: false };
    }
}

export function spawnPlayerModel(
    world: World,
    mesh: MeshHandle,
    assets: SpriteAssetsState,
    gender: "m" | "w",
    tileX: number,
    tileY: number,
    direction: number,
    parts: readonly LoadedPlayerPart[],
    stackOrder = 0,
): SpawnedPlayer {
    const { towards, flip } = orientation(direction);
    const [ix, iy] = iso(tileX + (flip ? 1 : 0), tileY + (flip ? -1 : 0));
    const eids: number[] = [];

    for (const part of parts) {
        if (!part.sheet) continue;
        const frame = firstFrame(part.sheet, towards ? 5 : 0);
        if (!frame) continue;
        const palette = playerPartPalette(assets, gender, part.slot, part.id, part.color);
        const frameX = flip ? -(frame.left + frame.rect.width) : frame.left;
        const pieceX = flip ? -slotOffsetX(part.slot) : slotOffsetX(part.slot);
        const left = ix + frameX + pieceX - 28;
        const top = iy + frame.top - 70;
        const z = depth(
            tileX,
            tileY,
            MapLayer.Players +
                slotZPriority(part.slot, towards) * 0.1 +
                (stackOrder % 3) * 0.001,
        );
        const spawned = spawnSprite(
            world,
            mesh,
            frame,
            left,
            top,
            z,
            palette.paletteRow,
            palette.dyeRow,
            flip ? 2 : 0,
        );
        eids.push(spawned.eid);
    }
    return { eids };
}
