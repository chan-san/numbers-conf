/** LTスライドの PDF 表示(pdf.js をアプリに同梱。外部CDNには頼らない) */
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { googleEmbedAt, isGoogleEmbed, type ResolvedSlide } from "../shared/lt";

pdfjs.GlobalWorkerOptions.workerSrc = "/assets/pdf.worker.min.mjs";

const docs = new Map<string, Promise<PDFDocumentProxy>>();

/** 同じスライドは一度だけ読み込む */
export function loadPdf(key: string, source: () => Promise<Uint8Array | string>): Promise<PDFDocumentProxy> {
  let p = docs.get(key);
  if (!p) {
    p = source().then((src) => pdfjs.getDocument(typeof src === "string" ? { url: src } : { data: src }).promise);
    p.catch(() => docs.delete(key));
    docs.set(key, p);
  }
  return p;
}

/** 分割保存した PDF を取ってきてつなげる */
export async function fetchChunks(base: string, chunks: number): Promise<Uint8Array> {
  const parts = await Promise.all(
    Array.from({ length: chunks }, async (_, i) => {
      const res = await fetch(`${base}/${i}`);
      if (!res.ok) throw new Error(`スライドの読み込みに失敗しました (${res.status})`);
      return new Uint8Array(await res.arrayBuffer());
    }),
  );
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

const rendered = new Map<string, HTMLCanvasElement>();

/** ページを箱いっぱい(縦横比は保つ)の canvas に描く。描いたものは少しだけ覚えておく */
export async function renderPage(key: string, doc: PDFDocumentProxy, n: number, box: { w: number; h: number }): Promise<HTMLCanvasElement> {
  const ck = `${key}:${n}:${Math.round(box.w)}x${Math.round(box.h)}`;
  const hit = rendered.get(ck);
  if (hit) return hit;
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const scale = Math.min(box.w / base.width, box.h / base.height) * dpr;
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
  canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
  await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
  rendered.set(ck, canvas);
  if (rendered.size > 8) rendered.delete(rendered.keys().next().value!);
  return canvas;
}

/** 主催者: PDF ファイルを 1MB ずつアップロード */
export async function uploadPdf(lt: string, file: File, key: string, onProgress: (done: number, total: number) => void): Promise<void> {
  const CHUNK = 1024 * 1024;
  if (file.size > CHUNK * 40) throw new Error("PDFが大きすぎます(40MBまで)");
  const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
  if (head !== "%PDF-") throw new Error("PDFファイルを選んでください");
  const upload = `u${Date.now()}`;
  const total = Math.ceil(file.size / CHUNK);
  const k = encodeURIComponent(key);
  for (let i = 0; i < total; i++) {
    const body = await file.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer();
    const res = await fetch(`/api/admin/slides/${lt}/chunk?key=${k}&upload=${upload}&i=${i}`, { method: "POST", body });
    if (!res.ok) throw new Error(`アップロードに失敗しました (${res.status})`);
    onProgress(i + 1, total);
  }
  const res = await fetch(`/api/admin/slides/${lt}/commit?key=${k}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ upload, name: file.name, chunks: total }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "アップロードに失敗しました");
}

// ---------- どこでも使えるスライド表示 ----------

/**
 * スライドを box に描く(PDF / 画像 / 埋め込み)。ページ数がわかれば返す。
 * 同じ box に続けて呼ばれたら、最後の呼び出しだけが描かれる。
 */
export async function renderSlideInto(box: HTMLElement, r: ResolvedSlide, page: number, opts: { pageLabel?: boolean; placeholder?: () => Node } = {}): Promise<number | null> {
  const token = String(Math.random());
  box.dataset.renderToken = token;
  const stale = () => box.dataset.renderToken !== token;
  const label = (p: number, n: number | null) => {
    if (!opts.pageLabel) return [];
    const s = document.createElement("span");
    s.className = "lt-page";
    s.textContent = n ? `${p} / ${n}` : String(p);
    return [s];
  };
  if (!r) {
    box.replaceChildren(opts.placeholder?.() ?? document.createTextNode(""));
    return null;
  }
  if (r.kind === "embed") {
    // Googleスライドはページ番号(#slide=N)を付けて切り替える。それ以外は埋め込みのまま
    const src = isGoogleEmbed(r.url) ? googleEmbedAt(r.url, page) : r.url;
    const frames = [...box.querySelectorAll("iframe")];
    const last = frames[frames.length - 1];
    if (last?.getAttribute("src") === src) return null;
    const f = document.createElement("iframe");
    f.src = src;
    f.allow = "fullscreen";
    f.setAttribute("allowfullscreen", "");
    if (isGoogleEmbed(r.url)) f.classList.add("g-embed");
    if (!frames.length) {
      box.replaceChildren(f);
      return null;
    }
    // ページを変えたら裏で読み込み直し、読み込めたら入れ替える(ちらつかないように)
    f.className = "slide-next";
    box.append(f);
    const swap = () => {
      if (!f.isConnected) return;
      const all = [...box.querySelectorAll("iframe")];
      // もっと新しいページの読み込みが始まっていたら、こちらは捨てる
      if (all[all.length - 1] !== f) return void f.remove();
      f.classList.remove("slide-next");
      for (const old of all) if (old !== f) old.remove();
    };
    f.addEventListener("load", () => setTimeout(swap, 400), { once: true });
    setTimeout(swap, 4000); // load が来なくても入れ替える
    return null;
  }
  if (r.kind === "deck") {
    // 同じデッキは読み込み直さず、#N だけ変えてアニメーションで進める
    const p = Math.min(page, r.count);
    let f = box.querySelector<HTMLIFrameElement>("iframe.deck");
    if (!f || f.dataset.url !== r.url) {
      f = document.createElement("iframe");
      f.className = "deck";
      f.dataset.url = r.url;
      f.src = `${r.url}#${p}`;
      const ff = f;
      f.addEventListener("load", () => {
        ff.dataset.loaded = "1";
        // 読み込み中に進んでいたら追いつく
        if (ff.dataset.want && ff.contentWindow) ff.contentWindow.location.hash = ff.dataset.want;
      });
      box.replaceChildren(f, ...label(p, r.count));
    } else {
      f.dataset.want = String(p);
      try {
        if (f.dataset.loaded) f.contentWindow!.location.hash = String(p);
      } catch {
        f.src = `${r.url}#${p}`;
      }
      box.querySelector(".lt-page")?.replaceWith(...label(p, r.count));
    }
    return r.count;
  }
  if (r.kind === "images") {
    const p = Math.min(page, r.count);
    const img = document.createElement("img");
    img.src = `${r.base}${p}.${r.ext}`;
    img.alt = `${p} / ${r.count}`;
    box.replaceChildren(img, ...label(p, r.count));
    if (p < r.count) new Image().src = `${r.base}${p + 1}.${r.ext}`;
    return r.count;
  }
  if (!box.querySelector("canvas")) {
    const l = document.createElement("div");
    l.className = "lt-loading";
    l.textContent = "スライド読み込み中…";
    box.replaceChildren(l);
  }
  try {
    const doc = await loadPdf(r.key, () => (r.base ? fetchChunks(r.base, r.chunks) : Promise.resolve(r.url ?? "")));
    if (stale()) return doc.numPages;
    const p = Math.min(page, doc.numPages);
    const size = { w: Math.max(80, box.clientWidth - 8), h: Math.max(60, box.clientHeight - 8) };
    const canvas = await renderPage(r.key, doc, p, size);
    if (stale()) return doc.numPages;
    box.replaceChildren(canvas, ...label(p, doc.numPages));
    if (p < doc.numPages) renderPage(r.key, doc, p + 1, size).catch(() => undefined);
    return doc.numPages;
  } catch (e) {
    if (!stale()) {
      const l = document.createElement("div");
      l.className = "lt-loading";
      l.textContent = `スライドを表示できませんでした: ${e instanceof Error ? e.message : e}`;
      box.replaceChildren(l);
    }
    return null;
  }
}

