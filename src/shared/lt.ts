/** LTのスライドの出どころを決める(登壇者の準備 > 主催者の差し替え > シード) */
import { LTS } from "../seed/event";
import type { LtEntry, SlideOverride, Talk } from "./types";

export type ResolvedSlide =
  | { kind: "pdf"; key: string; url: string | null; base: string | null; chunks: number; pages: number | null; name: string }
  | { kind: "images"; key: string; base: string; count: number; ext: string }
  | { kind: "embed"; key: string; url: string }
  | { kind: "deck"; key: string; url: string; count: number }
  | null;

export function fromOverride(key: string, o: SlideOverride): ResolvedSlide {
  return o.kind === "pdf"
    ? { kind: "pdf", key: `${key}:${o.upload}`, url: null, base: `/api/slides/${encodeURIComponent(key)}/${o.upload}`, chunks: o.chunks, pages: o.pages ?? null, name: o.name }
    : { kind: "embed", key: `${key}:embed`, url: o.url };
}

export function resolveSlide(g: { lineup: LtEntry[]; talks: Record<string, Talk>; slides: Record<string, SlideOverride> }, index: number): ResolvedSlide {
  const e = g.lineup[index];
  if (!e) return null;
  const talk = e.playerId ? g.talks[e.playerId] : undefined;
  if (talk?.slide && e.playerId) return fromOverride(`p:${e.playerId}`, talk.slide);
  const o = g.slides[e.id];
  if (o) return fromOverride(e.id, o);
  const seed = LTS.find((l) => l.id === e.id)?.slides;
  if (!seed) return null;
  if (seed.type === "pdf") return { kind: "pdf", key: `${e.id}:seed`, url: seed.url, base: null, chunks: 0, pages: null, name: seed.url };
  if (seed.type === "deck") return { kind: "deck", key: `${e.id}:deck`, url: seed.url, count: seed.steps };
  if (seed.type === "images") return { kind: "images", key: `${e.id}:img`, base: seed.base, count: seed.count, ext: seed.ext };
  return { kind: "embed", key: `${e.id}:embed`, url: seed.url };
}

export function slidePagesOf(r: ResolvedSlide): number | null {
  if (!r) return null;
  if (r.kind === "pdf") return r.pages;
  if (r.kind === "images" || r.kind === "deck") return r.count;
  return null;
}

/** Googleスライドの埋め込みか */
export function isGoogleEmbed(url: string): boolean {
  return /^https:\/\/docs\.google\.com\/presentation\/d\//.test(url);
}

/** Googleスライドの埋め込みURLにページ番号を付ける(#slide=N)。ページを変えると表示が切り替わる */
export function googleEmbedAt(url: string, page: number): string {
  // rm=minimal: Googleの操作バーや枠を出さない
  let base = url.split("#")[0];
  if (!/[?&]rm=minimal/.test(base)) base += `${base.includes("?") ? "&" : "?"}rm=minimal`;
  return `${base}#slide=${Math.max(1, Math.floor(page))}`;
}
