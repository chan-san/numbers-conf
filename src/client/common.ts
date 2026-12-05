import type { ClientMessage, PublicPlayer, ServerMessage } from "../shared/types";
import { presetIconPath } from "../shared/icons";

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`element not found: ${sel}`);
  return el;
};

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c != null) el.append(c);
  return el;
}

/** デモ版などから差し替えられる設定 */
export const overrides =
  (globalThis as { __BINGO__?: { roomId?: string; hostKey?: string; joinUrl?: string; presetIcon?: (id: number) => string } }).__BINGO__ ?? {};

export function presetIconUrl(id: number): string {
  return overrides.presetIcon ? overrides.presetIcon(id) : presetIconPath(id);
}

export function roomIdFromPath(): string {
  if (overrides.roomId) return overrides.roomId;
  return location.pathname.split("/").filter(Boolean)[1] ?? "";
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { token?: string; json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.json);
  }
  const res = await fetch(path, { ...init, headers, body });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `エラーが発生しました (${res.status})`);
  return data as T;
}

export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

const AVATAR_COLORS = ["#f97316", "#ef4444", "#eab308", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899"];

/** アイコン要素。画像が読めなければ頭文字アイコンにフォールバック */
function seedOf(name: string, salt: number): number {
  let x = 2166136261 ^ salt;
  for (const ch of name) x = Math.imul(x ^ ch.codePointAt(0)!, 16777619);
  return x >>> 0;
}

/** 時計に合わせたアニメーションの開始位置(作り直しても途中から続く) */
function phaseDelay(name: string, dur: number, salt: number): string {
  const offset = (seedOf(name, salt) % 10000) / 10000 * dur;
  const t = (Date.now() / 1000 + offset) % dur;
  return `${(-t).toFixed(2)}s`;
}

export function avatar(p: (Pick<PublicPlayer, "name" | "icon"> & { photo?: string | null }) | null, size = 40, opts: { flip?: "auto" | "once" | "none" } = {}): HTMLElement {
  const name = p?.name ?? "?";
  const wrap = h("span", { class: "avatar" });
  wrap.style.width = wrap.style.height = `${size}px`;
  wrap.style.fontSize = `${Math.round(size * 0.45)}px`;
  const fallback = () => {
    wrap.replaceChildren([...name][0] ?? "?");
    wrap.classList.remove("member", "flip");
    let hash = 0;
    for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) | 0;
    wrap.style.background = AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  };
  if (!p?.icon) {
    fallback();
    return wrap;
  }
  const member = p.icon.startsWith("/members/");
  const img = (src: string, cls = "") => {
    const i = h("img", { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer", class: cls });
    return i;
  };
  // メンバーのアイコン(透明の文字)はキラキラ背景にのせる。キラッと光るタイミングは人ごとにずらす
  if (member) {
    wrap.classList.add("member");
    wrap.style.setProperty("--shine-delay", phaseDelay(name, 5, 1));
  }
  // ナンバーと写真がある人は、ときどき裏返って写真を見せる
  const flip = opts.flip ?? "auto";
  if (member && p.photo && flip !== "none") {
    wrap.classList.add("flip", flip === "once" ? "flip-once" : "flip-auto");
    if (flip === "auto") {
      // 間隔とタイミングは名前から決める: 画面が描き直されても同じ人は同じ調子で回り続ける
      const dur = 9 + (seedOf(name, 2) % 900) / 100;
      wrap.style.setProperty("--flip-dur", `${dur.toFixed(2)}s`);
      wrap.style.setProperty("--flip-delay", phaseDelay(name, dur, 3));
    }
    const front = h("span", { class: "face front" }, img(p.icon));
    const backImg = img(p.photo);
    backImg.onerror = () => {
      wrap.classList.remove("flip", "flip-auto", "flip-once");
      back.remove();
    };
    const back = h("span", { class: "face back" }, backImg);
    wrap.append(h("span", { class: "flip-inner" }, front, back));
    return wrap;
  }
  const i = img(p.icon);
  i.onerror = fallback;
  wrap.append(i);
  return wrap;
}

export interface Socket {
  send(msg: ClientMessage): boolean;
}

/**
 * 自動再接続つき WebSocket。
 * - 切れたら少しずつ間隔をあけて再接続
 * - 25秒ごとに ping、60秒なにも届かなければ死んだとみなして張り直す
 * - スマホでアプリ/タブに戻ってきたら即座に確認して張り直す
 * 再接続のたびにサーバーから snapshot が届くので、画面は最新状態に戻る
 */
export function connect(url: string, onMessage: (msg: ServerMessage) => void, onStatus: (connected: boolean) => void): Socket {
  let ws: WebSocket | null = null;
  let retry = 0;
  let retryTimer: number | undefined;
  let lastSeen = Date.now();

  const open = () => {
    clearTimeout(retryTimer);
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const sock = new WebSocket(`${proto}//${location.host}${url}`);
    ws = sock;
    sock.onopen = () => {
      retry = 0;
      lastSeen = Date.now();
      onStatus(true);
    };
    sock.onmessage = (ev) => {
      lastSeen = Date.now();
      try {
        const msg = JSON.parse(ev.data) as ServerMessage;
        if (msg.type !== "pong") onMessage(msg);
      } catch {
        /* ignore */
      }
    };
    sock.onclose = () => {
      if (ws !== sock) return; // 張り直し済み
      onStatus(false);
      const delay = Math.min(500 * 2 ** retry, 10000);
      retry++;
      retryTimer = window.setTimeout(open, delay);
    };
  };

  /** いまの接続を捨てて張り直す */
  const reopen = () => {
    const old = ws;
    ws = null;
    try {
      old?.close();
    } catch {
      /* ignore */
    }
    onStatus(false);
    retry = 0;
    open();
  };

  const ping = () => {
    if (ws?.readyState === WebSocket.OPEN) ws.send('{"type":"ping"}');
  };

  window.setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (ws?.readyState === WebSocket.OPEN && Date.now() - lastSeen > 60000) return reopen();
    ping();
  }, 25000);

  const check = () => {
    if (document.visibilityState !== "visible") return;
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) return reopen();
    // 開いているように見えても、裏で切れていることがある: ping して 4秒返事がなければ張り直す
    const before = lastSeen;
    ping();
    window.setTimeout(() => {
      if (lastSeen === before) reopen();
    }, 4000);
  };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  window.addEventListener("online", reopen);

  open();

  return {
    send(msg) {
      if (ws?.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(msg));
      return true;
    },
  };
}

