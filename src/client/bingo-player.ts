/** 参加者画面のビンゴ部分(カード選択 → 数字表示・カード・景品) */
import { cardStatus } from "../shared/bingo";
import { CARD_CHOICES, type Card, type ClientMessage, type MeResponse, type PublicGame, type ServerMessage } from "../shared/types";
import { renderCard, staticCard } from "./card";
import { api, buzz, burst, h } from "./common";
import { bigWord, close, confetti, countdownBar, type Clock, type Hype, NumberDisplay, overlay } from "./fx";
import { openPrizeGallery, prizeIcon } from "./common";
import { colorNumber } from "./numfont";

export interface BingoCtx {
  me: MeResponse;
  token: string;
  send(msg: ClientMessage): boolean;
  toast(msg: string): void;
  hype: Hype;
  clock: Clock;
}

export function createBingoPlayer(ctx: BingoCtx) {
  const el = h("section", { class: "bingo-player" });
  let game: PublicGame | null = null;
  let card: Card | null = ctx.me.card;
  let manual = new Set(ctx.me.manual);
  let prizePref = ctx.me.prizePref;
  let prizeId = ctx.me.prizeId;
  let wasReach = false;
  let wasBingo = false;
  let prizeSheet: HTMLElement | null = null;
  let pendingDraw = false;
  let pendingGame: PublicGame | null = null;

  // ---- いまの数字 ----
  const display = new NumberDisplay();
  const cd = countdownBar();
  const nowLabel = h("div", { class: "now-label" });
  const nowCount = h("div", { class: "now-count" });
  const nowPanel = h("section", { class: "now" }, h("div", { class: "now-top" }, nowLabel, nowCount), display.el, cd.el);

  const cardHint = h("p", { class: "hint center" });
  const prizeList = h("div", { class: "prizes" });
  const prizeTitle = h("h2", { class: "section" }, "狙う景品をえらぶ");
  const prizeSection = h("section", { class: "prize-section" }, prizeTitle, h("p", { class: "hint on-dark-hint" }, "ビンゴしたらワンタップでGET。景品は早い者勝ち！写真タップで大きく"), prizeList);
  let view: ReturnType<typeof renderCard> | null = null;

  function pop(e: HTMLElement) {
    e.classList.remove("pop");
    void e.offsetWidth;
    e.classList.add("pop");
  }

  // ---- カード選択 ----
  function renderSelect() {
    const choices = ctx.me.choices ?? [];
    let current = 0;
    const track = h("div", { class: "carousel" });
    const dots = h("div", { class: "dots" });
    choices.forEach((c, i) => {
      track.append(h("div", { class: "slide" }, h("div", { class: "slide-label" }, "CARD", colorNumber(i + 1), "/", colorNumber(CARD_CHOICES)), staticCard(c)));
      const dot = h("button", { type: "button", class: "dot", "aria-label": `カード${i + 1}` });
      dot.addEventListener("click", () => track.children[i].scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }));
      dots.append(dot);
    });
    const setCurrent = (i: number) => {
      current = i;
      [...dots.children].forEach((d, j) => d.classList.toggle("active", j === i));
    };
    setCurrent(0);
    const errorText = h("p", { class: "error-text" });
    const decide = h("button", { type: "button", class: "btn btn-primary btn-block" }, "このカードにする");
    let armed: number | null = null;
    let armTimer: number | undefined;
    const disarm = () => {
      armed = null;
      decide.textContent = "このカードにする";
      decide.classList.remove("armed");
    };
    track.addEventListener(
      "scroll",
      () => {
        const i = Math.round(track.scrollLeft / track.clientWidth);
        if (i !== current && i >= 0 && i < choices.length) setCurrent(i);
        if (armed !== null && armed !== current) disarm();
      },
      { passive: true },
    );
    decide.addEventListener("click", async () => {
      if (armed !== current) {
        armed = current;
        decide.replaceChildren(`CARD ${current + 1} で決定！`, h("small", { class: "btn-sub" }, "もう一度タップで確定"));
        decide.classList.add("armed");
        buzz(10);
        clearTimeout(armTimer);
        armTimer = window.setTimeout(disarm, 4000);
        return;
      }
      clearTimeout(armTimer);
      decide.disabled = true;
      try {
        const me = await api<MeResponse>(`/api/rooms/main/card`, { method: "POST", token: ctx.token, json: { index: current } });
        card = me.card;
        renderPlay();
      } catch (e) {
        errorText.textContent = e instanceof Error ? e.message : "選択に失敗しました";
        decide.disabled = false;
        disarm();
      }
    });
    el.replaceChildren(
      h("h2", { class: "title on-dark holo-text" }, "運命のカードをえらべ"),
      h("p", { class: "hint center on-dark-hint" }, "← スワイプで5枚を見比べ → 変更はできません"),
      track,
      dots,
      h("div", { class: "panel-pad" }, errorText, decide),
    );
  }

  // ---- プレイ ----
  function renderPlay() {
    if (!card) return renderSelect();
    const c = card;
    view = renderCard(c, {
      onTap: (n, cell) => {
        if (!game?.allowManual || game.phase !== "playing") {
          ctx.toast(game?.phase === "lobby" ? "スタートしたら数字が自動で開くよ" : "数字は自動で開くよ");
          return;
        }
        if (game.drawn.includes(n)) return;
        const on = !manual.has(n);
        if (on) manual.add(n);
        else manual.delete(n);
        ctx.send({ type: "mark", number: n, on });
        refresh(true);
        if (on) pop(cell);
      },
    });
    el.replaceChildren(nowPanel, view.el, cardHint, prizeSection);
    renderNow();
    refresh(false);
    renderPrizes();
  }

  function refresh(fx: boolean) {
    if (!card || !view) return;
    const c = card;
    const drawn = new Set(game?.drawn ?? []);
    const allowManual = !!game?.allowManual;
    const st = cardStatus(c, (n) => drawn.has(n) || (allowManual && manual.has(n)));
    const open = new Set(c.flat().filter((n, i) => n !== 0 && st.open.has(i)));
    const fresh = view.update(open, st.reachCells, new Set(st.bingoLines.flat()));
    if (fx) {
      for (const n of fresh) {
        const cell = view.cells[c.flat().indexOf(n)];
        pop(cell);
        burst(cell, 16);
      }
      if (fresh.length && drawn.has(fresh[0])) {
        buzz([20, 30, 20]);
        ctx.hype.push("ヒット！！", "hot");
      }
    }
    const isBingo = st.bingoLines.length > 0;
    const isReach = !isBingo && st.reachLines.length > 0;
    if (fx && isReach && !wasReach) overlay("reach", [bigWord("REACH!!", "reach-word"), h("p", { class: "overlay-sub" }, st.reachLines.length > 1 ? "ダブルリーチ！あと1つ！" : "あと1つでビンゴ！")], 2200, "from-player");
    if (fx && isBingo && !wasBingo) {
      overlay("bingo", [bigWord("BINGO", "bingo-word"), h("p", { class: "overlay-sub" }, "おめでとう！！")], 2600, "from-player");
      setTimeout(renderPrizes, 2700);
    }
    wasReach = isReach;
    wasBingo = isBingo;
    cardHint.textContent = !game || game.phase === "lobby" ? "スタートしたら、出た数字が自動で開くよ" : allowManual ? "自動で開く＋タップで自分でも開けるよ(プロト)" : "出た数字は自動で開くよ";
  }

  function renderNow() {
    if (!game) return;
    const g = game;
    const last = g.drawn[g.drawn.length - 1] ?? null;
    nowCount.replaceChildren(g.drawn.length ? h("span", {}, colorNumber(g.drawn.length), h("small", {}, " / 75")) : "");
    nowLabel.textContent =
      g.phase === "lobby"
        ? "まもなくビンゴ開始！カードを確認しよう"
        : g.phase === "finished"
          ? "ビンゴおしまい！おつかれさま🎉"
          : g.waiting.length
            ? `BINGO！ 景品えらび中… (${g.waiting.length}人)`
            : g.hold
              ? "一時停止中"
              : last
                ? "いまの数字"
                : "まもなくスタート！";
    if (last && !display.el.classList.contains("rolling") && !display.el.childElementCount) display.set(last);
    if (!last) display.set(null);
    nowPanel.classList.toggle("paused", g.waiting.length > 0 || g.hold);
  }

  function renderPrizes() {
    if (!game) return;
    const prizes = game.prizes;
    prizeSection.hidden = prizes.length === 0;
    const won = prizeId ? prizes.find((z) => z.id === prizeId) : null;
    prizeTitle.textContent = won ? "GETした景品" : "狙う景品をえらぶ";
    prizeList.replaceChildren(
      ...(won
        ? [h("div", { class: "prize won" }, prizeIcon(won), h("span", { class: "prize-name" }, won.name), h("span", { class: "prize-badge" }, "GET!"))]
        : prizes.map((z, i) => {
            // 画像タップで大きく、下のボタンで「狙う」
            const img = h("button", { type: "button", class: "pc-img", "aria-label": `${z.name}を大きく見る` }, prizeIcon(z, "pc-icon"), h("span", { class: "pc-zoom" }, "🔍"));
            img.addEventListener("click", () => openPrizeGallery(prizes, i, { pref: prizePref, onPick: pick }));
            const pickBtn = h("button", { type: "button", class: "pc-pick" }, z.id === prizePref ? "✓ 狙い中" : "🎯 狙う");
            pickBtn.addEventListener("click", () => {
              pick(z.id);
              if (prizePref) burst(pickBtn, 8);
            });
            if (z.remaining <= 0) pickBtn.setAttribute("disabled", "");
            return h(
              "div",
              { class: `pcard${z.id === prizePref ? " pref" : ""}${z.remaining <= 0 ? " soldout" : ""}` },
              img,
              z.tier ? h("small", { class: `prize-tier t-${z.tier}` }, z.tier) : "",
              h("b", { class: "pc-name" }, z.name),
              h("span", { class: "prize-left" }, z.remaining <= 0 ? "なくなりました" : `のこり ${z.remaining}/${z.total}`),
              pickBtn,
            );
          })),
    );
    const iWon = game.winners.includes(ctx.me.player.id);
    if (iWon && !prizeId && prizes.some((z) => z.remaining > 0)) openPrizeSheet();
    else if (prizeSheet) {
      close(prizeSheet);
      prizeSheet = null;
    }
  }

  function pick(id: string) {
    prizePref = prizePref === id ? null : id;
    ctx.send({ type: "prizePref", prizeId: prizePref });
    renderPrizes();
  }

  function openPrizeSheet() {
    if (!game) return;
    const body = h("div", { class: "sheet-list" });
    const sorted = [...game.prizes].sort((a, b) => (a.id === prizePref ? -1 : b.id === prizePref ? 1 : 0));
    for (const z of sorted) {
      const b = h(
        "button",
        { type: "button", class: `prize big${z.id === prizePref ? " pref" : ""}${z.remaining <= 0 ? " soldout" : ""}`, ...(z.remaining <= 0 ? { disabled: "" } : {}) },
        prizeIcon(z),
        h("span", { class: "prize-name" }, z.tier ? h("small", { class: `prize-tier t-${z.tier}` }, z.tier) : "", z.name),
        h("span", { class: "prize-left" }, z.remaining <= 0 ? "なくなりました" : `のこり ${z.remaining}`),
        h("span", { class: "prize-get" }, "GET!"),
      );
      b.addEventListener("click", () => {
        ctx.send({ type: "claim", prizeId: z.id });
        b.classList.add("claiming");
      });
      body.append(b);
    }
    const sheet = h("div", { class: "sheet from-player" }, h("div", { class: "sheet-inner" }, bigWord("BINGO", "sheet-word"), h("p", { class: "sheet-title" }, "景品をえらんでGET！早い者勝ち！"), body));
    if (prizeSheet) prizeSheet.replaceWith(sheet);
    else document.body.append(sheet);
    prizeSheet = sheet;
  }

  function setGame(g: PublicGame) {
    const prev = game;
    game = g;
    if (prev?.phase === "lobby" && g.phase === "playing") overlay("start", [bigWord("START!!", "start-word")], 1800, "from-player");
    renderNow();
    refresh(!!prev);
    renderPrizes();
  }

  if (card) renderPlay();
  else renderSelect();

  return {
    el,
    /** ゲーム状態(抽選中の着地待ちを考慮して反映) */
    game(g: PublicGame, initial = false) {
      if (initial) display.el.replaceChildren();
      if (pendingDraw) pendingGame = g;
      else setGame(g);
    },
    onMessage(msg: ServerMessage) {
      switch (msg.type) {
        case "draw":
          pendingDraw = true;
          display.roll(msg.number, () => {
            pendingDraw = false;
            if (pendingGame) {
              setGame(pendingGame);
              pendingGame = null;
            }
            for (const hy of msg.hype) if (!hy.text.includes(ctx.me.player.name)) ctx.hype.push(hy.text, hy.tone);
          });
          break;
        case "bingo":
          for (const id of msg.playerIds) if (id !== ctx.me.player.id) setTimeout(() => confetti(40), 1500);
          break;
        case "prize":
          if (msg.playerId === ctx.me.player.id) {
            prizeId = msg.prizeId;
            const z = game?.prizes.find((x) => x.id === msg.prizeId);
            overlay("get", [bigWord("GET!!", "get-word"), h("p", { class: "overlay-prize" }, `${z?.emoji ?? "🎁"} ${z?.name ?? ""}`)], 2600, "from-player");
            renderPrizes();
          }
          break;
        case "error":
          prizeSheet?.querySelectorAll(".claiming").forEach((b) => b.classList.remove("claiming"));
          break;
      }
    },
    tick() {
      if (game) cd.update(game.phase === "playing" && !game.hold ? game.nextDrawAt : null, game.intervalMs, ctx.clock.now());
    },
  };
}
