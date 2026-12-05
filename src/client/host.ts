/**
 * 投影画面(主催者)。シーン: 歓談 / LT / 乾杯 / 休憩 / ビンゴ / 締め
 * URL: /host#key=主催者キー   操作だけのリモコン: /host#remote
 */
import qrcode from "qrcode-generator";
import { CHEERS, EVENT, PRIZES, SCHEDULE } from "../seed/event";
import {
  SCENES,
  SUPERCHAT_TIERS,
  type FeedItem,
  type PhotoItem,
  type PrizeInput,
  type PublicGame,
  type PublicPlayer,
  type Scene,
  type ServerMessage,
  type XPost,
  type XStatus,
  type LtEntry,
} from "../shared/types";
import { $, avatar, connect, floatStamp, h, overrides, store, ticker, timeLabel, type Socket } from "./common";
import { Crowd } from "./crowd";
import { bigWord, Clock, close, confetti, countdownBar, Hype, LETTERS, NumberDisplay, overlay } from "./fx";
import { prizeIcon } from "./common";
import { colorNumber, eventLogo, glyph, numbersLogo, titleLogo } from "./numfont";
import * as sfx from "./sound";
import { checkVersion, startAutoUpdate } from "./autoupdate";
import { renderSlideInto, uploadPdf } from "./slides";
import { resolveSlide, slidePagesOf } from "../shared/lt";

startAutoUpdate({ jitterMs: 0 });

const KEY = "numbers2026:host";
const hashParams = new URLSearchParams(location.hash.slice(1));
const hashKey = hashParams.get("key");
if (hashKey) store.set(KEY, hashKey);
const remote = location.hash.includes("remote");
if (hashKey) history.replaceState(null, "", location.pathname + (remote ? "#remote" : ""));
const hostKey = overrides.hostKey ?? hashKey ?? store.get(KEY);

const app = $("#app");
const joinUrl = overrides.joinUrl ?? `${location.origin}/`;

if (!hostKey) {
  const input = h("input", { type: "password", id: "host-key", placeholder: "主催者キー" });
  const btn = h("button", { type: "button", class: "btn btn-primary" }, "開く");
  btn.addEventListener("click", () => {
    store.set(KEY, input.value.trim());
    location.reload();
  });
  app.replaceChildren(h("div", { class: "panel center" }, h("p", {}, "主催者キーを入れてください"), h("div", { class: "field" }, input), btn));
} else {
  start(hostKey);
}

function qrSvg(text: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
}

const PRIZE_EMOJIS = ["🎁", "🏆", "🎮", "🍣", "🍺", "🎧", "📱", "💴", "🧸", "🍰", "🎟️", "✈️", "💐", "👟"];
const FLY_COLORS = ["#ff2bd6", "#00c2ff", "#8a5bff", "#ff6a00", "#12c48a", "#ff1f4b"];
const PHOTO_MS = 8000;

