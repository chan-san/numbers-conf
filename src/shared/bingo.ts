import type { Card } from "./types";

/** 縦5・横5・斜め2 の全12ライン(セル座標 r*5+c) */
export const LINES: number[][] = (() => {
  const lines: number[][] = [];
  for (let i = 0; i < 5; i++) {
    lines.push([0, 1, 2, 3, 4].map((c) => i * 5 + c));
    lines.push([0, 1, 2, 3, 4].map((r) => r * 5 + i));
  }
  lines.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);
  return lines;
})();

export interface CardStatus {
  /** 開いているセル(r*5+c) */
  open: Set<number>;
  /** そろったライン */
  bingoLines: number[][];
  /** あと1つのライン */
  reachLines: number[][];
  /** 開けばビンゴになるセル */
  reachCells: Set<number>;
}

export function cardStatus(card: Card, isOpen: (n: number) => boolean): CardStatus {
  const open = new Set<number>();
  card.flat().forEach((n, i) => {
    if (n === 0 || isOpen(n)) open.add(i);
  });
  const bingoLines: number[][] = [];
  const reachLines: number[][] = [];
  const reachCells = new Set<number>();
  for (const line of LINES) {
    const closed = line.filter((i) => !open.has(i));
    if (closed.length === 0) bingoLines.push(line);
    else if (closed.length === 1) {
      reachLines.push(line);
      reachCells.add(closed[0]);
    }
  }
  return { open, bingoLines, reachLines, reachCells };
}
