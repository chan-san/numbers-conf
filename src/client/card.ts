import type { Card } from "../shared/types";
import { h } from "./common";
import { colorNumber, glyph } from "./numfont";

const LETTERS = ["B", "I", "N", "G", "O"];

export interface CardView {
  el: HTMLElement;
  cells: HTMLElement[];
  /** open: 開いている数字、reach: あと1つのセル番号、bingo: そろったセル番号 */
  update(open: Set<number>, reach: Set<number>, bingo: Set<number>): number[];
}

/** カード描画。update() は新しく開いた数字を返す(演出用) */
export function renderCard(card: Card, opts: { onTap?: (n: number, cell: HTMLElement) => void } = {}): CardView {
  const el = h("div", { class: "card" });
  LETTERS.forEach((l, i) => el.append(h("div", { class: `card-head h${i}` }, glyph(l, "holo"))));
  const cells: HTMLElement[] = [];
  const flat = card.flat();
  flat.forEach((n, i) => {
    const cell = h("button", { class: "cell", type: "button", "aria-pressed": "false", "data-i": String(i) });
    if (n === 0) {
      cell.classList.add("free", "on");
      cell.append(h("span", { class: "free-text" }, "FREE"));
      cell.setAttribute("tabindex", "-1");
    } else {
      cell.append(colorNumber(n));
      if (opts.onTap) cell.addEventListener("click", () => opts.onTap!(n, cell));
    }
    cells.push(cell);
    el.append(cell);
  });

  return {
    el,
    cells,
    update(open, reach, bingo) {
      const fresh: number[] = [];
      flat.forEach((n, i) => {
        const cell = cells[i];
        if (n !== 0) {
          const on = open.has(n);
          if (on && !cell.classList.contains("on")) fresh.push(n);
          cell.classList.toggle("on", on);
          cell.setAttribute("aria-pressed", String(on));
        }
        cell.classList.toggle("reach-cell", reach.has(i));
        cell.classList.toggle("bingo-cell", bingo.has(i));
      });
      el.classList.toggle("is-reach", reach.size > 0 && bingo.size === 0);
      el.classList.toggle("is-bingo", bingo.size > 0);
      return fresh;
    },
  };
}

/** カード選択用の静的表示 */
export function staticCard(card: Card): HTMLElement {
  return renderCard(card).el;
}
