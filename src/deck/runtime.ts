/** HTML デッキの進行(ステップ送り・#N 同期・拡大縮小・自動更新) */
import { h } from "../client/common";
import { glyph, numbersLogo } from "../client/numfont";
import { startAutoUpdate } from "../client/autoupdate";

/** say: スライド内の各ステップで字幕に出す台本(steps+1 個)。あると自動で読み上げ(文字だけ)て進む */
export type Slide = { id: string; steps: number; build: (el: HTMLElement) => void; say?: string[] };

export function runDeck(SLIDES: Slide[]) {
  // ---------------- 進行 ----------------
  const stage = h("div", { class: "stage" });
  const logo = h("div", { class: "nlogo" }, numbersLogo("logo-w"));
  const bg = h("div", { class: "bg" }, ...Array.from({ length: 10 }, (_, i) => {
    const d = glyph(String(i), "bgd");
    d.style.setProperty("--i", String(i));
    return d;
  }));
  stage.append(bg, logo);
  const slideEls = SLIDES.map((s) => {
    const el = h("section", { class: `slide s-${s.id}` });
    s.build(el);
    stage.append(el);
    return el;
  });
  const counter = h("div", { class: "counter" });
  // ---- 自動読み上げ(字幕) ----
  const auto = SLIDES.some((s) => s.say?.length);
  const caption = h("div", { class: "caption" });
  if (auto) stage.append(caption);
  let typing: number | undefined;
  let advance: number | undefined;
  /** 字幕を1文字ずつ出し、読み終わって少し待ったら次のステップへ */
  function speak(text: string, n: number) {
    clearInterval(typing);
    clearTimeout(advance);
    caption.replaceChildren();
    caption.classList.toggle("on", !!text);
    const chars = [...text];
    let i = 0;
    const line = h("p", {});
    caption.append(line);
    const CPS = 5; // 1秒に出す文字数
    typing = window.setInterval(() => {
      i++;
      line.textContent = chars.slice(0, i).join("");
      if (i >= chars.length) clearInterval(typing);
    }, 1000 / CPS);
    if (n >= STEPS.length - 1) return;
    const hold = Math.max(3500, (chars.length / CPS) * 1000 + 3000);
    advance = window.setTimeout(() => {
      location.hash = String(n + 2);
    }, hold);
  }
  stage.append(counter);
  document.body.append(stage);

  /** 全体のステップ一覧: [スライド番号, スライド内ステップ] */
  const STEPS: [number, number][] = SLIDES.flatMap((s, i) => Array.from({ length: s.steps + 1 }, (_, k) => [i, k] as [number, number]));
  (window as unknown as { DECK_STEPS: number }).DECK_STEPS = STEPS.length;

  let cur = -1;
  function go(n: number) {
    n = Math.max(0, Math.min(STEPS.length - 1, n));
    const prev = cur;
    cur = n;
    const [si, k] = STEPS[n];
    const back = prev > n;
    slideEls.forEach((el, i) => {
      el.classList.toggle("on", i === si);
      el.classList.toggle("past", i < si);
      el.classList.toggle("future", i > si);
      if (i === si) {
        el.querySelectorAll<HTMLElement>(".it").forEach((e) => e.classList.toggle("in", Number(e.dataset.s) <= k));
      } else if (!back || i !== STEPS[prev]?.[0]) {
        // 前後のスライドは要素をいったん隠しておく(戻ってきたときにまた順に出る)
        el.querySelectorAll<HTMLElement>(".it").forEach((e) => e.classList.remove("in"));
      }
    });
    stage.dataset.slide = SLIDES[si].id;
    counter.textContent = `${n + 1} / ${STEPS.length}`;
    if (auto) speak(SLIDES[si].say?.[k] ?? "", n);
  }

  const fromHash = () => {
    const m = location.hash.match(/(\d+)/);
    return m ? Number(m[1]) - 1 : 0;
  };
  window.addEventListener("hashchange", () => go(fromHash()));

  // 単体で開いたとき用の操作(埋め込み時はアプリが #N を変える)
  const embedded = window.self !== window.top;
  document.body.classList.toggle("embedded", embedded);
  if (!embedded) {
    const set = (n: number) => {
      location.hash = String(Math.max(1, Math.min(STEPS.length, n + 1)));
    };
    document.addEventListener("keydown", (e) => {
      if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) set(cur + 1);
      if (["ArrowLeft", "PageUp", "Backspace"].includes(e.key)) set(cur - 1);
    });
    document.addEventListener("click", (e) => set(e.clientX > innerWidth / 3 ? cur + 1 : cur - 1));
  }

  /** 画面(埋め込み先の枠)にぴったり収める。枠の大きさが後から変わっても追従する */
  function fit() {
    const w = document.documentElement.clientWidth || innerWidth;
    const hgt = document.documentElement.clientHeight || innerHeight;
    if (!w || !hgt) return;
    const s = Math.min(w / 1920, hgt / 1080);
    stage.style.transform = `translate(-50%, -50%) scale(${s})`;
  }
  window.addEventListener("resize", fit);
  new ResizeObserver(fit).observe(document.documentElement);
  window.addEventListener("hashchange", fit);
  document.addEventListener("visibilitychange", fit);
  fit();
  go(fromHash());
  requestAnimationFrame(() => document.body.classList.add("ready"));
  // 単体で開いたときだけ自動更新(LTシーンに埋め込まれているときは投影画面ごと読み直される)
  if (window.top === window) startAutoUpdate();

}
