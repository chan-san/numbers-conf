// サーバー不要のデモ版を1枚のHTMLにまとめる: node scripts/build-demo.mjs [出力先]
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const out = process.argv[2] ?? "dist/demo.html";
const js = await build({ entryPoints: ["src/demo/demo.ts"], bundle: true, minify: true, format: "iife", target: "es2020", write: false });
const css = readFileSync("public/style.css", "utf8");
const demoCss = `
:root { color-scheme: dark; }
.demo-host .from-player, .demo-player .from-host { display: none !important; }
#player-view { max-width: 520px; margin: 0 auto; padding: 16px; }
.demo-switch { position: fixed; z-index: 60; top: calc(8px + env(safe-area-inset-top, 0px)); right: max(10px, env(safe-area-inset-right, 0px));
  display: flex; gap: 4px; padding: 4px; border-radius: 999px; background: #000; border: 2px solid #fff; box-shadow: 0 4px 0 var(--pink); }
.demo-switch button { font-family: var(--display); font-size: 12px; border: 0; border-radius: 999px; padding: 6px 12px; background: transparent; color: #fff; cursor: pointer; }
.demo-switch button[aria-pressed="true"] { background: var(--yellow); color: #000; }
.demo-switch .demo-start { background: var(--pink); color: #fff; animation: nudge 1.6s ease-in-out infinite; }
.demo-switch button:focus-visible { outline: 3px solid var(--cyan); outline-offset: 2px; }
#player-view:not([hidden]) ~ `;
const html = `<title>Numbers Bingo</title>
<meta name="theme-color" content="#0b0614">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Dela+Gothic+One&display=swap">
<style>
${css}
${demoCss}
</style>
<nav class="demo-switch" aria-label="表示切り替え">
  <button type="button" data-mode="player" aria-pressed="true">📱 参加者</button>
  <button type="button" data-mode="host" aria-pressed="false">🖥 主催者</button>
  <button type="button" id="demo-start" class="demo-start">▶ START</button>
</nav>
<div id="player-view"><div class="panel center"><p class="hint">読み込み中…</p></div></div>
<div id="host-view" hidden></div>
<script>${js.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`wrote ${out} (${(html.length / 1024).toFixed(1)} KB)`);