/** 画面上をふわっと飛ぶスタンプ */
export function floatStamp(layer: HTMLElement, stamp: string, p: PublicPlayer | undefined, max = 40): void {
  // 大量に来ても重くならないよう、同時に浮かべる数に上限
  if (layer.childElementCount >= max) return;
  const el = h("div", { class: "float-stamp" }, h("span", { class: "float-emoji" }, stamp));
  if (p) el.prepend(avatar(p, 24));
  el.style.left = `${10 + Math.random() * 75}%`;
  el.style.animationDuration = `${2.6 + Math.random() * 1.2}s`;
  layer.append(el);
  el.addEventListener("animationend", () => el.remove());
}

export function timeLabel(at: number): string {
  const d = new Date(at);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const BURST_COLORS = ["#ff2bd6", "#ffe600", "#3dff8a", "#00e5ff", "#8a5bff", "#ff6a00", "#ffffff"];

/** 要素の位置からキラキラを弾けさせる(タップのごほうび) */
export function burst(target: Element, count = 14): void {
  const rect = target.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  for (let i = 0; i < count; i++) {
    const p = document.createElement("span");
    const star = Math.random() < 0.45;
    p.className = star ? "spark star" : "spark";
    if (star) p.textContent = Math.random() < 0.5 ? "✦" : "★";
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
    const dist = 40 + Math.random() * 70;
    p.style.left = `${cx}px`;
    p.style.top = `${cy}px`;
    p.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
    p.style.setProperty("--dy", `${Math.sin(angle) * dist}px`);
    p.style.setProperty("--c", BURST_COLORS[i % BURST_COLORS.length]);
    p.style.setProperty("--rot", `${Math.random() * 360}deg`);
    document.body.append(p);
    p.addEventListener("animationend", () => p.remove());
  }
}

export function buzz(pattern: number | number[] = 12): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* iOS などは未対応 */
  }
}

/** 流れるテロップ */
export function ticker(text: string): HTMLElement {
  const unit = `${text}　✦　`;
  const track = h("div", { class: "ticker-track" }, unit.repeat(8));
  return h("div", { class: "ticker", "aria-hidden": "true" }, track, track.cloneNode(true));
}

