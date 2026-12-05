/** 演出まわり: 数字ルーレット、全画面オーバーレイ、紙吹雪、アオリのバナー */
import type { Tone } from "../shared/types";
import { buzz, h } from "./common";
import { colorNumber, glyph } from "./numfont";

export const LETTERS = ["B", "I", "N", "G", "O"] as const;
export const letterOf = (n: number) => LETTERS[Math.min(4, Math.floor((n - 1) / 15))];

/** 数字表示(ルーレットで回してから止まる) */
export class NumberDisplay {
  el = h("div", { class: "now-number" });
  private timer: number | undefined;

  set(n: number | null, holo = true) {
    clearInterval(this.timer);
    this.el.replaceChildren(...(n === null ? [h("span", { class: "now-empty" }, "--")] : this.render(n, holo)));
  }

  roll(n: number, onLand?: () => void, duration = 1400) {
    clearInterval(this.timer);
    const start = performance.now();
    this.el.classList.add("rolling");
    this.timer = window.setInterval(() => {
      if (performance.now() - start >= duration) {
        clearInterval(this.timer);
        this.el.classList.remove("rolling");
        this.set(n);
        this.el.classList.remove("land");
        void this.el.offsetWidth;
        this.el.classList.add("land");
        onLand?.();
        return;
      }
      const r = 1 + Math.floor(Math.random() * 75);
      this.el.replaceChildren(...this.render(r, false));
    }, 70);
  }

  private render(n: number, holo: boolean): HTMLElement[] {
    const letter = glyph(letterOf(n), `now-letter holo`);
    const num = holo ? glyph(String(n), "now-digits holo") : colorNumber(n, "now-digits");
    return [letter, num];
  }
}

/** 全画面の演出(REACH / BINGO など) */
export function overlay(kind: "reach" | "bingo" | "start" | "get", content: (string | Node)[], ms = 2200, cls = ""): HTMLElement {
  const el = h("div", { class: `overlay overlay-${kind} ${cls}`, role: "status" }, h("div", { class: "overlay-inner" }, ...content));
  document.body.append(el);
  if (kind === "bingo" || kind === "get") confetti(kind === "bingo" ? 140 : 80);
  buzz(kind === "reach" ? [60, 40, 60, 40, 120] : kind === "bingo" ? [100, 50, 100, 50, 300] : 30);
  if (ms > 0) setTimeout(() => close(el), ms);
  return el;
}

export function close(el: HTMLElement) {
  el.classList.add("out");
  setTimeout(() => el.remove(), 400);
}

/** 文字を書体で大きく出す */
export const bigWord = (word: string, cls = "") => h("div", { class: `big-word ${cls}` }, glyphWord(word));

function glyphWord(word: string): HTMLElement {
  // 書体にある文字(数字と BINGO)はグリフ、それ以外は見出し用フォント
  if (/^[0-9BINGO]+$/.test(word)) return h("span", { class: "glyph-word" }, ...[...word].map((c) => glyph(c, "holo")));
  return h("span", { class: "display-word holo-text" }, word);
}

const CONFETTI_COLORS = ["#ff2bd6", "#ffe600", "#3dff8a", "#00e5ff", "#8a5bff", "#ff6a00", "#ffffff"];

export function confetti(count = 100) {
  const layer = h("div", { class: "confetti", "aria-hidden": "true" });
  for (let i = 0; i < count; i++) {
    const c = h("i");
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    c.style.animationDelay = `${Math.random() * 0.8}s`;
    c.style.animationDuration = `${2.2 + Math.random() * 1.8}s`;
    c.style.setProperty("--sway", `${(Math.random() - 0.5) * 160}px`);
    c.style.setProperty("--spin", `${360 + Math.random() * 720}deg`);
    if (i % 3 === 0) c.classList.add("strip");
    layer.append(c);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 5000);
}

/** アオリ文句を順番に出すバナー */
export class Hype {
  el = h("div", { class: "hype", "aria-live": "polite" });
  private queue: { text: string; tone: Tone }[] = [];
  private busy = false;

  push(text: string, tone: Tone = "info") {
    this.queue.push({ text, tone });
    if (!this.busy) this.next();
  }

  private next() {
    const it = this.queue.shift();
    if (!it) {
      this.busy = false;
      return;
    }
    this.busy = true;
    const b = h("div", { class: `hype-item tone-${it.tone}` }, it.text);
    this.el.append(b);
    setTimeout(() => {
      b.classList.add("out");
      setTimeout(() => b.remove(), 350);
      this.next();
    }, it.tone === "fire" ? 2300 : 1700);
  }
}

/** サーバー時刻とのずれを吸収した残り時間 */
export class Clock {
  private offset = 0;
  sync(serverNow: number) {
    this.offset = serverNow - Date.now();
  }
  now() {
    return Date.now() + this.offset;
  }
}

/** 次の抽選までのバー */
export function countdownBar(): { el: HTMLElement; update(next: number | null, interval: number, now: number): void } {
  const fill = h("div", { class: "cd-fill" });
  const el = h("div", { class: "cd" }, fill);
  return {
    el,
    update(next, interval, now) {
      if (next === null) {
        el.classList.add("idle");
        fill.style.transform = "scaleX(0)";
        return;
      }
      el.classList.remove("idle");
      const left = Math.max(0, next - now);
      fill.style.transform = `scaleX(${Math.min(1, left / interval)})`;
    },
  };
}
