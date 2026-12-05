/**
 * オープニングLTのスライド(ぬるぬる動く HTML デッキ)。
 * - 1920x1080 のステージを画面に合わせて拡大縮小
 * - ステップ番号は URL の #N (1始まり)。アプリの LT シーンから埋め込まれ、#N が変わるとアニメーションで遷移
 * - 単体で開いたときは ← → / スペース / クリックで操作
 */
import qrcode from "qrcode-generator";
import { EVENT, PARTICIPANTS, PRIZES, SPONSORS } from "../seed/event";
import { avatar, h } from "../client/common";
import { runDeck, type Slide } from "./runtime";
import { colorNumber, glyph, numbersLogo } from "../client/numfont";

// ---------------- 内容 ----------------
const ME = PARTICIPANTS.find((p) => p.number === "1884");
const JOIN_URL = `${location.origin}/`;


const it = (step: number, ...children: (Node | string)[]) => h("div", { class: "it", "data-s": String(step) }, ...children);
const big = (t: string, cls = "") => h("h1", { class: `big ${cls}`, "data-s": "0" }, t);

function qr(text: string): HTMLElement {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const box = h("div", { class: "qr" });
  box.innerHTML = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  return box;
}

/** 実際のアプリのスクショを重ねて、ステップごとに切り替えるスマホ */
function shotPhone(shots: [number, string][], cls = "") {
  return h("div", { class: `shotp ${cls}` }, h("div", { class: "phone-notch" }), ...shots.map(([s, f]) => h("img", { class: "shot it", "data-s": String(s), src: `./shots/${f}.jpg`, alt: "" })));
}

function phone(...children: (Node | string)[]) {
  return h("div", { class: "phone" }, h("div", { class: "phone-notch" }), h("div", { class: "phone-screen" }, ...children));
}

