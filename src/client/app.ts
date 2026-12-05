/** 参加者画面(スマホ): 自分のアイコンを選んで入る → シーンに合わせた画面 */
import { CHEERS, EVENT, SCHEDULE } from "../seed/event";
import {
  MAX_COMMENT,
  MAX_SUPERCHAT,
  STAMPS,
  SUPERCHAT_TIERS,
  type FeedItem,
  type MeResponse,
  type PublicGame,
  type PublicPlayer,
  type ServerMessage,
} from "../shared/types";
import { checkVersion, startAutoUpdate } from "./autoupdate";
import { createBingoPlayer } from "./bingo-player";
import { createPresenter, myEntries, openPrep } from "./lt-player";
import { openPrizeGallery } from "./common";
import { $, api, ApiError, avatar, burst, buzz, connect, floatStamp, h, store, ticker, timeLabel, type Socket } from "./common";
import { bigWord, Clock, close, confetti, Hype, overlay } from "./fx";
import { resizePhoto } from "./image";
import { eventLogo, glyph } from "./numfont";

startAutoUpdate({ jitterMs: 3000 });

const TOKEN_KEY = "numbers2026:token";
const app = $("#app");

function show(view: HTMLElement) {
  app.replaceChildren(view);
  window.scrollTo(0, 0);
}

async function main() {
  const token = store.get(TOKEN_KEY) ?? undefined;
  try {
    const me = await api<MeResponse>(`/api/rooms/main/me`, { token });
    store.set(TOKEN_KEY, me.token);
    return mainView(me);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) store.remove(TOKEN_KEY);
    else return show(h("div", { class: "panel center" }, h("p", { class: "error-text" }, "読み込みに失敗しました。電波のよい場所で再読み込みしてください")));
  }
  pickView();
}

// ---------------- 自分をえらぶ ----------------

async function pickView() {
  const grid = h("div", { class: "pick-grid", role: "list" });
  const search = h("input", { type: "search", id: "pick-search", placeholder: "名前・ナンバーでさがす", autocomplete: "off" });
  const errorText = h("p", { class: "error-text" });
  show(
    h(
      "div",
      { class: "pick" },
      ticker(`${EVENT.title} ✦ WELCOME ✦ 自分のアイコンをタップしてね`),
      h("div", { class: "pick-head" }, eventLogo("pick-logo"), h("p", { class: "pick-event" }, EVENT.title), h("h1", { class: "title on-dark holo-text" }, "あなたはだれ？")),
      h("div", { class: "pick-search" }, search),
      errorText,
      grid,
    ),
  );

  let players: PublicPlayer[] = [];
  try {
    players = (await api<{ players: PublicPlayer[] }>(`/api/rooms/main/players`)).players;
  } catch (e) {
    errorText.textContent = e instanceof Error ? e.message : "読み込みに失敗しました";
  }
  const render = () => {
    const q = search.value.trim().toLowerCase();
    grid.replaceChildren(
      ...players
        .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.number ?? "").toLowerCase().includes(q))
        .map((p) => {
          const b = h("button", { type: "button", class: `pick-opt${p.checkedIn ? " in" : ""}`, role: "listitem" }, h("span", { class: "pick-av" }, avatar(p, 64)), h("span", {}, p.name));
          b.addEventListener("click", () => confirmPick(p));
          return b;
        }),
    );
  };
  search.addEventListener("input", render);
  render();
}

function confirmPick(p: PublicPlayer) {
  const yes = h("button", { type: "button", class: "btn btn-primary btn-block" }, "はい！入る");
  const no = h("button", { type: "button", class: "btn btn-ghost" }, "ちがう");
  const err = h("p", { class: "error-text" });
  const sheet = h(
    "div",
    { class: "sheet" },
    h("div", { class: "sheet-inner pick-confirm" }, h("span", { class: "pick-av big" }, avatar(p, 120)), h("p", { class: "sheet-title" }, `${p.name} さんですね？`), err, yes, no),
  );
  document.body.append(sheet);
  no.addEventListener("click", () => close(sheet));
  yes.addEventListener("click", async () => {
    yes.disabled = true;
    try {
      const me = await api<MeResponse>(`/api/rooms/main/checkin`, { method: "POST", json: { playerId: p.id } });
      store.set(TOKEN_KEY, me.token);
      close(sheet);
      mainView(me, true);
    } catch (e) {
      err.textContent = e instanceof Error ? e.message : "入れませんでした";
      yes.disabled = false;
    }
  });
}

