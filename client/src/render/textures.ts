import type { World } from "@dylanebert/shallot";
import type { AtlasImage } from "./atlas";

/** Upload a complete CPU atlas once and return its world-owned GPU texture. */
export function createTexture(
    world: World,
    image: AtlasImage,
    format: GPUTextureFormat,
    label: string,
): GPUTexture {
    const device = world.gpu.device;
    const texture = device.createTexture({
        label,
        size: { width: image.width, height: image.height },
        format,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    world.own(texture);
    const bytesPerRow = format === "r8unorm" ? image.width : image.width * 4;
    device.queue.writeTexture(
        { texture },
        image.data,
        { bytesPerRow, rowsPerImage: image.height },
        { width: image.width, height: image.height },
    );
    return texture;
}
