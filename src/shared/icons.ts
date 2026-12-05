import { PRESET_ICON_COUNT } from "./types";

/**
 * 選べるプロフィールアイコン。
 * 画像は public/icons/p01.svg 〜 p42.svg。差し替えるときは同じ名前で置くか、
 * 拡張子を変える場合は ICON_EXT を変更する。
 */
export const ICON_EXT = "svg";

export function presetIconPath(id: number): string {
  return `/icons/p${String(id).padStart(2, "0")}.${ICON_EXT}`;
}

export const PRESET_ICON_IDS = Array.from({ length: PRESET_ICON_COUNT }, (_, i) => i + 1);

// ---- 仮アイコン(本番の画像が届くまでのプレースホルダー) ----
const FACES = [
  "🐶", "🐱", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐨", "🐯", "🦁", "🐮", "🐷", "🐸",
  "🐵", "🐔", "🐧", "🐦", "🐤", "🦄", "🐝", "🦋", "🐙", "🦑", "🦀", "🐳", "🐬", "🦖",
  "🐢", "🦔", "🦦", "🦥", "🐲", "👻", "👽", "🤖", "🎃", "😎", "🤠", "🥷", "🧸", "🍙",
];
const GRADS: [string, string][] = [
  ["#ff2bd6", "#ffe600"],
  ["#00e5ff", "#8a5bff"],
  ["#3dff8a", "#00e5ff"],
  ["#ff6a00", "#ff2bd6"],
  ["#ffe600", "#3dff8a"],
  ["#8a5bff", "#ff2bd6"],
  ["#00e5ff", "#3dff8a"],
];

export function placeholderIconSvg(id: number): string {
  const [a, b] = GRADS[(id - 1) % GRADS.length];
  const face = FACES[(id - 1) % FACES.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="128" height="128" fill="url(#g)"/><text x="64" y="70" font-size="76" text-anchor="middle" dominant-baseline="middle">${face}</text></svg>`;
}

export function placeholderIconDataUrl(id: number): string {
  return `data:image/svg+xml,${encodeURIComponent(placeholderIconSvg(id))}`;
}
