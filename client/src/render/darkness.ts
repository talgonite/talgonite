import tgpu from "typegpu";
import * as d from "typegpu/data";
import * as std from "typegpu/std";
import type { Plugin, Resource, World } from "@dylanebert/shallot";
import {
    CorePipelinePlugin,
    EffectPasses,
    type EffectPass,
    fullscreenVertex,
    TonemappingSystem,
    Views,
} from "@dylanebert/shallot/rendering";
import {
    beginRenderPass,
    draw,
    endRenderPass,
    precompile,
    setRenderBindGroup,
    setRenderPipeline,
} from "@dylanebert/shallot/runtime";
import { Viewports } from "@dylanebert/shallot";
import type { AssetCache } from "../asset/cache";
import { parseHea, rasterizeHea } from "../asset/formats/hea";
import type { MapMeta } from "../asset/source";
import { Camera2D } from "../game/camera";
import { createTexture } from "./textures";

const MAX_LIGHT = 32;

const DarknessSettings = d.struct({
    cameraPos: d.vec2f,
    viewport: d.vec2f,
    zoom: d.f32,
    ambient: d.f32,
    heaOffset: d.vec2f,
    heaSize: d.vec2f,
    color: d.vec4f,
});

const layout = tgpu
    .bindGroupLayout({
        input: { texture: d.texture2d(d.f32), visibility: ["fragment"] },
        hea: { texture: d.texture2d(d.f32), visibility: ["fragment"] },
        heaSampler: { sampler: "filtering", visibility: ["fragment"] },
        settings: { uniform: DarknessSettings, visibility: ["fragment"] },
    })
    .$idx(0);

const fragment = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })((input) => {
    "use gpu";
    const settings = layout.$.settings;
    const screen = std.mul(input.uv, settings.viewport);
    const world = std.add(
        std.add(
            std.div(std.sub(screen, std.mul(settings.viewport, 0.5)), settings.zoom),
            settings.cameraPos,
        ),
        d.vec2f(0, 14),
    );
    const texel = std.add(world, settings.heaOffset);
    const size = settings.heaSize;
    const uv = std.div(std.add(texel, d.vec2f(0.5)), size);
    const sampled =
        std.textureSampleBaseClampToEdge(layout.$.hea, layout.$.heaSampler, uv).r * 255;
    const inBounds =
        texel.x >= 0 &&
        texel.y >= 0 &&
        texel.x < size.x &&
        texel.y < size.y;
    const light = std.max(settings.ambient, std.select(d.f32(0), sampled, inBounds));
    const darkness = std.clamp(1 - light / MAX_LIGHT, 0, 1);
    const coord = std.min(
        d.vec2i(screen),
        d.vec2i(settings.viewport.x - 1, settings.viewport.y - 1),
    );
    const scene = std.textureLoad(layout.$.input, coord, 0);
    return d.vec4f(std.mix(scene.rgb, settings.color.rgb, darkness), scene.a);
});

interface DarknessState {
    pipeline: GPURenderPipeline | null;
    rawLayout: GPUBindGroupLayout | null;
    sampler: GPUSampler | null;
    buffer: GPUBuffer | null;
    bytes: Float32Array;
    heaView: GPUTextureView | null;
    heaTexture: GPUTexture | null;
    heaSize: [number, number];
    heaOffset: [number, number];
    ambient: number;
    groups: WeakMap<GPUTextureView, GPUBindGroup>;
    pass: GPURenderPassDescriptor;
}

export const Darkness: Resource<DarknessState> = {
    create: () => ({
        pipeline: null,
        rawLayout: null,
        sampler: null,
        buffer: null,
        bytes: new Float32Array(16),
        heaView: null,
        heaTexture: null,
        heaSize: [1, 1],
        heaOffset: [0, 0],
        ambient: 0,
        groups: new WeakMap(),
        pass: {
            label: "talgonite-darkness",
            colorAttachments: [{ view: null!, loadOp: "clear", storeOp: "store" }],
        },
    }),
};

