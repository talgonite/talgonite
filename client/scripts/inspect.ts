import { readdirSync } from "node:fs";
import { findGameInstall } from "../src/asset/install";
import { NodeGameSource } from "../src/asset/node-source";
import { parseEpf } from "../src/asset/formats/epf";
import { parseMpf } from "../src/asset/formats/mpf";
import { PaletteTable, parsePalette } from "../src/asset/formats/palette";
import { parseTileset } from "../src/asset/formats/tileset";
import { parseHpf } from "../src/asset/formats/hpf";

const dir = findGameInstall(process.argv[2]);
if (!dir) {
    console.error("No Dark Ages install. Pass a directory or set TALGONITE_DA_DIR in client/.env.");
    process.exit(1);
}
const source = new NodeGameSource(dir);
console.log(`install: ${dir}`);

const command = process.argv[3] ?? "summary";
if (command === "summary") {
    const archives = readdirSync(dir).filter((name) => name.toLowerCase().endsWith(".dat"));
    console.log(`archives: ${archives.join(", ")}`);
    const seo = await source.read("seo", "TILEA.BMP");
    console.log(`TILEA.BMP: ${parseTileset(seo).length} tiles`);
    const floors = PaletteTable.parse(await source.read("seo", "mptpal.tbl"));
    console.log(`mptpal.tbl: tile 2 -> palette ${floors.get(2)}, tile 15815 -> ${floors.get(15815)}`);
    const walls = PaletteTable.parse(await source.read("ia", "stcpal.tbl"));
    console.log(`stcpal.tbl: wall 4211 -> palette ${walls.get(4211)}`);
    const palette = parsePalette(await source.read("seo", "mpt0000.pal"));
    console.log(`mpt0000.pal: first colour ${palette[0]},${palette[1]},${palette[2]}`);
    const wall = parseHpf(await source.read("ia", "stc04211.hpf"));
    console.log(`stc04211.hpf: ${wall.width}x${wall.height}`);
    const epf = parseEpf(await source.read("Legend", "item001.epf"));
    console.log(`item001.epf: ${epf.frames.length} frames, ${epf.pixelWidth}x${epf.pixelHeight}`);
    const mpf = parseMpf(await source.read("hades", "MNS001.MPF"));
    console.log(
        `MNS001.MPF: ${mpf.frames.length} frames, palette ${mpf.paletteNumber}, ${mpf.animations.length} animations`,
    );
} else {
    const [archive, entry] = command.split("/");
    if (!archive || !entry) throw new Error("usage: inspect <archive>/<entry>");
    const bytes = await source.read(archive, entry);
    console.log(`${archive}/${entry}: ${bytes.length} bytes`);
    if (entry.toLowerCase().endsWith(".pal")) console.log(parsePalette(bytes));
    if (entry.toLowerCase().endsWith(".epf")) console.log(parseEpf(bytes));
    if (entry.toLowerCase().endsWith(".mpf")) console.log(parseMpf(bytes));
    if (entry.toLowerCase().endsWith(".hpf")) console.log(parseHpf(bytes));
    if (entry.toLowerCase().endsWith(".bmp")) console.log(`${parseTileset(bytes).length} tiles`);
}
