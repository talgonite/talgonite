import { svelte } from "@sveltejs/vite-plugin-svelte";
import { shallot } from "@dylanebert/shallot/vite";
import { gameData } from "./vite/game-data";
import { talgoniteRelay } from "./vite/relay";

export default {
    plugins: [shallot(), svelte(), gameData(), talgoniteRelay()],
};