const SLIDES: Slide[] = [
  {
    id: "title",
    steps: 1,
    build(el) {
      el.append(
        h("p", { class: "t-event it", "data-s": "0" }, EVENT.title),
        h("div", { class: "t-digits" }, ...[..."0123456789"].map((d, i) => {
          const g = colorNumber(d, "t-digit");
          g.style.setProperty("--i", String(i));
          return g;
        })),
        h("p", { class: "t-date it", "data-s": "0" }, "2026.12.2 ", h("small", {}, "(WED)"), " 18:00 OPEN / TOKYO"),
        h("p", { class: "t-catch it", "data-s": "1" }, "忘年会ですが、せっかく集まるので ", h("b", {}, "本気のLTってやつ"), "をやりましょう"),
      );
    },
  },
  {
    id: "phone",
    steps: 3,
    build(el) {
      el.append(
        h("p", { class: "kicker it", "data-s": "0" }, "まずは"),
        big("スマホを出して！", "it"),
        h(
          "div",
          { class: "join" },
          h("div", { class: "join-qr it", "data-s": "1" }, qr(JOIN_URL), h("p", { class: "join-tag" }, EVENT.hashtag)),
          h(
            "div",
            { class: "join-steps" },
            it(1, h("div", { class: "jstep" }, h("i", {}, "1"), "QRを読み込む")),
            it(2, h("div", { class: "jstep" }, h("i", {}, "2"), "自分のアイコンをタップ")),
            it(3, h("div", { class: "jstep" }, h("i", {}, "3"), "スクリーンに", h("br"), "WELCOME!! が出たら成功")),
          ),
          shotPhone([[1, "pick"]], "join-phone"),
        ),
      );
    },
  },
  {
    id: "me",
    steps: 2,
    build(el) {
      const av = ME ? avatar({ name: ME.name, icon: ME.icon, photo: ME.photo }, 360, { flip: "auto" }) : h("div");
      el.append(
        h("p", { class: "kicker it", "data-s": "0" }, "WHO AM I"),
        h("div", { class: "me" }, h("div", { class: "me-av it", "data-s": "0" }, av), h(
          "div",
          { class: "me-text" },
          it(0, h("h1", { class: "me-name" }, ME?.name ?? "ちゃん"), h("p", { class: "me-num" }, "ナンバー ", glyph(ME?.number ?? "1884", "holo me-glyph"))),
          it(1, h("p", { class: "me-line" }, "株式会社LayerX")),
          it(1, h("p", { class: "me-sub" }, "ナンバーズカンファレンス2026 主催")),
        )),
      );
    },
  },
  {
    id: "sponsors",
    steps: 2,
    build(el) {
      el.append(
        h("p", { class: "kicker it", "data-s": "0" }, "THANK YOU"),
        big("スポンサーのみなさま", "it"),
        h("div", { class: "sps" }, ...SPONSORS.map((s, i) => {
          // ナンバーズの人がスポンサーなら、その人のアイコンも
          const who = PARTICIPANTS.find((p) => p.number === s.name);
          const c = h(
            "div",
            { class: `sp it${who ? " has-av" : ""}`, "data-s": "1" },
            who ? avatar({ name: who.name, icon: who.icon, photo: who.photo }, 120, { flip: "auto" }) : "",
            h("div", { class: "sp-body" }, h("small", {}, s.kind), h("b", {}, s.name, h("span", { class: "sama" }, " 様"))),
          );
          c.style.setProperty("--d", `${i * 0.12}s`);
          return c;
        })),
        it(2, h("p", { class: "sp-thanks holo-text" }, "本当にありがとうございます！！")),
      );
    },
  },
  {
    id: "actions",
    steps: 4,
    build(el) {
      const row = (s: number, icon: string, title: string, desc: string) => it(s, h("div", { class: "act" }, h("span", { class: "act-ic" }, icon), h("div", {}, h("b", {}, title), h("span", {}, desc))));
      el.append(
        h("p", { class: "kicker it", "data-s": "0" }, "今日の楽しみ方"),
        big("どんどん送ろう", "it"),
        h(
          "div",
          { class: "acts-wrap" },
          h(
          "div",
          { class: "acts" },
          row(1, "🎉", "スタンプ・コメント", "送るとこのスクリーンに流れます。いま送ってみて！"),
          row(2, "🍺", "応援ボタン", "「ビールうますぎ！」がふわっと出てきたらタップ"),
          row(3, "💸", "LT中はスタンプ連打 & スパチャ", "登壇者を全力でアゲよう（もちろん無料）"),
          row(4, "✨", "ポイント", "送るほど貯まる。締めで TOP10 を発表！"),
          ),
          shotPhone([[0, "play"], [2, "cheer"], [3, "sc"], [4, "play"]], "acts-phone"),
        ),
      );
    },
  },
  {
    id: "bingo",
    steps: 2,
    build(el) {
      const total = PRIZES.reduce((n, z) => n + z.total, 0);
      el.append(
        h("p", { class: "kicker it", "data-s": "0" }, "後半のお楽しみ"),
        h("h1", { class: "big it", "data-s": "0" }, "BINGO ", h("span", { class: "holo-text" }, `景品${total}個`)),
        h("div", { class: "pz" }, ...PRIZES.map((z, i) => {
          const c = h("div", { class: "pz-item it", "data-s": "1" }, h("img", { src: z.image ?? "", alt: "" }), h("small", {}, `×${z.total}`));
          c.style.setProperty("--d", `${i * 0.06}s`);
          return c;
        })),
        it(2, h("p", { class: "pz-note" }, "ビンゴした人から早い者勝ち。狙う景品はスマホで先に選べます")),
      );
    },
  },
  {
    id: "lt",
    steps: 3,
    build(el) {
      el.append(
        h("p", { class: "kicker it", "data-s": "0" }, "LTのみなさまへ"),
        big("手元のスマホで発表できます", "it"),
        h(
          "div",
          { class: "ltg" },
          h(
            "div",
            { class: "ltg-steps" },
            it(1, h("div", { class: "jstep" }, h("i", {}, "1"), "画面右上の「🎤 LT準備」")),
            it(1, h("div", { class: "jstep" }, h("i", {}, "2"), "PDF か Googleスライドを登録して動作確認")),
            it(2, h("div", { class: "jstep" }, h("i", {}, "3"), "出番になると、スマホが ◀ ▶ と残り時間の画面に")),
          ),
          h(
            "div",
            { class: "ltg-phone it", "data-s": "2" },
            phone(h("p", { class: "ph-k" }, "🎤 あなたの出番です！"), h("p", { class: "ph-t" }, "残り 4:32"), h("div", { class: "ph-slide" }, h("span", {}, "3 / 12")), h("div", { class: "ph-nav" }, h("span", {}, "◀"), h("span", { class: "fwd" }, "▶"))),
          ),
        ),
        it(3, h("p", { class: "ltg-note" }, "もちろん、いつものPCでの発表でもOKです！")),
      );
    },
  },
  {
    id: "enjoy",
    steps: 1,
    build(el) {
      el.append(
        h("h1", { class: "enjoy it", "data-s": "0" }, ...[..."楽しもう！"].map((c, i) => {
          const s = h("span", {}, c);
          s.style.setProperty("--i", String(i));
          return s;
        })),
        it(1, h("p", { class: "next" }, "まずは ", h("b", {}, "会場スポンサーLT"), " から！")),
      );
    },
  },
];

runDeck(SLIDES);
