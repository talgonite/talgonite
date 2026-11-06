import * as d from "typegpu/data";
import * as std from "typegpu/std";
import type { Resource, World } from "@dylanebert/shallot";
import {
    engineLayout,
    materialLayout,
    materialType,
    type MaterialSource,
} from "@dylanebert/shallot/standard/rendering";
import { xformPoint } from "@dylanebert/shallot/rendering";
import { FloorSource, WallSource } from "./map-material";

export { PaletteParams, PaletteCameraParams } from "./palette-params";
import { PaletteParams, PaletteCameraParams } from "./palette-params";

export const PaletteCamera: Resource<{ buffer: GPUBuffer; values: Float32Array }> = {
    create: (world) => {
        const buffer = world.gpu.device.createBuffer({
            label: "talgonite-palette-camera",
            size: 32,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        world.own(buffer);
        const values = new Float32Array(8);
        values[4] = 0.7;
        values[5] = 1.5;
        return { buffer, values };
    },
};

export interface PaletteTextures {
    palette: GPUTexture | null;
    dye: GPUTexture | null;
}
export const PaletteTextures: Resource<PaletteTextures> = {
    create: () => ({ palette: null, dye: null }),
};

export interface MapTextures {
    floor: GPUTexture | null;
    wall: GPUTexture | null;
}
export const MapTextures: Resource<MapTextures> = {
    create: () => ({ floor: null, wall: null }),
};

export interface SpriteTextures {
    atlas: GPUTexture | null;
    palette: GPUTexture | null;
    dye: GPUTexture | null;
}

export interface EffectTextures {
    atlas: GPUTexture | null;
}
export const SpriteTextures: Resource<SpriteTextures> = {
    create: () => ({ atlas: null, palette: null, dye: null }),
};

export const EffectTextures: Resource<EffectTextures> = {
    create: () => ({ atlas: null }),
};

type AtlasSource = (world: World) => GPUTexture | null;
type PaletteSource = Resource<{ palette: GPUTexture | null; dye: GPUTexture | null }>;

function bindings(
    world: World,
    atlas: GPUTexture | null,
    source: PaletteSource = PaletteTextures,
) {
    const palette = world.resource(source);
    if (!atlas || !palette.palette || !palette.dye)
        throw new Error("talgonite palette textures are not ready");
    return {
        atlas,
        palette: palette.palette,
        dye: palette.dye,
        camera: world.resource(PaletteCamera).buffer,
    };
}

/**
 * One material type per atlas. Every row is one instance; rows share the palette and dye
 * textures, so a whole map or the whole paper-doll set is a single draw.
 */
export function paletteMaterial(
    name: string,
    source: AtlasSource,
    paletteSource: PaletteSource = PaletteTextures,
    materialSource?: Resource<MaterialSource<typeof PaletteParams>>,
) {
    const layout = materialLayout(PaletteParams, {
        atlas: { type: "texture" },
        palette: { type: "texture" },
        dye: { type: "texture" },
        camera: { type: "uniform", struct: PaletteCameraParams },
    });

    return materialType({
        name,
        layout,
        ...(materialSource ? { source: materialSource } : {}),
        fragmentInputs: { uv: true },
        depthPass: { prepass: false, shadows: false },
        defaults: {
            size: d.vec2f(1, 1),
            uvOrigin: d.vec2u(0, 0),
            uvSize: d.vec2u(1, 1),
            paletteRow: 0,
            dyeRow: -1,
            flags: 0,
            tint: d.vec3f(0),
        },
        bindings: (world) => bindings(world, source(world), paletteSource),
        vertex: (input) => {
            "use gpu";
            const p = input.parameters;
            const local = d.vec3f(
                input.localPos.x * p.size.x,
                -input.localPos.y * p.size.y,
                0,
            );
            return {
                world: d.vec4f(xformPoint(input.xform, local), 1),
                worldNormal: input.worldNormal,
            };
        },
        fragment: (ctx) => {
            "use gpu";
            const p = ctx.parameters;
            const horizon = std.select(
                ctx.uv.x,
                1 - ctx.uv.x,
                (p.flags & 2) !== 0,
            );
            const local = std.min(
                d.vec2u(horizon * d.f32(p.uvSize.x), ctx.uv.y * d.f32(p.uvSize.y)),
                d.vec2u(p.uvSize.x - 1, p.uvSize.y - 1),
            );
            const pixel = d.vec2i(
                d.i32(p.uvOrigin.x + local.x),
                d.i32(p.uvOrigin.y + local.y),
            );
            const index = std.textureLoad(layout.$.atlas, pixel, 0).r;
            if (index === 0) std.discard();

            const paletteIndex = d.u32(index * 255 + 0.5);
            let color = std.textureLoad(
                layout.$.palette,
                d.vec2i(d.i32(paletteIndex), d.i32(p.paletteRow)),
                0,
            );

            if (p.dyeRow >= 0) {
                const dye = std.textureLoad(
                    layout.$.dye,
                    d.vec2i(d.i32(paletteIndex), p.dyeRow),
                    0,
                );
                color = std.mix(color, dye, dye.a);
            }

            const screen = d.vec2f(ctx.world.x, -ctx.world.y);
            const camera = d.vec2f(engineLayout.$.view.eye.x, -engineLayout.$.view.eye.y);
            const delta = std.sub(screen, camera);
            const a = delta.x / 28;
            const b = delta.y / 14;
            const tileDelta = d.vec2f((a + b) * 0.5, (b - a) * 0.5);
            const dist = std.length(tileDelta);

            const cameraParams = layout.$.camera;
            const factor = std.smoothstep(9, 13, dist) * cameraParams.fogDesaturation;
            const gray = std.dot(color.rgb, d.vec3f(0.299, 0.587, 0.114));
            const rgb = std.mix(color.rgb, std.mul(d.vec3f(gray), 0.6), factor);

            return d.vec4f(std.add(std.add(rgb, cameraParams.tint.xyz), p.tint), color.a);
        },
    });
}

export const FloorMaterial = paletteMaterial(
    "TalgoniteFloor",
    (world) => world.resource(MapTextures).floor,
    PaletteTextures,
    FloorSource,
);
export const WallMaterial = paletteMaterial(
    "TalgoniteWall",
    (world) => world.resource(MapTextures).wall,
    PaletteTextures,
    WallSource,
);
export const SpriteMaterial = paletteMaterial(
    "TalgoniteSprite",
    (world) => world.resource(SpriteTextures).atlas,
    SpriteTextures,
);

export const EffectParams = d.struct({
    size: d.vec2f,
    uvOrigin: d.vec2u,
    uvSize: d.vec2u,
    tint: d.vec3f,
    opacity: d.f32,
});

export function effectMaterial(name: string) {
    const layout = materialLayout(EffectParams, {
        atlas: { type: "texture" },
    });

    return materialType({
        name,
        layout,
        fragmentInputs: { uv: true },
        depthPass: { prepass: false, shadows: false },
        defaults: {
            size: d.vec2f(1, 1),
            uvOrigin: d.vec2u(0, 0),
            uvSize: d.vec2u(1, 1),
            tint: d.vec3f(0),
            opacity: 1,
        },
        bindings: (world) => {
            const atlas = world.resource(EffectTextures).atlas;
            if (!atlas) throw new Error("talgonite effect atlas is not ready");
            return { atlas };
        },
        vertex: (input) => {
            "use gpu";
            const p = input.parameters;
            const local = d.vec3f(
                input.localPos.x * p.size.x,
                -input.localPos.y * p.size.y,
                0,
            );
            return {
                world: d.vec4f(xformPoint(input.xform, local), 1),
                worldNormal: input.worldNormal,
            };
        },
        fragment: (ctx) => {
            "use gpu";
            const p = ctx.parameters;
            const local = std.min(
                d.vec2u(ctx.uv.x * d.f32(p.uvSize.x), ctx.uv.y * d.f32(p.uvSize.y)),
                d.vec2u(p.uvSize.x - 1, p.uvSize.y - 1),
            );
            const pixel = d.vec2i(
                d.i32(p.uvOrigin.x + local.x),
                d.i32(p.uvOrigin.y + local.y),
            );
            const color = std.textureLoad(layout.$.atlas, pixel, 0);
            if (color.a < 0.01) std.discard();
            return d.vec4f(
                std.add(color.rgb, p.tint),
                color.a * std.clamp(p.opacity, 0, 1),
            );
        },
    });
}

export const EffectMaterial = effectMaterial("TalgoniteEffect");
