import * as d from "typegpu/data";

/** Shared row schema for every indexed-art material. UVs are exact texel coordinates. */
export const PaletteParams = d.struct({
    size: d.vec2f,
    uvOrigin: d.vec2u,
    uvSize: d.vec2u,
    paletteRow: d.u32,
    dyeRow: d.i32,
    flags: d.u32,
    tint: d.vec3f,
});

export const PaletteCameraParams = d.struct({
    tint: d.vec4f,
    fogDesaturation: d.f32,
    xraySize: d.f32,
    _pad: d.vec2f,
});