function start(key: string) {
  const players = new Map<string, PublicPlayer>();
  let game: PublicGame | null = null;
  let socket: Socket;
  const clock = new Clock();
  const hype = new Hype();
  const crowd = new Crowd();

  const qrBig = h("div", { class: "qr" });
  qrBig.innerHTML = qrSvg(joinUrl);
  const qrMini = () => {
    const q = h("div", { class: "qr qr-mini" });
    q.innerHTML = qrBig.innerHTML;
    return q;
  };

  const status = h("span", { class: "status" });
  const clockEl = h("span", { class: "hb-clock" });
  const countEl = h("span", { class: "hb-count" });
  const sceneLabel = h("span", { class: "hb-scene" });
  const demoBadge = h("span", { class: "hb-demo", hidden: "" }, "DEMO");
  const topbar = h("header", { class: "hostbar" }, numbersLogo("hb-logo"), h("span", { class: "hb-title" }, EVENT.title), sceneLabel, demoBadge, h("span", { class: "hb-spacer" }), countEl, clockEl, status);

  const layer = h("div", { class: "float-layer" });
  const danmaku = h("div", { class: "danmaku" });
  const photoStage = h("div", { class: "photo-stage" });
  const xLane = h("div", { class: "x-lane", "aria-live": "polite" });
  const scLane = h("div", { class: "sc-lane" });
  const checkinStage = h("div", { class: "checkin-stage" });
  // 景品紹介(主催者操作で投影画面に出す)
  const prizeStage = h("div", { class: "pshow", hidden: "" });
  let prizeStageSig = "";
  function renderPrizeShow() {
    if (!game) return;
    const ps = game.prizeShow;
    const sig = JSON.stringify([ps, game.prizes.map((z) => z.remaining)]);
    if (sig === prizeStageSig) return;
    const wasOpen = !prizeStage.hidden;
    prizeStageSig = sig;
    prizeStage.hidden = !ps.open;
    if (!ps.open) return;
    const prizes = game.prizes;
    const tier = (z: (typeof prizes)[number]) => (z.tier ? h("span", { class: `prize-tier t-${z.tier}` }, z.tier) : "");
    const left = (z: (typeof prizes)[number]) => (z.remaining <= 0 ? "なくなりました" : `のこり ${z.remaining} / ${z.total}`);
    if (ps.index === null) {
      const total = prizes.reduce((n, z) => n + z.total, 0);
      prizeStage.replaceChildren(
        h("h1", { class: "pshow-title holo-text" }, "BINGO 景品"),
        h("p", { class: "pshow-sub" }, `全${total}個・ビンゴした人から早い者勝ち！`),
        h(
          "div",
          { class: "pshow-grid" },
          ...prizes.map((z, i) => {
            const it = h("div", { class: `sc-item${z.remaining <= 0 ? " soldout" : ""}` }, prizeIcon(z, "sc-img"), tier(z), h("b", {}, z.name), h("small", {}, `×${z.total}`));
            it.style.animationDelay = `${i * 0.07}s`;
            return it;
          }),
        ),
      );
    } else {
      const z = prizes[ps.index];
      if (!z) return;
      prizeStage.replaceChildren(
        h(
          "div",
          { class: "pshow-one" },
          prizeIcon(z, "pshow-img"),
          h("div", { class: "pshow-info" }, tier(z), h("h1", {}, z.name), z.note ? h("p", { class: "pshow-note" }, z.note) : "", h("p", { class: "pshow-left" }, left(z)), h("p", { class: "pshow-count" }, `${ps.index + 1} / ${prizes.length}`)),
        ),
      );
    }
    if (!wasOpen) sfx.chime();
  }

  // ================= 歓談(idle) =================
  const scheduleList = h("ol", { class: "schedule" });
  const cheerBoard = h("div", { class: "cheer-board" });
  const idleCount = h("div", { class: "idle-count" });
  const idlePanel = h(
    "section",
    { class: "scene-panel idle-panel" },
    h(
      "div",
      { class: "idle-info" },
      h("p", { class: "idle-event" }, EVENT.title),
      eventLogo("idle-logo"),
      h("div", { class: "idle-join" }, h("div", { class: "qr-frame" }, qrBig), h("div", {}, h("p", { class: "idle-join-title" }, "スマホで参加！"), h("p", { class: "join-tag" }, EVENT.hashtag), idleCount)),
    ),
    h("div", { class: "idle-side" }, h("h2", { class: "section" }, "タイムテーブル"), scheduleList, h("h2", { class: "section" }, "みんなの応援"), cheerBoard),
  );

  function renderSchedule() {
    const d = new Date(clock.now());
    const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    let cur = -1;
    SCHEDULE.forEach((s, i) => {
      if (s.time <= hm) cur = i;
    });
    scheduleList.replaceChildren(
      ...SCHEDULE.map((s, i) => h("li", { class: i === cur ? "now" : i < cur ? "done" : "" }, h("time", {}, s.time), h("span", {}, s.title))),
    );
  }

  function renderCheers() {
    if (!game) return;
    const counts = game.totals.cheers;
    const list = CHEERS.map((c) => ({ ...c, n: counts[c.id] ?? 0 }))
      .filter((c) => c.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, 6);
    const max = Math.max(1, ...list.map((c) => c.n));
    cheerBoard.replaceChildren(
      ...(list.length
        ? list.map((c) => {
            const bar = h("div", { class: "cb-bar" });
            bar.style.width = `${(c.n / max) * 100}%`;
            return h("div", { class: "cb-row" }, h("span", { class: "cb-label" }, `${c.emoji} ${c.text}`), h("div", { class: "cb-track" }, bar), h("b", {}, String(c.n)));
          })
        : [h("p", { class: "hint on-dark-hint" }, "スマホにふわっと出てくる応援ボタンを押してね！")]),
    );
  }

  // ================= LT =================
  const ltKicker = h("p", { class: "lt-kicker" }, "🎤 NOW ON STAGE");
  const ltTitle = h("h1", { class: "lt-title" });
  const ltSpeaker = h("p", { class: "lt-speaker" });
  const ltTimer = h("div", { class: "lt-timer" });
  const ltSlide = h("div", { class: "lt-slide" });
  const ltPanel = h("section", { class: "scene-panel lt-panel" }, h("div", { class: "lt-head" }, h("div", {}, ltKicker, ltTitle, ltSpeaker), ltTimer), ltSlide);
  let renderedSlide = "";
  /** 表示中の PDF のページ数(ページ送りの上限に使う) */
  let pdfPages: number | null = null;

  function renderLt() {
    if (!game) return;
    const g = game;
    const e = g.lineup[g.lt.index];
    const speaker = e?.playerId ? players.get(e.playerId) : undefined;
    const talk = e?.playerId ? g.talks[e.playerId] : undefined;
    const title = talk?.title || e?.title || "LT";
    ltTitle.textContent = title;
    ltSpeaker.replaceChildren(...(speaker ? [avatar(speaker, 30), " "] : []), speaker?.name ?? e?.speaker ?? "");
    const r = resolveSlide(g, g.lt.index);
    const key = `${g.lt.index}:${g.lt.slide}:${r?.key ?? "none"}`;
    if (key === renderedSlide) return;
    renderedSlide = key;
    pdfPages = slidePagesOf(r);
    renderSlideInto(ltSlide, r, g.lt.slide, {
      pageLabel: true,
      placeholder: () => h("div", { class: "lt-placeholder" }, h("p", {}, speaker?.name ?? e?.speaker ?? ""), h("h2", {}, title)),
    }).then((n) => {
      if (n === null || r?.kind !== "pdf") return;
      pdfPages = n;
      // 主催者の差し替えPDFはページ数をサーバーにも教える(手元操作の上限に使う)
      const ov = e ? g.slides[e.id] : undefined;
      if (e && !talk?.slide && ov?.kind === "pdf" && ov.pages !== n) socket.send({ type: "host:ltpages", id: e.id, pages: n });
    });
  }


  // ================= 乾杯・休憩・締め =================
  const kanpaiBig = h("div", { class: "kanpai-stage" });
  const kanpaiPanel = h("section", { class: "scene-panel kanpai-panel" }, kanpaiBig);
  const breakTimer = h("div", { class: "break-timer" });
  const breakPanel = h("section", { class: "scene-panel break-panel" }, h("p", { class: "lt-kicker" }, "BREAK TIME"), h("h1", { class: "break-title" }, "☕ 休憩中"), breakTimer, h("p", { class: "break-sub" }, "写真📷やコメントを送ってね"));
  const endingPanel = h("section", { class: "scene-panel ending-panel" });
  // 写真撮影: バナーの世界観で、文字はくっきり描き直す
  const photoMembers = h("div", { class: "ph-members" });
  const photoPanel = h(
    "section",
    { class: "scene-panel photo-panel" },
    h("div", { class: "ph-bg" }),
    h("div", { class: "ph-sparkle" }),
    h(
      "div",
      { class: "ph-center" },
      h("p", { class: "ph-event" }, EVENT.title),
      eventLogo("ph-logo"),
      h("p", { class: "ph-date" }, "2026.12.2", h("small", {}, " (WED) "), "TOKYO"),
      h("p", { class: "ph-catch" }, "忘年会ですが、せっかく集まるので ", h("b", {}, "本気のLTってやつ"), "をやりましょう"),
    ),
    photoMembers,
  );
  function renderPhoto() {
    const list = [...players.values()].filter((p) => p.checkedIn);
    const size = list.length > 30 ? 52 : 64;
    photoMembers.replaceChildren(...list.map((p) => avatar(p, size, { flip: "none" })));
  }

  function renderEnding() {
    if (!game) return;
    const t = game.totals;
    const top = [...players.values()].sort((a, b) => b.points - a.points).slice(0, 10);
    const stat = (label: string, n: number) => h("div", { class: "end-stat" }, glyph(String(n), "holo"), h("span", {}, label));
    const cheers = CHEERS.map((c) => ({ ...c, n: t.cheers[c.id] ?? 0 }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 8);
    const max = Math.max(1, ...cheers.map((c) => c.n));
    endingPanel.replaceChildren(
      h("h1", { class: "end-title holo-text" }, "THANK YOU!!"),
      h("div", { class: "end-stats" }, stat("チェックイン", t.checkins), stat("スタンプ", t.stamps), stat("コメント", t.comments), stat("スパチャ", t.superchats)),
      h(
        "div",
        { class: "end-cols" },
        h(
          "div",
          {},
          h("h2", { class: "section" }, "応援ランキング"),
          ...cheers.map((c) => {
            const bar = h("div", { class: "cb-bar" });
            bar.style.width = `${(c.n / max) * 100}%`;
            return h("div", { class: "cb-row" }, h("span", { class: "cb-label" }, `${c.emoji} ${c.text}`), h("div", { class: "cb-track" }, bar), h("b", {}, String(c.n)));
          }),
        ),
        h(
          "div",
          {},
          h("h2", { class: "section" }, "ドパドパポイント TOP10"),
          h("ol", { class: "rank" }, ...top.map((p, i) => h("li", {}, h("b", { class: "rank-no" }, String(i + 1)), avatar(p, 40), h("span", {}, p.name), h("b", { class: "rank-pt" }, `${p.points}pt`)))),
        ),
      ),
      h("p", { class: "end-photo" }, "📷 このあと集合写真！"),
    );
  }

  // ================= ビンゴ =================
  const display = new NumberDisplay();
  const cd = countdownBar();
  const stateLabel = h("div", { class: "stage-label" });
  const drawnCount = h("div", { class: "drawn-count" });
  const board = h("div", { class: "board" });
  const boardCells = new Map<number, HTMLElement>();
  LETTERS.forEach((l, r) => {
    board.append(h("div", { class: `board-head h${r}` }, glyph(l, "holo")));
    for (let i = 1; i <= 15; i++) {
      const n = r * 15 + i;
      const c = h("div", { class: "board-cell", "aria-label": String(n) }, glyph(String(n), "board-num"));
      boardCells.set(n, c);
      board.append(c);
    }
  });
  const reachList = h("div", { class: "reach-list" });
  const reachCount = h("span", { class: "reach-count" });
  const prizeBoard = h("div", { class: "prize-board" });
  const cardCount = h("p", { class: "bingo-cards" });
  // 開始前は景品をドーンと見せる(クリックで大きく)
  const showcase = h("div", { class: "showcase" });
  let showcaseSig = "";
  const bingoPanel = h(
    "section",
    { class: "scene-panel host-stage" },
    h("section", { class: "stage-main" }, h("div", { class: "stage-top" }, titleLogo("stage-logo"), h("div", { class: "stage-qr" }, qrMini(), h("span", {}, "途中参加OK")), drawnCount), stateLabel, showcase, display.el, cd.el, board),
    h("section", { class: "stage-side" }, h("h2", { class: "section" }, "リーチ ", reachCount), reachList, h("h2", { class: "section" }, "景品"), prizeBoard),
  );

  function renderBingo() {
    if (!game) return;
    const g = game;
    drawnCount.replaceChildren(g.drawn.length ? h("span", {}, colorNumber(g.drawn.length), h("small", {}, " / 75")) : "");
    const last = g.drawn[g.drawn.length - 1];
    for (const [n, c] of boardCells) {
      c.classList.toggle("on", g.drawn.includes(n));
      c.classList.toggle("last", n === last);
    }
    stateLabel.textContent =
      g.phase === "lobby"
        ? "BINGO TIME！ スマホでカードを選んでね"
        : g.phase === "finished"
          ? "ビンゴおしまい！"
          : g.waiting.length
            ? "BINGO！景品えらび中…"
            : g.hold
              ? "一時停止中"
              : g.drawn.length
                ? "いまの数字"
                : "まもなくスタート！";
    if (last && !display.el.classList.contains("rolling") && !display.el.childElementCount) display.set(last);
    if (!last) display.set(null);
    const lobby = g.phase === "lobby";
    showcase.hidden = !lobby;
    display.el.hidden = lobby;
    cd.el.hidden = lobby;
    board.hidden = lobby;
    const sig = JSON.stringify(g.prizes.map((z) => [z.id, z.remaining]));
    if (lobby && sig !== showcaseSig) {
      showcaseSig = sig;
      showcase.replaceChildren(
        ...g.prizes.map((z, i) => {
          const b = h("button", { type: "button", class: "sc-item" }, prizeIcon(z, "sc-img"), z.tier ? h("span", { class: `prize-tier t-${z.tier}` }, z.tier) : "", h("b", {}, z.name), h("small", {}, `×${z.total}`));
          b.style.animationDelay = `${i * 0.08}s`;
          b.addEventListener("click", () => socket.send({ type: "host:prizeshow", open: true, index: i }));
          return b;
        }),
      );
    }
    reachCount.textContent = `${g.reach.length}人`;
    // 人数が多いほどアイコンを小さく、それでも入らない分は「+N人」
    const rn = g.reach.length;
    const rs = rn <= 6 ? 56 : rn <= 12 ? 44 : rn <= 24 ? 34 : 28;
    const max = rn <= 24 ? rn : 30;
    reachList.classList.toggle("dense", rn > 12);
    reachList.replaceChildren(
      ...g.reach.slice(0, max).map((id) => h("div", { class: "reach-p" }, avatar(players.get(id) ?? { name: "?", icon: null }, rs), rn <= 12 ? h("span", {}, players.get(id)?.name ?? "?") : "")),
      ...(rn > max ? [h("div", { class: "reach-more" }, `+${rn - max}人`)] : []),
    );
    prizeBoard.replaceChildren(
      ...g.prizes.map((z) =>
        h(
          "div",
          { class: `pb${z.remaining <= 0 ? " soldout" : ""}` },
          prizeIcon(z, "pb-emoji"),
          h("div", { class: "pb-body" }, h("span", { class: "pb-name" }, z.tier ? h("small", { class: `prize-tier t-${z.tier}` }, z.tier) : "", z.name), h("span", { class: "pb-left" }, z.remaining <= 0 ? "完売！" : `のこり ${z.remaining}/${z.total}`)),
          h("div", { class: "pb-winners" }, ...z.winners.map((id) => avatar(players.get(id) ?? { name: "?", icon: null }, 32))),
        ),
      ),
    );
    renderWaiting();
  }

  let waitingEl: HTMLElement | null = null;
  function renderWaiting() {
    if (!game) return;
    const ids = game.scene === "bingo" ? game.waiting : [];
    if (!ids.length) {
      if (waitingEl) close(waitingEl);
      waitingEl = null;
      return;
    }
    const list = h(
      "div",
      { class: "winner-list" },
      ...ids.map((id) => {
        const p = players.get(id);
        return h("div", { class: "winner" }, avatar(p ?? { name: "?", icon: null }, 110), h("span", { class: "winner-name" }, p?.name ?? "?"), h("span", { class: "winner-state" }, "景品えらび中…"));
      }),
    );
    const content = h("div", { class: "overlay-inner" }, bigWord("BINGO", "bingo-word"), list, h("p", { class: "overlay-sub" }, "みんなが景品を選んだら再開します"));
    if (!waitingEl) {
      waitingEl = h("div", { class: "overlay overlay-bingo stay from-host" }, content);
      document.body.append(waitingEl);
      confetti(160);
    } else waitingEl.replaceChildren(content);
  }

  // ================= シーン切り替え =================
  const panels: Record<Scene, HTMLElement> = { idle: idlePanel, lt: ltPanel, bingo: bingoPanel, kanpai: kanpaiPanel, break: breakPanel, ending: endingPanel, photo: photoPanel };
  const root = h(
    "div",
    { class: `host${remote ? " remote" : ""}` },
    ticker(`${EVENT.title} ✦ ${EVENT.hashtag} ✦ スタンプ待ってる ✦ NUMBERS`),
    topbar,
    crowd.el,
    ...Object.values(panels),
    photoStage,
    xLane,
    scLane,
    danmaku,
    layer,
    checkinStage,
    prizeStage,
    hype.el,
  );

  function renderScene() {
    if (!game) return;
    const g = game;
    for (const [id, el] of Object.entries(panels)) el.hidden = id !== g.scene;
    root.dataset.scene = g.scene;
    sceneLabel.textContent = SCENES.find((s) => s.id === g.scene)?.label ?? "";
    demoBadge.hidden = g.demo === "off";
    demoBadge.textContent = g.demo === "auto" ? "DEMO 自動進行中" : "DEMO にぎやかし中";
    if (g.scene === "lt") renderLt();
    if (g.scene === "bingo") renderBingo();
    if (g.scene === "ending") renderEnding();
    if (g.scene === "photo") renderPhoto();
    if (g.scene === "idle") {
      renderSchedule();
      renderCheers();
    }
    renderWaiting();
    renderCounts();
    renderPrizeShow();
    controls.update(g);
  }

  function renderCounts() {
    const list = [...players.values()];
    const n = list.filter((p) => p.checkedIn).length;
    countEl.textContent = `👥 ${n} / ${list.length}`;
    idleCount.replaceChildren(glyph(String(n), "holo"), h("span", {}, `人 チェックイン / ${list.length}人`));
  }

  // 全員そろった瞬間のお祝い(その場でチェックインが続いて全員になったときだけ。読み直しでは出さない)
  let allInShown = false;
  // もう全員そろっているときは、投影画面で A キーを押すと出せる
  document.addEventListener("keydown", (ev) => {
    if ((ev.key === "a" || ev.key === "A") && !(ev.target as HTMLElement).closest("input, textarea, select")) maybeAllIn(true);
  });
  function maybeAllIn(force = false) {
    const list = [...players.values()].filter((p) => !force || p.checkedIn);
    if (!force && (allInShown || !list.length || list.some((p) => !p.checkedIn))) return;
    if (force && document.querySelector(".allin")) return;
    allInShown = true;
    const grid = h("div", { class: "allin-grid" }, ...list.map((p, i) => {
      const a = h("div", { class: "allin-av" }, avatar(p, 92));
      a.style.setProperty("--d", `${0.6 + i * 0.05}s`);
      return a;
    }));
    sfx.fanfare();
    setTimeout(() => sfx.kanpai(), 1600);
    overlay("get", [h("p", { class: "allin-kicker" }, `${list.length} / ${list.length}`), bigWord("全員集合!!", "allin-word"), h("p", { class: "overlay-sub" }, "みんな来てくれてありがとう！やったー！！"), grid], 10000, "allin");
    confetti(260);
    setTimeout(() => confetti(200), 2500);
    setTimeout(() => confetti(200), 5500);
  }

  // ================= 出来事 =================
  // チェックイン: 1人ずつ大きく紹介してから群衆に加える
  const checkinQueue: string[] = [];
  let checkinBusy = false;
  function queueCheckin(id: string) {
    checkinQueue.push(id);
    if (!checkinBusy) nextCheckin();
  }
  function nextCheckin() {
    const id = checkinQueue.shift();
    if (!id) {
      checkinBusy = false;
      maybeAllIn();
      return;
    }
    checkinBusy = true;
    const p = players.get(id);
    if (!p) return nextCheckin();
    sfx.chime();
    const card = h("div", { class: "checkin-card" }, h("p", { class: "checkin-kicker" }, "WELCOME!!"), avatar(p, 180, { flip: "once" }), h("p", { class: "checkin-name" }, `${p.name} さん`), h("p", { class: "checkin-sub" }, "チェックイン！"));
    checkinStage.append(card);
    confetti(30);
    // 最初はナンバー → 1.6秒後に裏返って写真
    const ms = checkinQueue.length > 5 ? 2200 : checkinQueue.length > 2 ? 3200 : 4200;
    setTimeout(() => {
      card.classList.add("out");
      setTimeout(() => card.remove(), 500);
      crowd.add(p);
      nextCheckin();
    }, ms);
  }

  function addFeed(item: FeedItem, animate: boolean) {
    if (!animate || item.kind !== "comment") return;
    const p = item.playerId ? players.get(item.playerId) : undefined;
    // 群衆が見えているシーンでは吹き出し、それ以外は横に流す
    const crowdVisible = game && ["idle", "kanpai", "break"].includes(game.scene);
    if (crowdVisible && item.playerId && crowd.say(item.playerId, [item.text])) return;
    flyComment(item.text, p);
  }

  let lane = 0;
  function flyComment(text: string, p: PublicPlayer | undefined) {
    const el = h("div", { class: "fly" }, p ? avatar(p, 40) : null, h("span", {}, text));
    el.style.setProperty("--c", FLY_COLORS[lane % FLY_COLORS.length]);
    el.style.top = `${14 + (lane % 6) * 12}%`;
    lane++;
    danmaku.append(el);
    el.addEventListener("animationend", () => el.remove());
  }

  function onCheer(playerId: string, cheerId: string) {
    const c = CHEERS.find((x) => x.id === cheerId);
    if (!c) return;
    const crowdVisible = game && ["idle", "kanpai", "break"].includes(game.scene);
    if (crowdVisible && crowd.say(playerId, [h("span", { class: "bubble-emoji" }, c.emoji), c.text], "cheer", 5000)) return;
    floatStamp(layer, c.emoji, players.get(playerId));
  }

  function onSuperchat(playerId: string, tier: number, text: string) {
    const t = SUPERCHAT_TIERS.find((x) => x.tier === tier) ?? SUPERCHAT_TIERS[0];
    const p = players.get(playerId);
    sfx.coin();
    const card = h(
      "div",
      { class: `sc-card tier${t.tier}` },
      h("div", { class: "sc-top" }, p ? avatar(p, 40) : null, h("div", { class: "sc-who" }, h("b", {}, p?.name ?? "?"), h("span", { class: "sc-amount" }, t.label))),
      text ? h("p", { class: "sc-text" }, text) : null,
    );
    card.style.setProperty("--c", t.color);
    scLane.prepend(card);
    while (scLane.children.length > 4) scLane.lastElementChild!.remove();
    if (t.tier >= 4) confetti(60);
    setTimeout(() => {
      card.classList.add("out");
      setTimeout(() => card.remove(), 500);
    }, 5000 + t.tier * 2500);
  }

  // 写真
  const photoQueue: PhotoItem[] = [];
  let photoBusy = false;
  function queuePhoto(ph: PhotoItem) {
    photoQueue.push(ph);
    if (!photoBusy) nextPhoto();
  }
  function nextPhoto() {
    const ph = photoQueue.shift();
    if (!ph || game?.scene === "bingo" || game?.scene === "lt") {
      photoBusy = false;
      photoQueue.length = 0;
      return;
    }
    photoBusy = true;
    const p = players.get(ph.playerId);
    const card = h("figure", { class: "polaroid" }, h("img", { src: ph.url, alt: "" }), h("figcaption", {}, p ? avatar(p, 32) : null, h("span", {}, p?.name ?? "")));
    card.style.setProperty("--tilt", `${(Math.random() - 0.5) * 10}deg`);
    photoStage.append(card);
    setTimeout(() => {
      card.classList.add("out");
      setTimeout(() => card.remove(), 600);
      nextPhoto();
    }, PHOTO_MS);
  }

  // Xの投稿
  const xQueue: XPost[] = [];
  let xCurrent: { post: XPost; el: HTMLElement; timer: number } | null = null;
  function queueX(posts: XPost[]) {
    xQueue.push(...posts);
    if (xQueue.length > 30) xQueue.splice(0, xQueue.length - 30);
    if (!xCurrent) nextX();
  }
  function nextX() {
    const post = xQueue.shift();
    if (!post) {
      xCurrent = null;
      return;
    }
    const hide = h("button", { type: "button", class: "x-hide", title: "この投稿を流さない" }, "×");
    hide.addEventListener("click", () => socket.send({ type: "host:xhide", id: post.id }));
    const el = h(
      "article",
      { class: "x-card" },
      h(
        "header",
        {},
        post.avatar ? h("img", { class: "x-avatar", src: post.avatar, alt: "", referrerpolicy: "no-referrer" }) : null,
        h("div", { class: "x-who" }, h("b", {}, post.name), h("span", {}, `@${post.username}`)),
        h("span", { class: "x-logo", "aria-label": "X" }, "𝕏"),
      ),
      h("p", { class: "x-text" }, post.text),
      post.media ? h("img", { class: "x-media", src: post.media, alt: "", referrerpolicy: "no-referrer" }) : null,
      hide,
    );
    xLane.append(el);
    const timer = window.setTimeout(dropX, xQueue.length > 4 ? 5000 : 9000);
    xCurrent = { post, el, timer };
  }
  function dropX() {
    if (!xCurrent) return;
    const el = xCurrent.el;
    clearTimeout(xCurrent.timer);
    el.classList.add("out");
    setTimeout(() => el.remove(), 500);
    nextX();
  }

  // 乾杯カウントダウン
  let kanpaiShown: number | null = null;
  function runKanpai(at: number) {
    if (kanpaiShown === at) return;
    kanpaiShown = at;
    const step = () => {
      const left = Math.ceil((at - clock.now()) / 1000);
      if (left > 0) {
        kanpaiBig.replaceChildren(h("p", { class: "lt-kicker" }, "グラスを持って！"), bigWord(String(left), "count-word"));
        sfx.tick();
        setTimeout(step, Math.max(100, at - clock.now() - (left - 1) * 1000));
      } else {
        kanpaiBig.replaceChildren(h("div", { class: "kanpai-big" }, "🍻"), h("h1", { class: "kanpai-title holo-text" }, "かんぱーい！！"));
        sfx.kanpai();
        confetti(200);
      }
    };
    step();
  }

  // ================= メッセージ =================
  let pendingDraw = false;
  let pendingGame: { game: PublicGame; now: number } | null = null;

  function setGame(g: PublicGame, now: number) {
    const prev = game;
    game = g;
    clock.sync(now);
    if (prev?.phase === "lobby" && g.phase === "playing") {
      overlay("start", [bigWord("START!!", "start-word")], 2200, "from-host");
      sfx.fanfare();
    }
    if (g.scene === "kanpai" && g.kanpaiAt) runKanpai(g.kanpaiAt);
    if (g.scene === "kanpai" && !g.kanpaiAt) kanpaiBig.replaceChildren(h("div", { class: "kanpai-big" }, "🍻"), h("h1", { class: "kanpai-title holo-text" }, "乾杯の準備！"));
    renderScene();
  }

  function onMessage(msg: ServerMessage) {
    switch (msg.type) {
      case "snapshot":
        players.clear();
        for (const p of msg.players) players.set(p.id, p);
        crowd.set(msg.players);
        display.el.replaceChildren();
        setGame(msg.game, msg.now);
        break;
      case "player":
        players.set(msg.player.id, msg.player);
        renderCounts();
        if (game?.scene === "bingo") renderBingo();
        break;
      case "checkin":
        if (game) game.totals.checkins++;
        queueCheckin(msg.playerId);
        break;
      case "points": {
        const p = players.get(msg.playerId);
        if (p) p.points = msg.points;
        break;
      }
      case "feed":
        if (game && msg.item.kind === "comment") game.totals.comments++;
        addFeed(msg.item, true);
        break;
      case "stamp":
        if (game) game.totals.stamps++;
        floatStamp(layer, msg.stamp, players.get(msg.playerId), 60);
        crowd.jump(msg.playerId);
        sfx.pop();
        break;
      case "cheer":
        if (game) {
          game.totals.cheers[msg.cheerId] = (game.totals.cheers[msg.cheerId] ?? 0) + 1;
          if (game.scene === "idle") renderCheers();
        }
        onCheer(msg.playerId, msg.cheerId);
        sfx.pop();
        break;
      case "superchat":
        if (game) game.totals.superchats++;
        onSuperchat(msg.playerId, msg.tier, msg.text);
        break;
      case "game":
        if (pendingDraw) pendingGame = msg;
        else setGame(msg.game, msg.now);
        if (game?.scene === "idle") renderCheers();
        break;
      case "draw":
        pendingDraw = true;
        sfx.drumroll(2200);
        display.roll(
          msg.number,
          () => {
            pendingDraw = false;
            sfx.ding();
            if (pendingGame) {
              setGame(pendingGame.game, pendingGame.now);
              pendingGame = null;
            }
            for (const hy of msg.hype) hype.push(hy.text, hy.tone);
          },
          2200,
        );
        break;
      case "reach":
        setTimeout(() => {
          sfx.reach();
          for (const id of msg.playerIds) {
            const p = players.get(id);
            overlay("reach", [bigWord("REACH!!", "reach-word"), h("div", { class: "overlay-who" }, avatar(p ?? { name: "?", icon: null }, 90), h("span", {}, p?.name ?? ""))], 2000, "from-host");
          }
        }, 2300);
        break;
      case "bingo":
        setTimeout(() => sfx.fanfare(), 2300);
        break;
      case "prize":
        sfx.coin();
        break;
      case "photo":
        queuePhoto(msg.photo);
        break;
      case "xposts":
        queueX(msg.posts);
        break;
      case "xhide": {
        const i = xQueue.findIndex((p) => p.id === msg.id);
        if (i >= 0) xQueue.splice(i, 1);
        if (xCurrent?.post.id === msg.id) dropX();
        break;
      }
      case "xstatus":
        controls.renderX(msg.x);
        break;
      case "announce":
        hype.push(msg.text, msg.tone);
        break;
      case "reset":
        location.reload();
        break;
    }
  }

  const controls = buildControls();
  root.append(controls.el);

  socket = connect(`/api/rooms/main/ws?host=${encodeURIComponent(key)}`, onMessage, (ok) => {
    if (ok && status.classList.contains("off")) void checkVersion();
    status.textContent = ok ? "●" : "○ 再接続中…";
    status.classList.toggle("off", !ok);
  });

  // キーボード(プレゼンのリモコンも ← → / PageUp PageDown を送る)
  document.addEventListener("keydown", (ev) => {
    if (!game || (ev.target as HTMLElement).closest("input, textarea, select")) return;
    if (game.scene === "lt") {
      if (["ArrowRight", "PageDown", " ", "Enter"].includes(ev.key)) {
        if (pdfPages === null || game.lt.slide < pdfPages) socket.send({ type: "host:lt", slide: game.lt.slide + 1 });
        ev.preventDefault();
      }
      if (["ArrowLeft", "PageUp", "Backspace"].includes(ev.key)) {
        socket.send({ type: "host:lt", slide: game.lt.slide - 1 });
        ev.preventDefault();
      }
    }
  });

  let lastMinute = -1;
  const loop = () => {
    if (game) {
      cd.update(game.phase === "playing" && !game.hold ? game.nextDrawAt : null, game.intervalMs, clock.now());
      const now = clock.now();
      const d = new Date(now);
      clockEl.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      if (d.getMinutes() !== lastMinute) {
        lastMinute = d.getMinutes();
        if (game.scene === "idle") renderSchedule();
      }
      const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
      if (game.lt.timerEndsAt) {
        const left = Math.max(0, game.lt.timerEndsAt - now);
        ltTimer.textContent = fmt(left);
        ltTimer.classList.toggle("urgent", left < 60000);
        ltTimer.hidden = false;
      } else ltTimer.hidden = true;
      breakTimer.textContent = game.breakEndsAt ? fmt(Math.max(0, game.breakEndsAt - now)) : "";
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  app.replaceChildren(root);

  // ================= 操作パネル =================
  function buildControls() {
    const panel = h("div", { class: "ctrl-panel", ...(remote ? {} : { hidden: "" }) });
    const toggle = h("button", { type: "button", class: "ctrl-toggle", "aria-label": "主催者メニュー" }, "⚙️");
    toggle.addEventListener("click", () => (panel.hidden = !panel.hidden));
    const send = (m: Parameters<Socket["send"]>[0]) => socket.send(m);

    // シーン
    const sceneBtns = SCENES.map((s) => {
      const b = h("button", { type: "button", class: "scene-btn" }, s.label);
      b.addEventListener("click", () => {
        if (s.id === "kanpai") send({ type: "host:scene", scene: "kanpai" });
        else send({ type: "host:scene", scene: s.id });
      });
      return { id: s.id, b };
    });
    const sceneBox = h("div", { class: "ctrl-box" }, h("h3", {}, "シーン"), h("div", { class: "scene-btns" }, ...sceneBtns.map((x) => x.b)));

    // 音
    const soundBtn = h("button", { type: "button", class: "btn btn-sub btn-small" }, "🔇 音を出す");
    soundBtn.addEventListener("click", async () => {
      await sfx.enableSound(!sfx.soundEnabled());
      soundBtn.textContent = sfx.soundEnabled() ? "🔊 音あり" : "🔇 音を出す";
      if (sfx.soundEnabled()) sfx.chime();
    });
    const vol = h("input", { type: "range", min: "0", max: "1", step: "0.05", value: "0.6", id: "ctrl-vol", "aria-label": "音量" });
    vol.addEventListener("input", () => sfx.setVolume(Number(vol.value)));
    const soundBox = h("div", { class: "ctrl-box" }, h("h3", {}, "音(投影PCで)"), h("div", { class: "row" }, soundBtn, vol));

    // LT
    const ltSel = h("select", { id: "ctrl-lt", class: "ctrl-select" });
    const entryLabel = (g: PublicGame, i: number) => {
      const e = g.lineup[i];
      const who = e?.playerId ? players.get(e.playerId)?.name : e?.speaker;
      const t = (e?.playerId && g.talks[e.playerId]?.title) || e?.title;
      return `${i + 1}. ${t ?? ""}${who ? ` / ${who}` : ""}`;
    };
    let lineupSig = "";

    // LTの順番と登壇者(参加者を割り当てると、その人のスマホが発表モードになり、準備したスライドが映る)
    const luRows = h("div", { class: "lu-rows" });
    let luDirty = false;
    const luRow = (e?: LtEntry) => {
      const sel = h("select", { class: "lu-player", "aria-label": "登壇者" }, h("option", { value: "" }, "(参加者以外)"));
      for (const p of players.values()) sel.append(h("option", { value: p.id }, p.name));
      sel.value = e?.playerId ?? "";
      const title = h("input", { type: "text", class: "lu-title", placeholder: "タイトル", maxlength: "60", value: e?.title ?? "" });
      const speaker = h("input", { type: "text", class: "lu-speaker", placeholder: "登壇者名(参加者以外のとき)", maxlength: "40", value: e?.speaker ?? "" });
      const min = h("input", { type: "number", class: "lu-min", min: "1", max: "30", value: String(e?.minutes ?? 5), "aria-label": "分" });
      const up = h("button", { type: "button", class: "lu-btn", "aria-label": "上へ" }, "↑");
      const down = h("button", { type: "button", class: "lu-btn", "aria-label": "下へ" }, "↓");
      const del = h("button", { type: "button", class: "lu-btn", "aria-label": "削除" }, "×");
      const row = h("div", { class: "lu-row" }, h("div", { class: "lu-line" }, sel, min, up, down, del), h("div", { class: "lu-line" }, title, speaker));
      if (e) row.dataset.id = e.id;
      const dirty = () => (luDirty = true);
      [sel, title, speaker, min].forEach((x) => x.addEventListener("input", dirty));
      up.addEventListener("click", () => {
        row.previousElementSibling?.before(row);
        dirty();
      });
      down.addEventListener("click", () => {
        row.nextElementSibling?.after(row);
        dirty();
      });
      del.addEventListener("click", () => {
        row.remove();
        dirty();
      });
      luRows.append(row);
    };
    const luAdd = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "＋ 枠を追加");
    luAdd.addEventListener("click", () => {
      luRow();
      luDirty = true;
    });
    const luSave = h("button", { type: "button", class: "btn btn-sub btn-small" }, "順番を保存");
    luSave.addEventListener("click", () => {
      const lineup: LtEntry[] = [...luRows.children].map((r) => ({
        id: (r as HTMLElement).dataset.id ?? "",
        playerId: (r.querySelector(".lu-player") as HTMLSelectElement).value || null,
        title: (r.querySelector(".lu-title") as HTMLInputElement).value,
        speaker: (r.querySelector(".lu-speaker") as HTMLInputElement).value,
        minutes: Number((r.querySelector(".lu-min") as HTMLInputElement).value),
      }));
      send({ type: "host:lineup", lineup });
      luDirty = false;
      luSave.textContent = "保存しました";
      setTimeout(() => (luSave.textContent = "順番を保存"), 1500);
    });
    const lineupBox = h(
      "details",
      { class: "slide-box" },
      h("summary", {}, "LTの順番と登壇者"),
      h("p", { class: "hint" }, "登壇者に参加者を選ぶと、その人のスマホが発表モード(◀ ▶ と残り時間)になり、「🎤 LT準備」で用意したスライドが映ります。"),
      luRows,
      h("div", { class: "row" }, luAdd, luSave),
    );
    ltSel.addEventListener("change", () => {
      slideState.textContent = "";
      slideState.classList.remove("error-text");
      if (game) controls.update(game);
    });
    const prev = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "◀ 前");
    const next = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "次 ▶");
    prev.addEventListener("click", () => game && send({ type: "host:lt", slide: game.lt.slide - 1 }));
    next.addEventListener("click", () => game && (pdfPages === null || game.lt.slide < pdfPages) && send({ type: "host:lt", slide: game.lt.slide + 1 }));
    const timerBtn = h("button", { type: "button", class: "btn btn-sub btn-small" }, "⏱ タイマー開始");
    timerBtn.addEventListener("click", () => send({ type: "host:lt", timer: game?.lt.timerEndsAt ? "stop" : "start" }));
    const ltGo = h("button", { type: "button", class: "btn btn-primary btn-small" }, "このLTを映す");
    ltGo.addEventListener("click", () => {
      send({ type: "host:lt", index: Number(ltSel.value) });
      send({ type: "host:scene", scene: "lt" });
    });
    const slideNo = h("span", { class: "hint" });
    // スライドの差し替え(選択中のLTに対して)
    const slideState = h("p", { class: "hint slide-state" });
    const pdfInput = h("input", { type: "file", accept: "application/pdf,.pdf", id: "ctrl-pdf", class: "visually-hidden" });
    const pdfBtn = h("label", { for: "ctrl-pdf", class: "btn btn-sub btn-small" }, "📄 PDFをアップロード");
    const gUrl = h("input", { type: "url", id: "ctrl-gslides", class: "ctrl-input", placeholder: "GoogleスライドのURL" });
    const gImport = h("button", { type: "button", class: "btn btn-sub btn-small" }, "取り込む(おすすめ)");
    const gEmbed = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "埋め込みで使う");
    const sReset = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "差し替えをやめる");
    const ltId = () => game?.lineup[Number(ltSel.value)]?.id ?? "";
    const k = encodeURIComponent(key);
    const busy = (msg: string) => {
      slideState.textContent = msg;
      slideState.classList.remove("error-text");
    };
    const fail = (e: unknown) => {
      slideState.textContent = `⚠ ${e instanceof Error ? e.message : e}`;
      slideState.classList.add("error-text");
    };
    const post = async (path: string, body?: unknown, method = "POST") => {
      const res = await fetch(`/api/admin/slides/${ltId()}${path}?key=${k}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `失敗しました (${res.status})`);
    };
    pdfInput.addEventListener("change", async () => {
      const file = pdfInput.files?.[0];
      pdfInput.value = "";
      if (!file) return;
      try {
        await uploadPdf(ltId(), file, key, (d, t) => busy(`アップロード中… ${d}/${t}MB`));
        busy("アップロードしました");
      } catch (e) {
        fail(e);
      }
    });
    gImport.addEventListener("click", async () => {
      busy("Googleスライドを取り込み中…(数十秒かかることがあります)");
      try {
        await post("/google", { url: gUrl.value });
        busy("取り込みました");
      } catch (e) {
        fail(e);
      }
    });
    gEmbed.addEventListener("click", () => post("/embed", { url: gUrl.value }).then(() => busy("埋め込みにしました"), fail));
    sReset.addEventListener("click", () => post("", undefined, "DELETE").then(() => busy("シードのスライドに戻しました"), fail));
    const slideBox = h(
      "details",
      { class: "slide-box" },
      h("summary", {}, "スライドを差し替える(選択中のLT)"),
      h("div", { class: "row" }, pdfBtn, pdfInput),
      h("div", { class: "x-form" }, gUrl, gImport, gEmbed),
      h("p", { class: "hint" }, "Googleスライドは共有を「リンクを知っている全員」にしてから。取り込むとPDFになり、← → でページ送り・スタンプも重なります。アニメーションや動画を使うなら「埋め込み」(ページ送りはスライド側をクリックして操作)。"),
      h("div", { class: "row" }, sReset),
    );
    const ltBox = h("div", { class: "ctrl-box" }, h("h3", {}, "LT"), lineupBox, ltSel, h("div", { class: "row" }, ltGo, prev, next, slideNo), h("div", { class: "row" }, timerBtn), h("p", { class: "hint" }, "投影画面で ← → / PageUp PageDown でもページ送り"), slideState, slideBox);

    // 休憩・乾杯
    const brSel = h("select", { id: "ctrl-break", class: "ctrl-select" }, ...[5, 10, 15].map((m) => h("option", { value: String(m) }, `${m}分`)));
    brSel.value = "10";
    const brGo = h("button", { type: "button", class: "btn btn-sub btn-small" }, "☕ 休憩タイマー開始");
    brGo.addEventListener("click", () => send({ type: "host:break", minutes: Number(brSel.value) }));
    const kpGo = h("button", { type: "button", class: "btn btn-primary btn-small" }, "🍻 乾杯カウントダウン");
    kpGo.addEventListener("click", () => send({ type: "host:kanpai" }));
    const evBox = h("div", { class: "ctrl-box" }, h("h3", {}, "乾杯・休憩"), h("div", { class: "row" }, kpGo), h("div", { class: "row" }, brSel, brGo));

    // ビンゴ
    const startBtn = h("button", { type: "button", class: "btn btn-primary btn-small" }, "🎰 ビンゴ スタート！");
    startBtn.addEventListener("click", () => send({ type: "host:start" }));
    const holdBtn = h("button", { type: "button", class: "btn btn-sub btn-small" }, "一時停止");
    holdBtn.addEventListener("click", () => send({ type: "host:hold", hold: !game?.hold }));
    const releaseBtn = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "景品えらびを待たずに再開");
    releaseBtn.addEventListener("click", () => send({ type: "host:release" }));
    const interval = h("select", { id: "ctrl-interval", class: "ctrl-select" });
    for (const s of [5, 7, 9, 12, 15, 20]) interval.append(h("option", { value: String(s * 1000) }, `${s}秒ごと`));
    interval.addEventListener("change", () => send({ type: "host:interval", ms: Number(interval.value) }));
    const rows = h("div", { class: "prize-rows" });
    const addRow = (z?: PrizeInput) => {
      const emoji = h("select", { class: "pr-emoji", "aria-label": "絵文字" });
      for (const e of PRIZE_EMOJIS) emoji.append(h("option", { value: e }, e));
      emoji.value = z?.emoji && PRIZE_EMOJIS.includes(z.emoji) ? z.emoji : "🎁";
      const name = h("input", { type: "text", class: "pr-name", placeholder: "景品名", maxlength: "30", value: z?.name ?? "" });
      const total = h("input", { type: "number", class: "pr-total", min: "1", max: "99", value: String(z?.total ?? 1), "aria-label": "個数" });
      const del = h("button", { type: "button", class: "pr-del", "aria-label": "削除" }, "×");
      const row = h("div", { class: "prize-row" }, emoji, name, total, del);
      if (z?.id) row.dataset.id = z.id;
      del.addEventListener("click", () => row.remove());
      rows.append(row);
    };
    const saveBtn = h("button", { type: "button", class: "btn btn-sub btn-small" }, "景品を保存");
    saveBtn.addEventListener("click", () => {
      send({
        type: "host:prizes",
        prizes: [...rows.children].map((r) => ({
          id: (r as HTMLElement).dataset.id,
          emoji: (r.querySelector(".pr-emoji") as HTMLSelectElement).value,
          name: (r.querySelector(".pr-name") as HTMLInputElement).value,
          total: Number((r.querySelector(".pr-total") as HTMLInputElement).value),
        })),
      });
      prizesLoaded = false;
    });
    const addBtn = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "＋ 追加");
    addBtn.addEventListener("click", () => addRow());
    const prizeDetails = h("details", {}, h("summary", {}, `景品の編集(シード: ${PRIZES.length}件)`), rows, h("div", { class: "row" }, addBtn, saveBtn));
    const bingoBox = h("div", { class: "ctrl-box" }, h("h3", {}, "ビンゴ"), h("div", { class: "row" }, startBtn, holdBtn, releaseBtn), h("div", { class: "row" }, interval), prizeDetails);
    let prizesLoaded = false;
    let lastLtIndex = -1;

    // X
    const xQuery = h("input", { type: "text", id: "ctrl-xquery", class: "ctrl-input", placeholder: EVENT.hashtag, maxlength: "100" });
    const xOn = h("input", { type: "checkbox", id: "ctrl-xon" });
    const xNg = h("input", { type: "text", id: "ctrl-xng", class: "ctrl-input", placeholder: "NGワード(カンマ区切り)" });
    const xState = h("p", { class: "hint x-state" });
    const xSave = h("button", { type: "button", class: "btn btn-sub btn-small" }, "Xの設定を保存");
    xSave.addEventListener("click", () => {
      send({ type: "host:x", query: xQuery.value, enabled: xOn.checked, ng: xNg.value.split(/[,、\n]/).map((w) => w.trim()).filter(Boolean) });
    });
    const xBox = h("div", { class: "ctrl-box" }, h("h3", {}, "Xの投稿を流す"), h("div", { class: "x-form" }, xQuery, h("label", { class: "x-toggle", for: "ctrl-xon" }, xOn, "流す"), xNg, xSave), xState);
    let xLoaded = false;

    // データ
    const statsLink = h("a", { href: `/api/admin/stats?key=${encodeURIComponent(key)}`, target: "_blank", rel: "noopener", class: "btn btn-ghost btn-small" }, "📊 集計を見る");
    const csvLink = h("a", { href: `/api/admin/export?kind=all&key=${encodeURIComponent(key)}`, class: "btn btn-ghost btn-small" }, "⬇ 記録CSV");
    const remoteLink = h("a", { href: `/host#remote`, target: "_blank", rel: "noopener", class: "btn btn-ghost btn-small" }, "📱 リモコン画面");
    const resetInput = h("input", { type: "text", id: "ctrl-reset", class: "ctrl-input", placeholder: "RESET と入力" });
    const resetBtn = h("button", { type: "button", class: "btn btn-ghost btn-small danger" }, "練習データをリセット");
    resetBtn.addEventListener("click", () => {
      if (resetInput.value.trim() !== "RESET") {
        resetInput.focus();
        resetInput.placeholder = "RESET と入力してから押してね";
        return;
      }
      send({ type: "host:reset", confirm: "RESET" });
    });
    const demoAuto = h("button", { type: "button", class: "btn btn-primary btn-small" }, "▶ デモ(シーンも自動)");
    demoAuto.addEventListener("click", () => send({ type: "host:demo", mode: "auto" }));
    const demoCrowd = h("button", { type: "button", class: "btn btn-sub btn-small" }, "▶ にぎやかしだけ");
    demoCrowd.addEventListener("click", () => send({ type: "host:demo", mode: "crowd" }));
    const demoOff = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "■ デモ停止");
    demoOff.addEventListener("click", () => send({ type: "host:demo", mode: "off" }));
    const demoState = h("p", { class: "hint" });
    const demoBox = h(
      "div",
      { class: "ctrl-box" },
      h("h3", {}, "デモモード"),
      h("p", { class: "hint" }, "ボットが参加者としてチェックイン・投稿・ビンゴをします(画面を開いている人には成りすましません)。終わったら下のリセットで消せます。"),
      h("div", { class: "row" }, demoAuto, demoCrowd, demoOff),
      demoState,
    );
    const dataBox = h(
      "div",
      { class: "ctrl-box" },
      h("h3", {}, "データ"),
      h("div", { class: "row" }, statsLink, csvLink, remoteLink),
      h("p", { class: "hint" }, "リセットするとチェックイン・ポイント・ビンゴ・投稿がすべて消えます(参加者と景品のシードは残る)"),
      h("div", { class: "row" }, resetInput, resetBtn),
    );

    // 景品紹介
    const psSel = h("select", { id: "ctrl-prize", class: "ctrl-select" });
    const psList = h("button", { type: "button", class: "btn btn-primary btn-small" }, "🎁 一覧を映す");
    const psOne = h("button", { type: "button", class: "btn btn-sub btn-small" }, "この景品を大きく");
    const psPrev = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "◀");
    const psNext = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "▶");
    const psClose = h("button", { type: "button", class: "btn btn-ghost btn-small" }, "閉じる");
    const curIdx = () => game?.prizeShow.index ?? Number(psSel.value);
    psList.addEventListener("click", () => send({ type: "host:prizeshow", open: true, index: null }));
    psOne.addEventListener("click", () => send({ type: "host:prizeshow", open: true, index: Number(psSel.value) }));
    psPrev.addEventListener("click", () => send({ type: "host:prizeshow", open: true, index: curIdx() - 1 }));
    psNext.addEventListener("click", () => send({ type: "host:prizeshow", open: true, index: game?.prizeShow.index === null ? 0 : curIdx() + 1 }));
    psClose.addEventListener("click", () => send({ type: "host:prizeshow", open: false, index: null }));
    psSel.addEventListener("change", () => game?.prizeShow.open && send({ type: "host:prizeshow", open: true, index: Number(psSel.value) }));
    const psState = h("p", { class: "hint" });
    const psBox = h("div", { class: "ctrl-box" }, h("h3", {}, "景品を見せる(どのシーンでも)"), h("div", { class: "row" }, psList, psClose), psSel, h("div", { class: "row" }, psOne, psPrev, psNext), psState);
    let psSig = "";

    panel.append(h("h2", { class: "ctrl-title" }, "主催者メニュー"), sceneBox, psBox, ltBox, evBox, bingoBox, soundBox, demoBox, xBox, dataBox);

    return {
      el: h("div", { class: "ctrl" }, panel, toggle),
      update(g: PublicGame) {
        for (const x of sceneBtns) x.b.classList.toggle("on", x.id === g.scene);
        const ps = JSON.stringify(g.prizes.map((z) => z.name));
        if (ps !== psSig) {
          psSig = ps;
          psSel.replaceChildren(...g.prizes.map((z, i) => h("option", { value: String(i) }, `${z.tier ? `[${z.tier}] ` : ""}${z.name}`)));
        }
        if (g.prizeShow.index !== null) psSel.value = String(g.prizeShow.index);
        psState.textContent = !g.prizeShow.open ? "表示していません" : g.prizeShow.index === null ? "📺 一覧を表示中" : `📺 ${g.prizes[g.prizeShow.index]?.name ?? ""} を表示中`;
        psClose.hidden = !g.prizeShow.open;
        demoState.textContent = g.demo === "off" ? "停止中" : g.demo === "auto" ? "自動進行中(約10分で締めまで進みます)" : "にぎやかし中(シーンは手動)";
        demoOff.hidden = g.demo === "off";
        // 投影中のLTが変わったときだけ選択を合わせる(差し替え先を選んでいる途中で戻さない)
        // LTの選択肢(順番や登壇者が変わったら作り直す)
        const sig = JSON.stringify([g.lineup, Object.fromEntries(Object.entries(g.talks).map(([k, t]) => [k, t.title]))]);
        if (sig !== lineupSig) {
          lineupSig = sig;
          const keep = ltSel.value;
          ltSel.replaceChildren(...g.lineup.map((_, i) => h("option", { value: String(i) }, entryLabel(g, i))));
          ltSel.value = keep && Number(keep) < g.lineup.length ? keep : String(g.lt.index);
          if (!luDirty) {
            luRows.replaceChildren();
            for (const e of g.lineup) luRow(e);
          }
        }
        if (g.lt.index !== lastLtIndex) {
          lastLtIndex = g.lt.index;
          ltSel.value = String(g.lt.index);
        }
        const curPages = slidePagesOf(resolveSlide(g, g.lt.index));
        slideNo.textContent = curPages ? `${g.lt.slide} / ${curPages}` : `${g.lt.slide}`;
        // 選択中のLTのスライドの出どころ
        const si = Number(ltSel.value);
        const se = g.lineup[si];
        const sr = resolveSlide(g, si);
        const fromTalk = !!(se?.playerId && g.talks[se.playerId]?.slide);
        if (!slideState.classList.contains("error-text") && !slideState.textContent?.includes("中…"))
          slideState.textContent = !sr
            ? se?.playerId
              ? "スライド: まだ(登壇者が「🎤 LT準備」で用意します)"
              : "スライド: なし(タイトルだけ表示)"
            : `スライド: ${fromTalk ? "登壇者が準備した " : ""}${sr.kind === "pdf" ? `📄 ${sr.name}${sr.pages ? `(${sr.pages}ページ)` : ""}` : sr.kind === "embed" ? "🔗 埋め込み" : sr.kind === "deck" ? `✨ HTMLデッキ(${sr.count}ステップ)` : `🖼 画像${sr.count}枚`}`;
        timerBtn.textContent = g.lt.timerEndsAt ? "⏹ タイマー停止" : "⏱ タイマー開始";
        startBtn.hidden = g.phase !== "lobby";
        holdBtn.hidden = g.phase !== "playing";
        holdBtn.textContent = g.hold ? "再開する" : "一時停止";
        releaseBtn.hidden = !g.waiting.length;
        if (![...interval.options].some((o) => o.value === String(g.intervalMs))) interval.append(h("option", { value: String(g.intervalMs) }, `${g.intervalMs / 1000}秒ごと`));
        interval.value = String(g.intervalMs);
        if (!prizesLoaded) {
          rows.replaceChildren();
          for (const z of g.prizes) addRow({ id: z.id, name: z.name, emoji: z.emoji, total: z.total });
          prizesLoaded = true;
        }
      },
      renderX(x: XStatus) {
        if (!xLoaded) {
          xQuery.value = x.query || EVENT.hashtag;
          xOn.checked = x.enabled;
          xNg.value = x.ng.join(", ");
          xLoaded = true;
        }
        const t = x.lastPollAt ? new Date(x.lastPollAt).toLocaleTimeString("ja-JP") : null;
        xState.textContent = !x.configured
          ? "サーバーにXのトークンが未設定です(X_BEARER_TOKEN)"
          : x.lastError
            ? `⚠ ${x.lastError}`
            : !x.enabled
              ? "停止中"
              : t
                ? `30秒ごとに取得中 ・ 最終 ${t} ・ 新着 ${x.lastCount}件`
                : "まもなく取得します(投影画面を開いている間だけ)";
        xState.classList.toggle("error-text", !x.configured || !!x.lastError);
      },
    };
  }
}
