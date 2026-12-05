/**
 * 新しいバージョンがデプロイされたら自動で読み直す。
 * - 版はサーバーの /api/version(Worker のバージョンID)で判定。変わったときだけ読み直すので、何もしないのに再読込することはない
 * - 確認するタイミング: 接続が張り直されたとき(デプロイで切れる) / 画面に戻ったとき / 3分ごと
 * - 入力中(コメントを書いている等)は終わるまで待つ
 * - 念のため、自動の読み直しは 2 分に 1 回まで(版が行き来しても点滅しない)
 */
const KEY = "numbers:autoreload";
let base: string | null = null;
let pending: string | null = null;
let timer: number | undefined;

async function fetchVersion(): Promise<string | null> {
  try {
    const r = await fetch("/api/version", { cache: "no-store" });
    if (!r.ok) return null;
    const j = (await r.json()) as { v?: string };
    return typeof j.v === "string" && j.v ? j.v : null;
  } catch {
    return null;
  }
}

function busy(): boolean {
  const a = document.activeElement as HTMLInputElement | null;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== "button" && (a.value ?? "") !== "") return true;
  return false;
}

function recentlyReloaded(): boolean {
  try {
    const t = Number(sessionStorage.getItem(KEY) || 0);
    return Date.now() - t < 2 * 60 * 1000;
  } catch {
    return false;
  }
}

function tryReload() {
  clearTimeout(timer);
  if (!pending) return;
  if (busy() || recentlyReloaded()) {
    timer = window.setTimeout(tryReload, 5000);
    return;
  }
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
  location.reload();
}

export async function checkVersion() {
  const v = await fetchVersion();
  if (!v) return;
  if (base === null) {
    base = v;
    return;
  }
  if (v === base || pending) return;
  pending = v;
  // 全員が同時に読み直さないよう少しずらす
  timer = window.setTimeout(tryReload, 500 + Math.random() * (opts.jitterMs ?? 0));
}

const opts: { jitterMs?: number } = {};

export function startAutoUpdate(o: { jitterMs?: number } = {}) {
  Object.assign(opts, o);
  void checkVersion();
  window.setInterval(() => void checkVersion(), 3 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkVersion();
  });
}
