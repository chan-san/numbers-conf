/** 登壇者向け: LT準備画面(スライドの用意と動作確認)と、発表中の手元操作(発表モード) */
import { fromOverride, isGoogleEmbed, resolveSlide, slidePagesOf, type ResolvedSlide } from "../shared/lt";
import type { ClientMessage, MeResponse, PublicGame, Talk } from "../shared/types";
import { api, buzz, h } from "./common";
import type { Clock } from "./fx";

export interface LtCtx {
  me: MeResponse;
  token: string;
  game(): PublicGame | null;
  send(msg: ClientMessage): boolean;
  toast(msg: string): void;
  clock: Clock;
}

/** pdf.js を含むモジュールは使うときだけ読み込む */
const slidesModule = () => import("./slides");

/** 自分の出番(LTの順番に入っていれば) */
export function myEntries(g: PublicGame | null, myId: string) {
  return (g?.lineup ?? []).map((e, i) => ({ e, i })).filter(({ e }) => e.playerId === myId);
}

// ================= LT準備画面 =================

export function openPrep(ctx: LtCtx) {
  const myId = ctx.me.player.id;
  let talk: Talk = ctx.game()?.talks[myId] ?? { title: "", slide: null, updatedAt: 0 };
  let page = 1;
  let pages: number | null = null;

  const slot = h("p", { class: "prep-slot" });
  const titleInput = h("input", { type: "text", id: "prep-title", maxlength: "60", placeholder: "発表タイトル", value: talk.title });
  const state = h("p", { class: "prep-state" });
  const preview = h("div", { class: "prep-preview lt-slide" });
  const pageLabel = h("span", { class: "prep-page" });
  const prev = h("button", { type: "button", class: "btn btn-ghost" }, "◀ 戻る");
  const next = h("button", { type: "button", class: "btn btn-ghost" }, "進む ▶");
  const fileInput = h("input", { type: "file", accept: "application/pdf,.pdf", id: "prep-pdf", class: "visually-hidden" });
  const fileBtn = h("label", { for: "prep-pdf", class: "btn btn-primary" }, "📄 PDFを選ぶ");
  const gUrl = h("input", { type: "url", id: "prep-gslides", placeholder: "GoogleスライドのURL" });
  const gImport = h("button", { type: "button", class: "btn btn-sub" }, "取り込む(おすすめ)");
  const gEmbed = h("button", { type: "button", class: "btn btn-ghost" }, "埋め込みで使う");
  const clear = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "スライドを外す");
  const done = h("button", { type: "button", class: "btn btn-primary btn-block" }, "✓ 保存して戻る");
  const err = h("p", { class: "error-text" });

  const busy = (msg: string) => {
    state.textContent = msg;
    err.textContent = "";
  };
  const fail = (e: unknown) => {
    err.textContent = e instanceof Error ? e.message : String(e);
    renderState();
  };

  function renderSlot() {
    const mine = myEntries(ctx.game(), myId);
    slot.textContent = mine.length
      ? `あなたの出番: ${mine.map(({ e, i }) => `${i + 1}番目「${e.title}」(${e.minutes}分)`).join(" / ")}`
      : "主催者がLTの順番にあなたを入れると、発表のときにこのスライドが映ります";
  }

  function renderState() {
    const s = talk.slide;
    state.textContent = !s ? "まだスライドがありません" : s.kind === "pdf" ? `📄 ${s.name}${s.pages ? `(${s.pages}ページ)` : ""} を保存済み` : "🔗 Googleスライド(埋め込み)を保存済み";
    clear.hidden = !s;
  }

  async function renderPreview() {
    const r: ResolvedSlide = talk.slide ? fromOverride(`p:${myId}`, talk.slide) : null;
    const { renderSlideInto } = await slidesModule();
    pages = await renderSlideInto(preview, r, page, {
      placeholder: () => h("div", { class: "lt-loading" }, "スライドを選ぶとここで確認できます"),
    });
    if (pages) page = Math.min(page, pages);
    const gEmbed = r?.kind === "embed" && isGoogleEmbed(r.url);
    pageLabel.textContent = r?.kind === "embed" ? (gEmbed ? `${page}ページ目` : "埋め込みはスライド上をクリックして操作") : pages ? `${page} / ${pages}` : "";
    prev.disabled = gEmbed ? page <= 1 : !pages || page <= 1;
    next.disabled = gEmbed ? false : !pages || page >= pages;
  }

  const apply = (t: Talk) => {
    talk = t;
    page = 1;
    renderState();
    renderPreview();
  };

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    try {
      const { uploadTalkPdf } = await slidesModule();
      await uploadTalkPdf(file, ctx.token, (d, t) => busy(`アップロード中… ${d}/${t}MB`));
      apply(await api<Talk>(`/api/rooms/main/talk`, { token: ctx.token }));
      buzz(30);
      ctx.toast("スライドを保存しました");
    } catch (e) {
      fail(e);
    }
  });
  gImport.addEventListener("click", async () => {
    busy("Googleスライドを取り込み中…(数十秒かかることがあります)");
    try {
      apply(await api<Talk>(`/api/rooms/main/talk/google`, { method: "POST", token: ctx.token, json: { url: gUrl.value } }));
      ctx.toast("取り込みました");
    } catch (e) {
      fail(e);
    }
  });
  gEmbed.addEventListener("click", async () => {
    try {
      apply(await api<Talk>(`/api/rooms/main/talk`, { method: "POST", token: ctx.token, json: { embed: gUrl.value } }));
    } catch (e) {
      fail(e);
    }
  });
  clear.addEventListener("click", async () => {
    try {
      apply(await api<Talk>(`/api/rooms/main/talk`, { method: "POST", token: ctx.token, json: { clear: true } }));
    } catch (e) {
      fail(e);
    }
  });
  const saveTitle = async () => {
    if (titleInput.value.trim() === talk.title) return;
    try {
      talk = await api<Talk>(`/api/rooms/main/talk`, { method: "POST", token: ctx.token, json: { title: titleInput.value } });
    } catch (e) {
      fail(e);
    }
  };
  titleInput.addEventListener("change", saveTitle);
  prev.addEventListener("click", () => {
    page = Math.max(1, page - 1);
    renderPreview();
  });
  next.addEventListener("click", () => {
    page = pages ? Math.min(pages, page + 1) : page + 1;
    renderPreview();
  });

  const screen = h(
    "div",
    { class: "prep-screen", role: "dialog", "aria-label": "LT準備" },
    h(
      "div",
      { class: "prep-inner" },
      h("h1", { class: "title on-dark holo-text" }, "🎤 LT準備"),
      h("p", { class: "hint on-dark-hint center" }, "登壇する方はここでスライドを用意してください。保存は自動です。"),
      slot,
      h("section", { class: "panel prep-panel" }, h("label", { class: "field" }, h("span", { class: "label" }, "発表タイトル"), titleInput)),
      h(
        "section",
        { class: "panel prep-panel" },
        h("span", { class: "label" }, "スライド"),
        state,
        h("div", { class: "prep-actions" }, fileBtn, fileInput),
        h("p", { class: "hint" }, "またはGoogleスライド(共有を「リンクを知っている全員」にしてから)"),
        h("div", { class: "field" }, gUrl),
        h("div", { class: "prep-actions" }, gImport, gEmbed),
        h("p", { class: "hint" }, "「取り込む」(おすすめ)はPDFになり、手元のボタンで確実にページ送りできます。「埋め込み」はページ番号で切り替える方式で、アニメーションは手元から進められません。"),
        clear,
        err,
      ),
      h("section", { class: "prep-check" }, h("h2", { class: "section" }, "動作確認"), preview, h("div", { class: "prep-nav" }, prev, pageLabel, next)),
      done,
    ),
  );
  done.addEventListener("click", async () => {
    await saveTitle();
    screen.remove();
    ctx.toast("保存しました。出番になると、この画面が発表モードになります");
  });
  document.body.append(screen);
  renderSlot();
  renderState();
  renderPreview();
  // 最新を取り直す
  api<Talk>(`/api/rooms/main/talk`, { token: ctx.token })
    .then((t) => {
      if (t.updatedAt !== talk.updatedAt) {
        titleInput.value = t.title;
        apply(t);
      }
    })
    .catch(() => undefined);
}

