import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DataArchive } from "../src/asset/archive";
import { AssetCache } from "../src/asset/cache";
import { findGameInstall } from "../src/asset/install";
import { NodeGameSource } from "../src/asset/node-source";
import { parseEfa } from "../src/asset/formats/efa";
import { parseEpf } from "../src/asset/formats/epf";
import { parseHea, rasterizeHea } from "../src/asset/formats/hea";
import { parseHpf } from "../src/asset/formats/hpf";
import { parseMpf } from "../src/asset/formats/mpf";
import { parseColorTable } from "../src/asset/formats/tables";
import { PaletteTable, parsePalette } from "../src/asset/formats/palette";
import { parseTileset } from "../src/asset/formats/tileset";
import { buildMapData, inferMapDimensions } from "../src/render/map";

const install = findGameInstall();
const suite = install ? describe : describe.skip;

suite("Dark Ages archives", () => {
    const source = new NodeGameSource(install!);
    const cache = new AssetCache(source);

    it("parses the seo archive and its raw tile set", () => {
        const archive = DataArchive.parse(readFileSync(join(install!, "seo.dat")));
        expect(archive.entries.size).toBeGreaterThan(100);
        const tiles = parseTileset(archive.require("TILEA.BMP"));
        expect(tiles).toHaveLength(19415);
        expect(tiles[1]).toHaveLength(56 * 27);
    });

    it("parses palettes, palette tables, and colour tables", async () => {
        const palette = parsePalette(await source.read("seo", "mpt0034.pal"));
        expect(palette).toHaveLength(256 * 4);
        expect([...palette.subarray(0, 12)]).toEqual([0, 0, 0, 255, 0, 255, 255, 255, 167, 167, 167, 255]);

        const table = await cache.paletteTable("seo", "mptpal.tbl");
        expect(table.get(279)).toBe(34);
    });

    it("decompresses and lays out HPF wall strips", async () => {
        const hpf = parseHpf(await source.read("ia", "stc04211.hpf"));
        expect(hpf.width).toBe(28);
        expect(hpf.height).toBe(98);
        expect(hpf.data).toHaveLength(28 * 98);
    });

    it("parses EPF, MPF, EFA and HEA containers", async () => {
        const epf = parseEpf(await source.read("Legend", "item001.epf"));
        expect(epf.frames).toHaveLength(266);
        expect(epf.pixelWidth).toBeGreaterThan(0);

        const mpf = parseMpf(await source.read("hades", "MNS001.MPF"));
        expect(mpf.frames.length).toBeGreaterThan(0);
        expect(mpf.animations.length).toBeGreaterThan(0);

        const efa = parseEfa(await source.read("roh", "efct231.efa"));
        expect(efa.frames.length).toBeGreaterThan(0);
        expect(efa.frames[0]!.data.length).toBe(efa.frames[0]!.width * efa.frames[0]!.height * 4);

        const hea = parseHea(await source.read("seo", "000500.hea"));
        expect(hea.layerCount).toBeGreaterThan(0);
        expect(rasterizeHea(hea)).toHaveLength(hea.scanlineWidth * hea.scanlineCount);
    });

    it("lists the player, creature and item assets used by the unified sprite path", async () => {
        const khanpal = await source.list("khanpal");
        expect(khanpal).toContain("palb.tbl");
        expect(khanpal.some((name) => /^palb\d{3}\.pal$/i.test(name))).toBe(true);

        const khan = await source.list("khan");
        expect(khan.some((name) => /^mm00101\.epf$/i.test(name))).toBe(true);
        expect(khan.some((name) => /^ma00101\.epf$/i.test(name))).toBe(true);

        const table = await cache.paletteTable("khanpal", "palb.tbl");
        expect(table.get(5)).toBe(1);
        expect(table.get(6)).toBe(2);

        const body = parseEpf(await source.read("khan", "mm00101.epf"));
        expect(body.frames[0]!.data.some((value) => value !== 0)).toBe(true);

        const colors = parseColorTable(await source.read("Legend", "color0.tbl"));
        expect(colors.size).toBeGreaterThan(0);
    });

    it("parses effect tables and both effect sheet formats", async () => {
        const text = new TextDecoder().decode(await source.read("roh", "effect.tbl"));
        const lines = text.split(/\r?\n/).filter(Boolean);
        expect(Number(lines[0])).toBeGreaterThan(0);

        const palettes = await cache.paletteTable("roh", "effpal.tbl");
        expect(palettes.get(1)).toBeGreaterThanOrEqual(0);

        const epf = parseEpf(await source.read("roh", "efct001.epf"));
        expect(epf.frames.length).toBeGreaterThan(0);
        expect(epf.frames[0]!.data.some((value) => value !== 0)).toBe(true);

        const efa = parseEfa(await source.read("roh", "efct231.efa"));
        expect(efa.frames.length).toBeGreaterThan(0);
    });

    it("rasterizes the baked HEA light map used by the darkness pass", async () => {
        const hea = parseHea(await source.read("seo", "000500.hea"));
        const pixels = rasterizeHea(hea);
        expect(pixels).toHaveLength(hea.scanlineWidth * hea.scanlineCount);
        expect(pixels.some((value) => value > 0)).toBe(true);
    });

    it("builds map 1 as floors and walls, not per-tile sprites", async () => {
        const meta = (await source.mapMeta(1))!;
        const map = await buildMapData(cache, meta, await source.readMap(1));
        expect(map.counts.floor).toBe(2500);
        expect(map.counts.walls).toBe(897);
        expect(map.counts.blendWalls).toBe(0);
        expect(map.floorAtlas.width).toBe(7168);
        expect(map.wallAtlas.get(4211)?.height).toBe(98);
        expect(map.tiles.find((tile) => tile.id === 4211)?.paletteRow).toBe(1);
        expect(map.tiles.find((tile) => tile.kind === "floor")?.paletteRow).toBe(0);
    });

    it("infers square dimensions without MapInfo", async () => {
        const bytes = await source.readMap(1);
        const tiles = (await cache.tileset("seo", "TILEA.BMP")).length;
        expect(inferMapDimensions(bytes, tiles)).toEqual({ width: 50, height: 50 });
    });
});
