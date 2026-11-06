import { NodeGameSource } from "../src/asset/node-source";
import { AssetCache } from "../src/asset/cache";
import { buildMapData } from "../src/render/map";

async function main() {
    const id = Number(process.argv[2] ?? 1);
    const source = NodeGameSource.auto();
    const meta = (await source.mapMeta(id)) ?? { id, width: 50, height: 50 };
    const bytes = await source.readMap(id);
    const started = performance.now();
    const map = await buildMapData(new AssetCache(source), meta, bytes);
    console.log(`built in ${(performance.now() - started).toFixed(0)} ms`);
    console.log("counts", map.counts, "tiles", map.tiles.length);
    console.log(
        "atlas",
        map.floorAtlas.width,
        map.floorAtlas.height,
        "wall",
        map.wallAtlas.image.width,
        map.wallAtlas.image.height,
    );
    console.log("palette rows", map.paletteAtlas.rowCount);
    console.log("animations", map.animations.length, "frames", map.animations.map((a) => a.frames.length));
    console.log("floor sample", map.tiles.find((t) => t.kind === "floor"));
    console.log("wall sample", map.tiles.find((t) => t.kind === "wall"));
}

await main();