/** 景品の画像(なければ絵文字) */
export function prizeIcon(z: { emoji: string; image?: string; name: string }, cls = "prize-emoji"): HTMLElement {
  const el = h("span", { class: cls });
  if (z.image) {
    const img = h("img", { src: z.image, alt: "", loading: "lazy" });
    img.onerror = () => img.replaceWith(z.emoji);
    el.append(img);
    el.classList.add("has-img");
  } else el.textContent = z.emoji;
  return el;
}

type GalleryPrize = { id: string; name: string; emoji: string; image?: string; tier?: string; note?: string; total: number; remaining: number };

/** 景品の一覧 → タップで大きく(◀ ▶ / スワイプで切り替え) */
export function openPrizeGallery(prizes: GalleryPrize[], start: number | null = null, opts: { pref?: string | null; onPick?: (id: string) => void } = {}) {
  const box = h("div", { class: "pg-inner" });
  const root = h("div", { class: "pg", role: "dialog", "aria-label": "ビンゴ景品" }, box);
  const close = () => {
    root.classList.add("out");
    document.removeEventListener("keydown", onKey);
    setTimeout(() => root.remove(), 250);
  };
  let cur: number | null = start;
  const left = (z: GalleryPrize) => (z.remaining <= 0 ? "なくなりました" : `のこり ${z.remaining} / ${z.total}`);
  const tier = (z: GalleryPrize) => (z.tier ? h("span", { class: `prize-tier t-${z.tier}` }, z.tier) : "");
  const render = () => {
    if (cur === null) {
      const x = h("button", { type: "button", class: "pg-close", "aria-label": "閉じる" }, "×");
      x.addEventListener("click", close);
      const total = prizes.reduce((n, z) => n + z.total, 0);
      box.replaceChildren(
        x,
        h("h2", { class: "pg-title holo-text" }, "BINGO 景品"),
        h("p", { class: "pg-sub" }, `全${total}個・早い者勝ち！タップで大きく見られます`),
        h(
          "div",
          { class: "pg-grid" },
          ...prizes.map((z, i) => {
            const b = h("button", { type: "button", class: `pg-item${z.remaining <= 0 ? " soldout" : ""}${opts.pref === z.id ? " pref" : ""}` }, prizeIcon(z, "pg-img"), tier(z), h("b", {}, z.name), h("small", {}, left(z)));
            b.addEventListener("click", () => {
              cur = i;
              render();
            });
            return b;
          }),
        ),
      );
    } else {
      const z = prizes[cur];
      const back = h("button", { type: "button", class: "pg-close pg-back", "aria-label": "一覧へ" }, "≡");
      back.addEventListener("click", () => {
        cur = null;
        render();
      });
      const prev = h("button", { type: "button", class: "pg-nav", "aria-label": "前" }, "◀");
      const next = h("button", { type: "button", class: "pg-nav", "aria-label": "次" }, "▶");
      prev.addEventListener("click", () => go(-1));
      next.addEventListener("click", () => go(1));
      const pick = opts.onPick && z.remaining > 0 ? h("button", { type: "button", class: `btn ${opts.pref === z.id ? "btn-sub" : "btn-primary"} pg-pick` }, opts.pref === z.id ? "✓ 狙い中" : "🎯 これを狙う") : null;
      pick?.addEventListener("click", () => {
        opts.onPick!(z.id);
        opts.pref = opts.pref === z.id ? null : z.id;
        render();
      });
      box.replaceChildren(
        back,
        h("div", { class: "pg-big" }, prev, prizeIcon(z, "pg-bigimg"), next),
        h("div", { class: "pg-info" }, tier(z), h("h2", {}, z.name), z.note ? h("p", { class: "pg-note" }, z.note) : "", h("p", { class: "pg-left" }, left(z)), pick ?? ""),
        h("p", { class: "pg-count" }, `${cur + 1} / ${prizes.length}`),
      );
    }
  };
  const go = (d: number) => {
    if (cur === null) return;
    cur = (cur + d + prizes.length) % prizes.length;
    render();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
    if (e.key === "ArrowRight") go(1);
    if (e.key === "ArrowLeft") go(-1);
  };
  document.addEventListener("keydown", onKey);
  let sx = 0;
  root.addEventListener("touchstart", (e) => (sx = e.touches[0].clientX), { passive: true });
  root.addEventListener("touchend", (e) => {
    const dx = e.changedTouches[0].clientX - sx;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
  });
  root.addEventListener("click", (e) => {
    if (e.target === root) close();
  });
  render();
  document.body.append(root);
}