/** PDF ファイルのページ数(アップロード前に数える) */
export async function countPages(file: File): Promise<number> {
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  const n = doc.numPages;
  void doc.cleanup?.();
  return n;
}

/** 登壇者: 自分のスライドを 1MB ずつアップロード */
export async function uploadTalkPdf(file: File, token: string, onProgress: (done: number, total: number) => void): Promise<void> {
  const CHUNK = 1024 * 1024;
  if (file.size > CHUNK * 40) throw new Error("PDFが大きすぎます(40MBまで)");
  const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
  if (head !== "%PDF-") throw new Error("PDFファイルを選んでください");
  const pages = await countPages(file).catch(() => 0);
  const upload = `t${Date.now()}`;
  const total = Math.ceil(file.size / CHUNK);
  const auth = { Authorization: `Bearer ${token}` };
  for (let i = 0; i < total; i++) {
    const body = await file.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer();
    const res = await fetch(`/api/rooms/main/talk/chunk?upload=${upload}&i=${i}`, { method: "POST", headers: auth, body });
    if (!res.ok) throw new Error(`アップロードに失敗しました (${res.status})`);
    onProgress(i + 1, total);
  }
  const res = await fetch(`/api/rooms/main/talk/commit`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ upload, name: file.name, chunks: total, pages }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "アップロードに失敗しました");
}
