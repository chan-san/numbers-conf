import type { Card } from "./types";

function randInt(maxExclusive: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % maxExclusive;
}

function pick(from: number, to: number, count: number): number[] {
  const pool: number[] = [];
  for (let n = from; n <= to; n++) pool.push(n);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

/** 75ボール方式: B=1-15, I=16-30, N=31-45, G=46-60, O=61-75。中央はFREE(0) */
export function generateCard(): Card {
  const cols = [0, 1, 2, 3, 4].map((c) => pick(c * 15 + 1, c * 15 + 15, 5));
  const card: Card = [];
  for (let r = 0; r < 5; r++) {
    card.push(cols.map((col) => col[r]));
  }
  card[2][2] = 0;
  return card;
}

export function generateCards(n: number): Card[] {
  return Array.from({ length: n }, generateCard);
}

const ID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export function randomId(len: number): string {
  let s = "";
  for (let i = 0; i < len; i++) s += ID_ALPHABET[randInt(ID_ALPHABET.length)];
  return s;
}

export function randomToken(): string {
  const buf = new Uint8Array(24);
  crypto.getRandomValues(buf);
  return btoa(String.fromCharCode(...buf)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
