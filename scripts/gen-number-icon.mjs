// アイコンがない人のナンバーを、Numbers 書体のグリフで SVG にする: node scripts/gen-number-icon.mjs 5103 910
import { build } from "esbuild";
import { writeFileSync } from "node:fs";
const r = await build({ entryPoints: ["src/client/numfont.ts"], bundle: true, format: "esm", write: false, platform: "node" });
const { textPath } = await import(`data:text/javascript;base64,${Buffer.from(r.outputFiles[0].text).toString("base64")}`);
for (const n of process.argv.slice(2)) {
  const { d, width } = textPath(n);
  const H = 500, S = Math.max(width, H) / 0.74, ox = (S - width) / 2, oy = (S - H) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-ox} ${-oy} ${S} ${S}"><path fill="#000" fill-rule="evenodd" d="${d}"/></svg>`;
  writeFileSync(`public/members/n${n}.svg`, svg);
  console.log(`public/members/n${n}.svg`);
}
