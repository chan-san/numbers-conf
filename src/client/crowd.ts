/** 投影画面の背景: チェックインした人のアイコンがふわふわ漂い、発言すると吹き出しが出る */
import type { PublicPlayer } from "../shared/types";
import { avatar, h } from "./common";

interface Floater {
  id: string;
  el: HTMLElement;
  bubble: HTMLElement | null;
  bubbleTimer: number | undefined;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
}

export class Crowd {
  el = h("div", { class: "crowd", "aria-hidden": "true" });
  private items = new Map<string, Floater>();
  private size = 96;
  private running = false;

  set(players: PublicPlayer[]) {
    for (const p of players) if (p.checkedIn) this.add(p, false);
  }

  has(id: string) {
    return this.items.has(id);
  }

  add(p: PublicPlayer, entrance = true) {
    if (this.items.has(p.id)) return;
    const el = h("div", { class: `floater${entrance ? " enter" : ""}` }, avatar(p, this.size), h("span", { class: "floater-name" }, p.name));
    const f: Floater = {
      id: p.id,
      el,
      bubble: null,
      bubbleTimer: undefined,
      x: 5 + Math.random() * 85,
      y: 24 + Math.random() * 58,
      vx: (Math.random() - 0.5) * 0.03,
      vy: (Math.random() - 0.5) * 0.02,
      phase: Math.random() * Math.PI * 2,
    };
    this.items.set(p.id, f);
    this.el.append(el);
    this.resize();
    if (!this.running) {
      this.running = true;
      requestAnimationFrame(this.step);
    }
  }

  /** アイコンから吹き出し */
  say(id: string, content: (string | Node)[], cls = "", ms = 6000) {
    const f = this.items.get(id);
    if (!f) return false;
    f.bubble?.remove();
    clearTimeout(f.bubbleTimer);
    const b = h("div", { class: `bubble ${cls}` }, ...content);
    f.el.append(b);
    f.el.classList.add("talking");
    f.bubble = b;
    f.bubbleTimer = window.setTimeout(() => {
      b.classList.add("out");
      setTimeout(() => b.remove(), 400);
      f.el.classList.remove("talking");
      if (f.bubble === b) f.bubble = null;
    }, ms);
    return true;
  }

  /** ぴょんと跳ねる */
  jump(id: string) {
    const f = this.items.get(id);
    if (!f) return;
    f.el.classList.remove("jump");
    void f.el.offsetWidth;
    f.el.classList.add("jump");
  }

  /** 人数が増えたらアイコンを少しずつ小さく(でも見える大きさは保つ) */
  private resize() {
    const n = this.items.size;
    const size = n < 30 ? 96 : n < 60 ? 84 : n < 100 ? 72 : 60;
    if (size === this.size) return;
    this.size = size;
    this.el.style.setProperty("--size", `${size}px`);
  }

  private step = (t: number) => {
    for (const f of this.items.values()) {
      f.x += f.vx;
      f.y += f.vy;
      if (f.x < 2 || f.x > 92) f.vx *= -1;
      if (f.y < 22 || f.y > 82) f.vy *= -1;
      f.x = Math.max(2, Math.min(92, f.x));
      f.y = Math.max(22, Math.min(82, f.y));
      // 話している人は少しだけ前に
      const bob = Math.sin(t / 900 + f.phase) * 6;
      f.el.style.transform = `translate(${f.x}vw, calc(${f.y}vh + ${bob}px))`;
      f.el.style.zIndex = f.bubble ? "5" : "1";
    }
    requestAnimationFrame(this.step);
  };
}