// ================= 発表モード =================

export function createPresenter(ctx: LtCtx) {
  const kicker = h("p", { class: "scene-kicker" }, "🎤 あなたの出番です！");
  const title = h("h2", {});
  const timer = h("div", { class: "pres-timer" });
  const view = h("div", { class: "pres-view lt-slide" });
  const badge = h("div", { class: "pres-badge" });
  const thumb = h("div", { class: "pres-thumb" }, view, badge);
  const sendState = h("div", { class: "pres-send" });
  const back = h("button", { type: "button", class: "pres-btn back" }, "◀", h("small", {}, "戻る"));
  const fwd = h("button", { type: "button", class: "pres-btn fwd" }, "▶", h("small", {}, "進む"));
  const start = h("button", { type: "button", class: "btn btn-sub pres-start" }, "⏱ タイマーをスタート");
  const note = h("p", { class: "hint center" });
  const el = h(
    "div",
    { class: "presenter" },
    h("div", { class: "scene-card pres-card" }, kicker, title, timer, start),
    thumb,
    sendState,
    h("div", { class: "pres-nav" }, back, fwd),
    note,
  );
  let pages: number | null = null;
  let resolved: ResolvedSlide = null;
  let controllable = true;
  /** 手元で押したページ(サーバーの返事を待たずに表示する) */
  let local: number | null = null;
  let localAt = 0;
  let previewTimer: number | undefined;
  let previewKey = "";
  /** プレビューに今出ているページ */
  let previewed: string | null = null;

  const shown = () => {
    const g = ctx.game();
    const server = g?.lt.slide ?? 1;
    // 押してから少しの間は手元の値を優先(返事が遅れても戻らない)
    return local !== null && Date.now() - localAt < 4000 ? local : server;
  };

  /** ページ番号とボタンの状態(すぐ反映。読み込みは待たない) */
  const renderControls = () => {
    const p = shown();
    badge.replaceChildren(h("b", {}, String(p)), pages ? h("small", {}, ` / ${pages}`) : "");
    badge.hidden = !resolved || (resolved.kind === "embed" && !controllable);
    // プレビューがまだ追いついていない間は、暗くして番号を中央に大きく
    thumb.classList.toggle("stale", previewed !== `${resolved?.key ?? "none"}:${p}`);
    back.disabled = !controllable || p <= 1;
    fwd.disabled = !controllable || (pages !== null && p >= pages);
  };

  /** プレビューは裏で読み込む。連打中は指が止まってから最後のページだけ */
  const schedulePreview = (delay: number) => {
    clearTimeout(previewTimer);
    previewTimer = window.setTimeout(async () => {
      const p = shown();
      const key = `${resolved?.key ?? "none"}:${p}`;
      if (key === previewKey) return;
      previewKey = key;
      view.classList.add("loading");
      try {
        const { renderSlideInto } = await slidesModule();
        const n = await renderSlideInto(view, resolved, p, { placeholder: () => h("div", { class: "lt-loading" }, "スライドなし") });
        if (n !== null && n !== pages) pages = n;
        // 埋め込みは裏で読み込んだフレームが入れ替わるまで待つ
        for (let i = 0; i < 60 && view.querySelector("iframe.slide-next"); i++) await new Promise((r) => setTimeout(r, 100));
        if (previewKey === key) previewed = key;
        renderControls();
      } catch {
        /* プレビューが出なくても操作はできる */
      } finally {
        view.classList.remove("loading");
      }
    }, delay);
  };

  const go = (delta: number) => {
    const p = shown() + delta;
    if (!controllable || p < 1 || (pages !== null && p > pages)) return;
    local = p;
    localAt = Date.now();
    buzz(15);
    renderControls();
    const ok = ctx.send({ type: "lt:nav", slide: p });
    sendState.textContent = ok ? "" : "⚠ 通信が切れています。つながると送り直してください";
    sendState.classList.toggle("bad", !ok);
    schedulePreview(resolved?.kind === "embed" ? 700 : 150);
  };
  back.addEventListener("click", () => go(-1));
  fwd.addEventListener("click", () => go(1));
  start.addEventListener("click", () => {
    if (!ctx.send({ type: "lt:nav", timer: "start" })) ctx.toast("通信が切れています");
  });

  return {
    el,
    update() {
      const g = ctx.game();
      if (!g) return;
      const e = g.lineup[g.lt.index];
      const talk = e?.playerId ? g.talks[e.playerId] : undefined;
      title.textContent = talk?.title || e?.title || "LT";
      const r = resolveSlide(g, g.lt.index);
      if (r?.key !== resolved?.key) {
        local = null;
        pages = slidePagesOf(r);
      } else if (slidePagesOf(r)) pages = slidePagesOf(r);
      resolved = r;
      // サーバーの値が手元に追いついたら手元の値は捨てる
      if (local !== null && g.lt.slide === local) local = null;
      // Googleスライドの埋め込みはページ番号で送れる。それ以外の埋め込みは手元からは送れない
      controllable = !(r?.kind === "embed" && !isGoogleEmbed(r.url));
      start.hidden = !!g.lt.timerEndsAt;
      note.textContent = !controllable
        ? "この埋め込みスライドは、投影PCでスライドをクリックして操作してください"
        : r?.kind === "embed"
          ? "Googleスライドの埋め込みはページ番号で切り替えます(プレビューは少し遅れて出ます)"
          : !r
            ? "スライドがありません(タイトルだけ映っています)"
            : "";
      if (sendState.classList.contains("bad")) {
        sendState.textContent = "";
        sendState.classList.remove("bad");
      }
      renderControls();
      schedulePreview(r?.kind === "embed" ? 700 : 0);
    },
    tick() {
      const g = ctx.game();
      if (!g) return;
      if (g.lt.timerEndsAt) {
        const left = Math.max(0, g.lt.timerEndsAt - ctx.clock.now());
        timer.textContent = `残り ${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`;
        timer.classList.toggle("urgent", left < 60000);
      } else timer.textContent = `持ち時間 ${g.lineup[g.lt.index]?.minutes ?? 5}分`;
    },
  };
}
