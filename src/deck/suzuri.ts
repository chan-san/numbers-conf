/** SUZURI のグッズ紹介LT(約3分)。opening と同じ仕組みの HTML デッキ */
import { h } from "../client/common";
import { runDeck, type Slide } from "./runtime";

const it = (step: number, ...children: (Node | string)[]) => h("div", { class: "it", "data-s": String(step) }, ...children);
const big = (t: string | Node, cls = "") => h("h1", { class: `big it ${cls}`, "data-s": "0" }, t);
const photo = (src: string, step: number, cls = "") => h("div", { class: `zp it ${cls}`, "data-s": String(step) }, h("img", { src: `./${src}.jpg`, alt: "" }));
/** 目玉のキャラ(三角に目) */
const eyes = (cls = "") => h("div", { class: `zeyes ${cls}` }, h("i"), h("i"));

const SLIDES: Slide[] = [
  {
    id: "z-title",
    say: ["こんにちは！グッズスポンサーの SUZURI by GMOペパボ さんのグッズを紹介します。", "結論から言うと……SUZURIのグッズ、ぜんぶ良すぎます。"],
    steps: 1,
    build(el) {
      el.append(
        h("p", { class: "kicker it", "data-s": "0" }, "グッズスポンサー"),
        h("h1", { class: "z-logo it", "data-s": "0" }, "SUZURI", h("small", {}, " by GMOペパボ")),
        it(1, h("p", { class: "z-catch" }, "のグッズが ", h("b", {}, "ぜんぶ良すぎる"), " 件")),
        eyes("z-peek"),
      );
    },
  },
  {
    id: "z-what",
    say: ["まず、SUZURIってなに？という方へ。", "画像を1枚アップするだけで、Tシャツやマグ、ステッカーなどのグッズが1個から作れます。", "在庫はゼロ。注文が入ってから作って届けてくれます。", "しかも、作ったグッズはそのまま販売もできます。"],
    steps: 3,
    build(el) {
      const card = (s: number, n: string, t: string, d: string) => it(s, h("div", { class: "z-card" }, h("b", { class: "z-n" }, n), h("div", {}, h("p", { class: "z-t" }, t), h("p", { class: "z-d" }, d))));
      el.append(
        h("p", { class: "kicker it", "data-s": "0" }, "SUZURIって？"),
        big("画像1枚で、グッズが作れる"),
        h("div", { class: "z-cards" },
          card(1, "1", "1個から作れる", "Tシャツ・マグ・ステッカー…"),
          card(2, "0", "在庫ゼロ", "注文が入ってから作って届く"),
          card(3, "¥", "売れる", "作ったグッズをそのまま販売"),
        ),
      );
    },
  },
  {
    id: "z-omamori",
    say: ["では実物を見ていきましょう。その1、お守り！", "アクリルでできたお守りです。ひもの結び方まで本格的。", "推しやペットの写真で「健康祈願」なんてお守りも作れちゃいます。"],
    steps: 2,
    build(el) {
      el.append(
        h("div", { class: "z-split" },
          h("div", { class: "z-text" },
            h("p", { class: "kicker it", "data-s": "0" }, "その1"),
            big("お守り"),
            it(1, h("p", { class: "z-say" }, "アクリルのお守り。", h("br"), "ひもまで本格的")),
            it(2, h("p", { class: "z-say" }, "推しの写真で", h("br"), h("b", {}, "「健康祈願」"), "も作れる🐶")),
          ),
          photo("omamori", 0, "tilt-r"),
        ),
      );
    },
  },
  {
    id: "z-keycap",
    say: ["その2、キーキャップ！", "キーホルダーになっていて、ちゃんとカチカチ押せます。エンジニアにはたまらない。", "ちなみに今日のおすすめは……「定時退社」。押したくなりますね。"],
    steps: 2,
    build(el) {
      el.append(
        h("div", { class: "z-split" },
          photo("keycap", 0, "tilt-l"),
          h("div", { class: "z-text" },
            h("p", { class: "kicker it", "data-s": "0" }, "その2"),
            big("キーキャップ"),
            it(1, h("p", { class: "z-say" }, "キーホルダーで", h("br"), h("b", {}, "カチカチ"), "押せる")),
            it(2, h("p", { class: "z-teiji" }, ...[..."定時退社"].map((c, i) => {
              const k = h("span", {}, c);
              k.style.setProperty("--i", String(i));
              return k;
            }))),
          ),
        ),
      );
    },
  },
  {
    id: "z-plush",
    say: ["その3、ふわふわ！", "三角の子が、目でずっとこっちを見てきます。", "目は刺しゅう。手ざわりも最高です。"],
    steps: 2,
    build(el) {
      el.append(
        h("div", { class: "z-split" },
          h("div", { class: "z-text" },
            h("p", { class: "kicker it", "data-s": "0" }, "その3"),
            big("ふわふわ"),
            it(1, h("p", { class: "z-say" }, "目がこっちを見てる")),
            it(2, h("p", { class: "z-say" }, h("b", {}, "刺しゅう"), "でこの質感")),
          ),
          photo("plush", 0, "tilt-r"),
        ),
      );
    },
  },
  {
    id: "z-cta",
    say: ["というわけで……", "推しも、ネタも、思いついたらすぐグッズに。suzuri.jp で検索！", "SUZURI by GMOペパボ様、素敵なグッズをありがとうございました！"],
    steps: 2,
    build(el) {
      el.append(
        h("p", { class: "kicker it", "data-s": "0" }, "みなさんも"),
        big(h("span", {}, "推しも、ネタも、", h("br"), h("span", { class: "holo-text" }, "グッズにしよう"))),
        it(1, h("p", { class: "z-url" }, "suzuri.jp")),
        it(2, h("p", { class: "z-thanks" }, "SUZURI by GMOペパボ様、ありがとうございます！！")),
        eyes("z-peek z-peek2"),
      );
    },
  },
];

export const SUZURI_STEPS = SLIDES.reduce((n, s) => n + s.steps + 1, 0);
runDeck(SLIDES);
