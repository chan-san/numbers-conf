// 仮のプロフィールアイコン(public/icons/p01.svg〜)を生成する。本番の画像に差し替えたら不要。
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
const r = await build({ entryPoints: ["src/shared/icons.ts"], bundle: true, format: "esm", write: false, platform: "node" });
const mod = await import(`data:text/javascript;base64,${Buffer.from(r.outputFiles[0].text).toString("base64")}`);
mkdirSync("public/icons", { recursive: true });
for (const id of mod.PRESET_ICON_IDS) writeFileSync(`public/icons/p${String(id).padStart(2, "0")}.svg`, mod.placeholderIconSvg(id));
console.log(`wrote ${mod.PRESET_ICON_IDS.length} icons`);
