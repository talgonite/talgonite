import { ByteReader } from "./binary";

export const MpfAnimationType = {
    Walk: 0,
    Standing: 1,
    Attack: 2,
    Attack2: 3,
    Attack3: 4,
    Extra: 5,
} as const;
export type MpfAnimationType = (typeof MpfAnimationType)[keyof typeof MpfAnimationType];

export interface MpfAnimation {
    readonly type: MpfAnimationType | number;
    readonly frameCount: number;
    readonly frameIndexAway: number;
    readonly frameIndexTowards: number;
}

export interface MpfFrame {
    readonly top: number;
    readonly left: number;
    readonly bottom: number;
    readonly right: number;
    readonly centerX: number;
    readonly centerY: number;
    readonly data: Uint8Array;
}

export interface MpfFile {
    readonly paletteNumber: number;
    readonly width: number;
    readonly height: number;
    readonly animations: MpfAnimation[];
    readonly frames: MpfFrame[];
    readonly walkFrameCount: number;
}

const SIZE_LIMIT = 0x100000;

function animation(
    type: MpfAnimationType | number,
    indexAway: number,
    count: number,
    canMove: boolean,
): MpfAnimation {
    return {
        type,
        frameCount: count,
        frameIndexAway: indexAway,
        frameIndexTowards: canMove ? indexAway + count : indexAway,
    };
}

/** MPF: creature stop-motion sheets. Mirrors the Rust reader used by the installer. */
export function parseMpf(bytes: Uint8Array): MpfFile {
    const reader = new ByteReader(bytes);
    const headerType = reader.i32();
    if (headerType === -1) {
        const headerBytes = reader.read(4);
        const number =
            headerBytes[0]! |
            (headerBytes[1]! << 8) |
            (headerBytes[2]! << 16) |
            (headerBytes[3]! << 24);
        if (number === 4) reader.read(8);
    } else {
        reader.seek(reader.offset - 4);
    }

    const frameCount = reader.u8();
    const width = reader.i16();
    const height = reader.i16();
    const dataLength = reader.i32();
    const walkIndex = reader.u8();
    const walkCount = reader.u8();
    const formatType = reader.i16();

    let standingIndex = 0;
    let standingCount = 0;
    let attackIndex = 0;
    let attackCount = 0;
    let attack2Index = 0;
    let attack2Count = 0;
    let attack3Index = 0;
    let attack3Count = 0;
    let extraType: MpfAnimationType | number = MpfAnimationType.Extra;
    let extraCount = 0;

    if (formatType === -1) {
        standingIndex = reader.u8();
        standingCount = reader.u8();
        extraCount = reader.u8();
        reader.u8();
        attackIndex = reader.u8();
        attackCount = reader.u8();
        attack2Index = reader.u8();
        attack2Count = reader.u8();
        attack3Index = reader.u8();
        attack3Count = reader.u8();
    } else {
        reader.seek(reader.offset - 2);
        attackIndex = reader.u8();
        attackCount = reader.u8();
        standingIndex = reader.u8();
        standingCount = reader.u8();
        extraCount = reader.u8();
        extraType = reader.u8();
    }

    const canMove = walkCount > 1;
    const animations: MpfAnimation[] = [
        animation(MpfAnimationType.Walk, walkIndex, walkCount, canMove),
        animation(MpfAnimationType.Standing, standingIndex, standingCount, canMove),
        animation(MpfAnimationType.Attack, attackIndex, attackCount, canMove),
        animation(extraType, standingIndex, extraCount, canMove),
    ];
    if (formatType === -1) {
        animations.push(
            animation(MpfAnimationType.Attack2, attack2Index, attack2Count, canMove),
            animation(MpfAnimationType.Attack3, attack3Index, attack3Count, canMove),
        );
    }

    let paletteNumber = 0;
    const frames: MpfFrame[] = [];
    const starts: number[] = [];
    let i = 0;
    while (i < frameCount) {
        const left = reader.i16();
        const top = reader.i16();
        const right = reader.i16();
        const bottom = reader.i16();
        const centerX = reader.i16();
        const centerY = reader.i16();
        const start = reader.i32();

        if (left === -1 && top === -1) {
            paletteNumber = start & 0xff;
            i += 2;
            continue;
        }

        const frameWidth = right - left;
        const frameHeight = bottom - top;
        if (frameWidth * frameHeight > SIZE_LIMIT)
            throw new Error(`MPF frame too large: ${frameWidth}x${frameHeight}`);
        frames.push({
            top,
            left,
            bottom,
            right,
            centerX,
            centerY,
            data: new Uint8Array(Math.max(0, frameWidth * frameHeight)),
        });
        starts.push(start);
        i++;
    }

    const dataStart = bytes.length - dataLength;
    const dataReader = new ByteReader(bytes);
    for (let index = 0; index < frames.length; index++) {
        const frame = frames[index]!;
        dataReader.seek(dataStart + starts[index]!);
        (frame as { data: Uint8Array }).data = dataReader.read(frame.data.length);
    }

    const finalAnimations = animations.filter((entry) => entry.frameCount > 0);
    if (!finalAnimations.some((entry) => entry.type === MpfAnimationType.Standing)) {
        const walk = finalAnimations.find((entry) => entry.type === MpfAnimationType.Walk);
        if (walk)
            finalAnimations.push({
                type: MpfAnimationType.Standing,
                frameCount: 1,
                frameIndexAway: walk.frameIndexAway,
                frameIndexTowards: walk.frameIndexTowards,
            });
    }

    return {
        paletteNumber,
        width: Math.max(0, width),
        height: Math.max(0, height),
        animations: finalAnimations,
        frames,
        walkFrameCount: walkCount,
    };
}