const effect: EffectPass = (world, _eid, _view, input, output) => {
    const state = world.resource(Darkness);
    const pipeline = state.pipeline;
    const rawLayout = state.rawLayout;
    const sampler = state.sampler;
    const buffer = state.buffer;
    const heaView = state.heaView;
    if (!pipeline || !rawLayout || !sampler || !buffer || !heaView) return;
    let group = state.groups.get(input);
    if (!group) {
        group = world.gpu.device.createBindGroup({
            layout: rawLayout,
            entries: [
                { binding: 0, resource: input },
                { binding: 1, resource: heaView },
                { binding: 2, resource: sampler },
                { binding: 3, resource: { buffer } },
            ],
        });
        state.groups.set(input, group);
    }
    (state.pass.colorAttachments as GPURenderPassColorAttachment[])[0]!.view = output;
    const pass = beginRenderPass(world.frameEncoder()!, state.pass);
    setRenderPipeline(pass, pipeline);
    setRenderBindGroup(pass, 0, group);
    draw(pass, 3);
    endRenderPass(pass);
};

export async function loadDarkness(
    world: World,
    cache: AssetCache,
    mapId: number,
    meta: MapMeta,
): Promise<boolean> {
    const state = world.resource(Darkness);
    state.heaView = null;
    state.groups = new WeakMap();
    try {
        const hea = parseHea(await cache.read("seo", `${String(mapId).padStart(6, "0")}.hea`));
        const image = rasterizeHea(hea);
        state.heaTexture?.destroy();
        const texture = createTexture(
            world,
            { width: hea.scanlineWidth, height: hea.scanlineCount, data: image },
            "r8unorm",
            "talgonite-hea",
        );
        state.heaTexture = texture;
        state.heaView = texture.createView();
        state.heaSize = [hea.scanlineWidth, hea.scanlineCount];
        state.heaOffset = [(meta.height - 1) * 28 + 640 + 28, 0];
        state.ambient = 6;
        return true;
    } catch {
        return false;
    }
}

export const DarknessSystem = {
    name: "talgonite-darkness",
    group: "draw" as const,
    before: [TonemappingSystem],
    update(world: World) {
        const state = world.resource(Darkness);
        const camera = world.resource(Camera2D);
        const eid = camera.entity;
        const effects = world.resource(EffectPasses);
        if (!state.heaView || !state.pipeline || !state.buffer) {
            for (const stack of effects.values()) {
                const index = stack.before.indexOf(effect);
                if (index >= 0) stack.before.splice(index, 1);
            }
            return;
        }

        const view = world.resource(Views).get(eid);
        const viewport = world.resource(Viewports).get(0);
        if (!view || !viewport || viewport.cssHeight <= 0) return;

        const b = state.bytes;
        b[0] = camera.x;
        b[1] = camera.y;
        b[2] = view.width;
        b[3] = view.height;
        b[4] = camera.zoom * (view.height / viewport.cssHeight);
        b[5] = state.ambient;
        b[6] = state.heaOffset[0];
        b[7] = state.heaOffset[1];
        b[8] = state.heaSize[0];
        b[9] = state.heaSize[1];
        b[12] = 0;
        b[13] = 0;
        b[14] = 0;
        b[15] = 1;
        world.gpu.device.queue.writeBuffer(state.buffer, 0, b);

        let stack = effects.get(eid);
        if (!stack) {
            stack = { before: [], after: [] };
            effects.set(eid, stack);
        }
        if (!stack.before.includes(effect)) stack.before.push(effect);
    },
};

export const DarknessPlugin: Plugin = {
    name: "TalgoniteDarkness",
    gpu: {},
    dependencies: [CorePipelinePlugin],
    systems: [DarknessSystem],
    warm(world) {
        const state = world.resource(Darkness);
        const device = world.gpu.device;
        state.pipeline = world.gpu.root.unwrap(
            world.gpu.root.createRenderPipeline({
                vertex: fullscreenVertex,
                fragment,
                targets: { format: "rgba16float" },
            }),
        );
        state.rawLayout = world.gpu.root.unwrap(layout);
        state.sampler = device.createSampler({
            label: "talgonite-hea-sampler",
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
            magFilter: "linear",
            minFilter: "linear",
        });
        state.buffer = device.createBuffer({
            label: "talgonite-darkness-settings",
            size: 64,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        world.own(state.buffer);
        precompile(world, "talgonite-darkness", () => [state.pipeline!]);
    },
    dispose(world) {
        const state = world.resource(Darkness);
        const effects = world.resource(EffectPasses);
        for (const stack of effects.values()) {
            const index = stack.before.indexOf(effect);
            if (index >= 0) stack.before.splice(index, 1);
        }
        state.pipeline = null;
        state.rawLayout = null;
        state.sampler = null;
        state.buffer = null;
        state.heaView = null;
    },
};