// ---------------- メイン ----------------

function mainView(me: MeResponse, justCheckedIn = false) {
  const myId = me.player.id;
  const token = me.token;
  const players = new Map<string, PublicPlayer>([[myId, me.player]]);
  let gotSnapshot = false;
  let game: PublicGame | null = null;
  let points = me.player.points;
  const clock = new Clock();
  const hype = new Hype();
  let socket: Socket;

  // ---- ヘッダー ----
  const status = h("span", { class: "status" });
  const pointsEl = h("div", { class: "pts", "aria-label": "ポイント" });
  const renderPoints = () => pointsEl.replaceChildren(glyph(String(points), "holo pts-num"), h("small", {}, "pt"));
  renderPoints();
  const prepBtn = h("button", { type: "button", class: "prep-open" }, "🎤 LT準備");
  const header = h(
    "header",
    { class: "topbar" },
    avatar(me.player, 44),
    h("div", { class: "me-box" }, h("span", { class: "me-name" }, me.player.name), status),
    prepBtn,
    pointsEl,
  );

  // 発表モードのときは余計なもの(帯・チャット・スタンプ・流れてくる演出・LT準備)を隠す
  const isPresenting = () => !!game && game.scene === "lt" && game.lineup[game.lt.index]?.playerId === myId;

  // ---- シーン表示 ----
  const sceneBox = h("section", { class: "scene-box" });
  const ltCtx = { me, token, game: () => game, send: (m: Parameters<Socket["send"]>[0]) => socket.send(m), toast, clock };
  const presenter = createPresenter(ltCtx);
  prepBtn.addEventListener("click", () => openPrep(ltCtx));
  const bingo = createBingoPlayer({ me, token, send: (m) => socket.send(m), toast, hype, clock });

  // ---- フィード・ドック ----
  const layer = h("div", { class: "float-layer" });
  const feedList = h("ul", { class: "feed" });
  const toastEl = h("div", { class: "toast", hidden: "" });

  const stampBar = h("div", { class: "stamps" });
  for (const s of STAMPS) stampBar.append(stampButton(s, "stamp-btn"));

  function stampButton(s: string, cls: string) {
    const b = h("button", { type: "button", class: cls }, s);
    b.addEventListener("click", () => {
      if (!socket.send({ type: "stamp", stamp: s })) return toast("接続中です…");
      burst(b, 8);
      buzz(8);
      pop(b);
    });
    return b;
  }

  const photoInput = h("input", { type: "file", accept: "image/*", class: "visually-hidden", id: "photo-file" });
  const photoBtn = h("label", { for: "photo-file", class: "photo-btn", title: "写真をスクリーンに流す" }, "📷");
  photoInput.addEventListener("change", async () => {
    const file = photoInput.files?.[0];
    photoInput.value = "";
    if (!file) return;
    photoBtn.classList.add("busy");
    try {
      const data = await resizePhoto(file);
      await api(`/api/rooms/main/photos`, { method: "POST", token, json: { data } });
      toast("写真をスクリーンに流したよ！");
      confetti(30);
    } catch (e) {
      toast(e instanceof Error ? e.message : "送れませんでした");
    } finally {
      photoBtn.classList.remove("busy");
    }
  });

  const commentInput = h("input", { type: "text", id: "comment", maxlength: String(MAX_COMMENT), placeholder: "コメントを送る", enterkeyhint: "send" });
  const commentForm = h("form", { class: "comment-form" }, photoBtn, photoInput, commentInput, h("button", { type: "submit", class: "btn btn-primary" }, "送信"));
  commentForm.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const text = commentInput.value.trim();
    if (!text) return;
    if (socket.send({ type: "comment", text })) commentInput.value = "";
    else toast("接続中です…");
  });

  let toastTimer: number | undefined;
  function toast(msg: string) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toastEl.hidden = true), 2200);
  }

  function pop(e: HTMLElement) {
    e.classList.remove("pop");
    void e.offsetWidth;
    e.classList.add("pop");
  }

  // ---- シーン別の中身 ----
  let renderedScene: string | null = null;
  const sceneTimer = h("div", { class: "scene-timer" });

  function nowNext(): { now: (typeof SCHEDULE)[number] | null; next: (typeof SCHEDULE)[number] | null } {
    const d = new Date(clock.now());
    const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    let now: (typeof SCHEDULE)[number] | null = null;
    let next: (typeof SCHEDULE)[number] | null = null;
    for (const s of SCHEDULE) {
      if (s.time <= hm) now = s;
      else {
        next = s;
        break;
      }
    }
    return { now, next };
  }

  function prizeButton() {
    const b = h("button", { type: "button", class: "btn btn-sub prize-open" }, "🎁 ビンゴ景品を見る");
    b.addEventListener("click", () => game && openPrizeGallery(game.prizes));
    return b;
  }

  function renderScene() {
    if (!game) return;
    const g = game;
    const presenting = g.scene === "lt" && g.lineup[g.lt.index]?.playerId === myId;
    if (presenting) presenter.update();
    const key = `${g.scene}:${g.lt.index}:${presenting}`;
    if (key === renderedScene) return;
    renderedScene = key;
    switch (g.scene) {
      case "lt": {
        if (presenting) {
          sceneBox.replaceChildren(presenter.el);
          presenter.update();
          buzz([40, 40, 120]);
          break;
        }
        const entry = g.lineup[g.lt.index];
        const speaker = entry?.playerId ? players.get(entry.playerId) : undefined;
        const lt = { title: (entry?.playerId && g.talks[entry.playerId]?.title) || entry?.title || "LT", speaker: speaker?.name ?? entry?.speaker ?? "" };
        const pad = h("div", { class: "lt-pad" }, ...STAMPS.map((s) => stampButton(s, "lt-stamp")));
        const sc = h("button", { type: "button", class: "btn btn-primary btn-block sc-open" }, "💸 スパチャで応援する");
        sc.addEventListener("click", openSuperchat);
        sceneBox.replaceChildren(
          h("div", { class: "scene-card lt-card" }, h("p", { class: "scene-kicker" }, "🎤 NOW ON STAGE"), h("h2", {}, lt?.title ?? "LT"), h("p", { class: "lt-speaker" }, lt?.speaker ?? ""), sceneTimer),
          h("p", { class: "hint center on-dark-hint" }, "連打で会場をアゲよう！"),
          pad,
          sc,
        );
        break;
      }
      case "bingo":
        sceneBox.replaceChildren(bingo.el);
        break;
      case "kanpai":
        sceneBox.replaceChildren(
          h("div", { class: "scene-card kanpai-card" }, h("p", { class: "scene-kicker" }, "CHEERS"), h("div", { class: "kanpai-big" }, "🍻"), h("h2", {}, "乾杯！"), h("p", {}, "グラスを持ってスクリーンに注目！")),
          h("div", { class: "lt-pad" }, ...(["🍺", "🎉", "👏", "❤️"] as const).map((s) => stampButton(s, "lt-stamp kanpai-stamp"))),
        );
        break;
      case "break":
        sceneBox.replaceChildren(h("div", { class: "scene-card" }, h("p", { class: "scene-kicker" }, "BREAK"), h("h2", {}, "☕ 休憩中"), sceneTimer, h("p", {}, "ドリンク補充＆写真をどうぞ📷")));
        break;
      case "photo":
        sceneBox.replaceChildren(h("div", { class: "scene-card" }, h("p", { class: "scene-kicker" }, "PHOTO TIME"), h("div", { class: "kanpai-big" }, "📷"), h("h2", {}, "集合写真タイム！"), h("p", {}, "スクリーンの前に集まってね")));
        break;
      case "ending": {
        const rank = [...players.values()].sort((a, b) => b.points - a.points).findIndex((p) => p.id === myId) + 1;
        sceneBox.replaceChildren(
          h(
            "div",
            { class: "scene-card ending-card" },
            h("p", { class: "scene-kicker" }, "THANK YOU"),
            h("h2", {}, "ありがとうございました！"),
            h("p", {}, "あなたのポイント"),
            h("div", { class: "ending-pts" }, glyph(String(points), "holo")),
            h("p", {}, rank ? `${rank}位 / ${players.size}人` : ""),
            h("p", { class: "hint" }, "集合写真📷 のあと、来年もよろしく！"),
          ),
        );
        break;
      }
      default: {
        const { now, next } = nowNext();
        sceneBox.replaceChildren(
          h(
            "div",
            { class: "scene-card idle-card" },
            h("p", { class: "scene-kicker" }, EVENT.title),
            h("h2", {}, now ? now.title : "まもなく開場"),
            next ? h("p", { class: "idle-next" }, `NEXT ${next.time} ${next.title}`) : null,
            h("p", { class: "hint" }, "コメント・スタンプ・写真がスクリーンに出るよ！"),
            prizeButton(),
          ),
        );
      }
    }
  }

  function updateTimers() {
    if (!game) return;
    const g = game;
    const end = g.scene === "lt" ? g.lt.timerEndsAt : g.scene === "break" ? g.breakEndsAt : null;
    if (end) {
      const left = Math.max(0, end - clock.now());
      const m = Math.floor(left / 60000);
      const s = Math.floor((left % 60000) / 1000);
      sceneTimer.textContent = `${m}:${String(s).padStart(2, "0")}`;
      sceneTimer.classList.toggle("urgent", left < 60000);
      sceneTimer.hidden = false;
    } else sceneTimer.hidden = true;
  }

  // ---- スパチャ ----
  function openSuperchat() {
    let tier = 3;
    const input = h("input", { type: "text", id: "sc-text", maxlength: String(MAX_SUPERCHAT), placeholder: "応援メッセージ(なくてもOK)" });
    const tiers = h(
      "div",
      { class: "sc-tiers" },
      ...SUPERCHAT_TIERS.map((t) => {
        const b = h("button", { type: "button", class: `sc-tier${t.tier === tier ? " on" : ""}` }, t.label);
        b.style.setProperty("--c", t.color);
        b.addEventListener("click", () => {
          tier = t.tier;
          tiers.querySelectorAll(".sc-tier").forEach((x) => x.classList.toggle("on", x === b));
        });
        return b;
      }),
    );
    const send = h("button", { type: "button", class: "btn btn-primary btn-block" }, "💸 投げる！(無料)");
    const cancel = h("button", { type: "button", class: "btn btn-ghost" }, "やめる");
    const sheet = h("div", { class: "sheet" }, h("div", { class: "sheet-inner" }, h("p", { class: "sheet-title" }, "スパチャで登壇者を応援！"), tiers, h("div", { class: "field" }, input), send, cancel));
    document.body.append(sheet);
    cancel.addEventListener("click", () => close(sheet));
    send.addEventListener("click", () => {
      if (!socket.send({ type: "superchat", tier, text: input.value })) return toast("接続中です…");
      close(sheet);
      confetti(40);
      buzz([20, 20, 60]);
    });
  }

  // ---- 応援バブル(ときどきふわっと出てくる) ----
  const cheerLayer = h("div", { class: "cheer-layer" });
  function spawnCheer() {
    const presentingNow = game?.scene === "lt" && game.lineup[game.lt.index]?.playerId === myId;
    if (document.visibilityState === "visible" && game?.scene !== "bingo" && !presentingNow && cheerLayer.childElementCount < 2) {
      const c = CHEERS[Math.floor(Math.random() * CHEERS.length)];
      const b = h("button", { type: "button", class: "cheer-bubble" }, h("span", { class: "cheer-emoji" }, c.emoji), h("span", {}, c.text), h("small", {}, "タップで送る"));
      b.style.left = `${8 + Math.random() * 50}%`;
      b.addEventListener("click", () => {
        if (!socket.send({ type: "cheer", cheerId: c.id })) return toast("接続中です…");
        b.classList.add("sent");
        burst(b, 14);
        buzz([15, 30, 15]);
        setTimeout(() => b.remove(), 500);
      });
      b.addEventListener("animationend", (ev) => {
        if (ev.animationName === "cheerfloat") b.remove();
      });
      cheerLayer.append(b);
    }
    setTimeout(spawnCheer, 12000 + Math.random() * 16000);
  }
  setTimeout(spawnCheer, justCheckedIn ? 6000 : 3000);

  // ---- ポイント演出 ----
  function pointsFx(delta: number, reason: string) {
    const f = h("div", { class: "pts-pop" }, `+${delta}`, h("small", {}, reason));
    pointsEl.append(f);
    f.addEventListener("animationend", () => f.remove());
    pop(pointsEl);
  }

  // ---- フィード ----
  function addFeed(item: FeedItem) {
    const p = item.playerId ? players.get(item.playerId) : undefined;
    const row =
      item.kind === "system"
        ? h("li", { class: "feed-item system" }, item.text)
        : h(
            "li",
            { class: "feed-item comment" },
            avatar(p ?? { name: "?", icon: null }, 28),
            h("div", { class: "feed-body" }, h("span", { class: "feed-name" }, p?.name ?? "?"), h("span", { class: "feed-text" }, item.text)),
            h("time", {}, timeLabel(item.at)),
          );
    feedList.prepend(row);
    while (feedList.children.length > 60) feedList.lastElementChild!.remove();
  }

  // ---- メッセージ ----
  function setGame(g: PublicGame, now: number, initial = false) {
    const prev = game;
    game = g;
    clock.sync(now);
    renderScene();
    bingo.game(g, initial);
    if (prev && prev.scene !== g.scene) buzz(20);
    if (g.scene === "kanpai" && g.kanpaiAt && g.kanpaiAt > clock.now() && (!prev || prev.kanpaiAt !== g.kanpaiAt)) kanpaiCountdown(g.kanpaiAt);
    photoBtn.hidden = g.scene === "bingo" && g.phase === "playing";
    const presenting = isPresenting();
    if (presenting !== playRoot.classList.contains("presenting")) {
      playRoot.classList.toggle("presenting", presenting);
      if (presenting) {
        layer.replaceChildren();
        cheerLayer.replaceChildren();
        hype.el.replaceChildren();
        document.querySelectorAll(".prep-screen").forEach((e) => e.remove());
        window.scrollTo(0, 0);
      }
    }
    // 自分の出番があるときは LT準備ボタンを目立たせる
    prepBtn.classList.toggle("mine", myEntries(g, myId).length > 0);
  }

  function kanpaiCountdown(at: number) {
    const tick = () => {
      const left = Math.ceil((at - clock.now()) / 1000);
      if (left > 0) {
        overlay("start", [bigWord(String(left), "count-word")], 900, "from-player");
        buzz(30);
        setTimeout(tick, Math.max(100, at - clock.now() - (left - 1) * 1000));
      } else {
        overlay("bingo", [h("div", { class: "kanpai-big" }, "🍻"), h("p", { class: "overlay-sub" }, "かんぱーい！！")], 2600, "from-player");
      }
    };
    tick();
  }

  function onMessage(msg: ServerMessage) {
    switch (msg.type) {
      case "snapshot": {
        const first = !gotSnapshot;
        gotSnapshot = true;
        for (const p of msg.players) players.set(p.id, p);
        // 自分が最後の1人だった
        if (first && justCheckedIn && msg.players.length > 0 && msg.players.every((p) => p.checkedIn)) celebrateAllIn();
        feedList.replaceChildren();
        for (const item of msg.feed.slice(-60)) addFeed(item);
        setGame(msg.game, msg.now, true);
        break;
      }
      case "player": {
        const before = [...players.values()].every((p) => p.checkedIn);
        players.set(msg.player.id, msg.player);
        const after = players.size > 0 && [...players.values()].every((p) => p.checkedIn);
        if (!before && after) celebrateAllIn();
        break;
      }
      case "points": {
        const p = players.get(msg.playerId);
        if (p) p.points = msg.points;
        if (msg.playerId === myId) {
          points = msg.points;
          renderPoints();
          pointsFx(msg.delta, msg.reason);
        }
        break;
      }
      case "feed":
        addFeed(msg.item);
        break;
      case "stamp":
        if (!isPresenting()) floatStamp(layer, msg.stamp, players.get(msg.playerId), 20);
        break;
      case "cheer": {
        const c = CHEERS.find((x) => x.id === msg.cheerId);
        if (c && msg.playerId !== myId && !isPresenting()) floatStamp(layer, c.emoji, players.get(msg.playerId));
        break;
      }
      case "game":
        setGame(msg.game, msg.now);
        break;
      case "announce":
        if (!msg.text.includes(me.player.name) && !isPresenting()) hype.push(msg.text, msg.tone);
        break;
      case "reset":
        store.remove(TOKEN_KEY);
        api(`/api/rooms/main/logout`, { method: "POST" }).finally(() => location.reload());
        break;
      case "error":
        toast(msg.message);
        break;
    }
    bingo.onMessage(msg);
  }

  /** 全員そろった！(最後の人は自分の WELCOME が終わってから) */
  function celebrateAllIn() {
    const n = players.size;
    setTimeout(() => {
      buzz([60, 40, 60, 40, 200]);
      overlay("get", [h("p", { class: "allin-kicker" }, `${n} / ${n}`), bigWord("全員集合!!", "allin-word"), h("p", { class: "overlay-sub" }, "やったー！！スクリーンを見て！")], 4200, "from-player allin");
      confetti(160);
    }, 4200);
  }

  socket = connect(`/api/rooms/main/ws?token=${encodeURIComponent(token)}`, onMessage, (ok) => {
    if (ok && status.classList.contains("off")) void checkVersion();
    status.textContent = ok ? "● 接続中" : "○ 再接続中…";
    status.classList.toggle("off", !ok);
  });

  const loop = () => {
    bingo.tick();
    updateTimers();
    if (game?.scene === "lt") presenter.tick();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  const switchBtn = h("button", { type: "button", class: "btn btn-ghost switch-user" }, "別の人として入り直す");
  switchBtn.addEventListener("click", async () => {
    store.remove(TOKEN_KEY);
    await api(`/api/rooms/main/logout`, { method: "POST" }).catch(() => undefined);
    location.reload();
  });

  const playRoot = h(
    "div",
    { class: "play" },
    ticker(`${EVENT.title} ✦ スタンプ連打でアゲてこ ✦ ${EVENT.hashtag}`),
    header,
    h("main", { class: "play-main" }, sceneBox, h("h2", { class: "section feed-title" }, "みんなの声"), feedList, switchBtn),
    h("footer", { class: "dock" }, stampBar, commentForm),
    layer,
    cheerLayer,
    hype.el,
    toastEl,
  );
  show(playRoot);

  if (justCheckedIn) overlay("get", [bigWord("WELCOME", "welcome-word"), avatar(me.player, 130, { flip: "once" }), h("p", { class: "overlay-sub" }, `${me.player.name} さん チェックイン！`)], 3800, "from-player");
}

main();
