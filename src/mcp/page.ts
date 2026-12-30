/**
 * The page a chat shows for a whiteboard: how the player looks. What it does is in src/player/live.ts.
 *
 * One card: the board, its captions, and one row of controls under them, so that nothing ever covers the drawing.
 * The colours are the site's (site/public/design.md): horn for what is drawn in ink, gold for what plays. The board
 * stays white in a dark chat, and only the card around it turns dark. A script with scenes is dark all through.
 */
const DARK = "--ink: oklch(95% .008 292); --quiet: oklch(74% .015 284); --card: oklch(23% .012 282); --edge: oklch(100% 0 0 / .11); --hover: oklch(100% 0 0 / .1); --rail: oklch(100% 0 0 / .2); --done: var(--gold); --knob: var(--gold); --main: var(--gold); --on-main: var(--horn); --bad: oklch(75% .14 25); --tip: oklch(34% .02 282);";

const STYLE = `
  /* a scroll bar would take width, which makes the board lower, and the frame would settle at a height that needs one */
  html { scrollbar-width: none; }
  html, body { margin: 0; background: transparent; }
  #drawcast {
    --ink: oklch(20% .028 282);
    --quiet: oklch(50% .02 282);
    --card: #fff;
    --edge: oklch(90% .012 282);
    --hover: oklch(20% .028 282 / .07);
    --rail: oklch(20% .028 282 / .15);
    --done: oklch(20% .028 282);
    --knob: oklch(20% .028 282);
    --main: oklch(20% .028 282);
    --on-main: #fff;
    --word: oklch(90% .13 92);
    --gold: oklch(86% .165 88);
    --gold-hover: oklch(91% .14 92);
    --horn: oklch(20% .028 282);
    --bad: oklch(50% .18 27);
    --ease: cubic-bezier(.22, 1, .36, 1);
    max-width: 960px; margin: 0 auto; color: var(--ink);
    font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  #drawcast [hidden] { display: none; }
  #drawcast button { font: inherit; color: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  #drawcast svg { display: block; width: 20px; height: 20px; }
  #drawcast :focus-visible { outline: 2px solid var(--done); outline-offset: 2px; }

  .dc-card { box-sizing: border-box; border: 1px solid var(--edge); border-radius: 18px; background: var(--card); overflow: clip; }
  .dc-board { container-type: inline-size; background: #fff; overflow: hidden; }
  .dc-board-title { display: block; width: 100%; height: clamp(36px, calc(5cqw + 4px), 56px); }
  .dc-board-inset { height: clamp(8px, 1.25cqw, 12px); background: var(--dc-canvas-background, #fff); }
  .dc-stage { position: relative; aspect-ratio: 16 / 9; display: flex; align-items: center; justify-content: center; overflow: hidden; cursor: pointer; }
  .dc-canvas { display: block; width: 100%; height: 100%; object-fit: contain; }
  .dc-status { margin: 0; padding: 16px; color: oklch(50% .02 282); text-align: center; }

  .dc-caption-strip { min-width: 0; height: clamp(34px, 8cqw, 76px); margin-inline: 8px; display: grid; place-items: center; overflow: hidden; }
  .dc-caption {
    box-sizing: border-box; max-width: 100%; margin: 0; padding: .28em .85em; border-radius: .5em; overflow: hidden;
    background: oklch(20% .028 282 / .88); color: #fff; text-align: center; white-space: nowrap;
    font: 500 clamp(12px, 2.3cqw, 22px)/1.4 Nunito, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", Xiaolai, sans-serif;
  }

  .dc-start {
    position: absolute; inset: 0; margin: auto; width: max-content; height: 60px; display: flex; align-items: center; gap: 12px;
    padding: 0 24px 0 8px; border: 0; border-radius: 999px; background: var(--gold); color: var(--horn);
    box-shadow: 0 1px 2px oklch(20% .028 282 / .2), 0 10px 32px oklch(20% .028 282 / .22);
    transition: background-color .15s, scale .2s var(--ease);
  }
  #drawcast .dc-start { color: var(--horn); font-weight: 600; font-size: 16px; font-variant-numeric: tabular-nums; }
  .dc-start:hover { background: var(--gold-hover); scale: 1.03; }
  .dc-start:active { scale: .97; }
  .dc-start-icon { position: relative; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: var(--horn); color: var(--gold); }
  @keyframes dc-turn { to { transform: rotate(1turn); } }
  .dc-flash { position: absolute; inset: 0; margin: auto; display: grid; place-items: center; width: 72px; height: 72px; border-radius: 50%; background: oklch(20% .028 282 / .82); color: #fff; opacity: 0; pointer-events: none; }
  #drawcast .dc-flash svg { width: 32px; height: 32px; }

  .dc-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 0 10px 10px; }
  /* a finger that moves up or down on the bar scrolls the chat, as it does anywhere else */
  .dc-scrub { position: relative; flex: 0 0 calc(100% + 16px); height: 28px; margin-inline: -8px; cursor: pointer; touch-action: pan-y; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
  .dc-scrub.is-direct .dc-seek { pointer-events: none; }
  /* the browser keeps the whole knob, 20px wide, inside the slider */
  .dc-chapters { --fill: var(--knob); position: absolute; inset: 0 10px; display: flex; align-items: center; gap: 3px; pointer-events: none; }
  .dc-chapters span { flex: 1 1 0; min-width: 2px; height: 4px; border-radius: 2px; transition: height .15s; background: linear-gradient(var(--fill), var(--fill)) 0 / calc(var(--done, 0) * 100%) 100% no-repeat, var(--rail); }
  .dc-scrub:hover .dc-chapters span { height: 6px; }
  .dc-seek { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; background: transparent; cursor: pointer; appearance: none; }
  .dc-seek::-webkit-slider-runnable-track { height: 28px; background: transparent; }
  .dc-seek::-moz-range-track { height: 28px; background: transparent; }
  .dc-seek::-webkit-slider-thumb { width: 14px; height: 14px; border: 3px solid var(--card); border-radius: 50%; background: var(--knob); box-shadow: 0 0 0 1px var(--edge); appearance: none; box-sizing: content-box; margin-top: 4px; transition: scale .15s var(--ease); }
  .dc-seek::-moz-range-thumb { width: 14px; height: 14px; border: 3px solid var(--card); border-radius: 50%; background: var(--knob); box-shadow: 0 0 0 1px var(--edge); }
  .dc-scrub:hover .dc-seek::-webkit-slider-thumb { scale: 1.12; }
  #drawcast .dc-seek:focus-visible { outline-offset: -2px; border-radius: 8px; }
  .dc-tip { position: absolute; bottom: calc(100% + 2px); translate: -50% 0; z-index: 2; display: flex; gap: 8px; max-width: min(340px, 90%); padding: 6px 11px; border-radius: 9px; background: var(--tip, var(--horn)); color: #fff; font-size: 12.5px; pointer-events: none; }
  .dc-tip b { font-weight: 600; font-variant-numeric: tabular-nums; }
  .dc-tip span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: .78; }

  .dc-play { display: grid; place-items: center; flex: none; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: var(--main); transition: scale .2s var(--ease); }
  #drawcast .dc-play { color: var(--on-main); }
  .dc-play:hover { scale: 1.06; }
  .dc-play:active { scale: .94; }
  /* it has come to where the voice is still being made */
  [data-state=waiting] .dc-play { position: relative; }
  [data-state=waiting] .dc-play::after { content: ""; position: absolute; inset: -4px; border: 2px solid var(--rail); border-top-color: var(--main); border-radius: 50%; animation: dc-turn 1.1s linear infinite; }
  .dc-time { flex: 1; min-width: 0; padding-left: 8px; color: var(--quiet); font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .dc-speed, .dc-icon { flex: none; height: 36px; padding: 0; border: 0; border-radius: 10px; background: transparent; transition: background-color .15s; }
  .dc-icon { display: grid; place-items: center; width: 36px; }
  .dc-speed { min-width: 46px; padding: 0 6px; }
  #drawcast .dc-speed { font-weight: 600; font-size: 13px; font-variant-numeric: tabular-nums; }
  .dc-speed:hover, .dc-icon:hover { background: var(--hover); }
  .dc-speed:not([data-speed="1"]), .dc-icon[aria-expanded="true"] { background: var(--hover); }
  .dc-icon:disabled { cursor: progress; opacity: .5; }

  .dc-note { margin: 0; padding: 0 16px 12px; color: var(--quiet); font-size: 13px; }
  .dc-note button { padding: 0; border: 0; background: none; text-decoration: underline; text-underline-offset: 3px; }
  #drawcast .dc-note button { color: var(--ink); font-weight: 600; }

  .dc-transcript { border-top: 1px solid var(--edge); }
  .dc-transcript-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px 6px; }
  .dc-transcript-filter { flex: 1; min-width: 0; height: 36px; box-sizing: border-box; padding: 0 12px; border: 0; border-radius: 10px; background: var(--hover); color: inherit; font: inherit; }
  .dc-transcript-filter::placeholder { color: var(--quiet); }
  #drawcast .dc-transcript-filter:focus-visible { outline-offset: -2px; }
  .dc-transcript-count { flex: none; color: var(--quiet); font-size: 12.5px; font-variant-numeric: tabular-nums; }
  .dc-transcript-follow { flex: none; height: 36px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--main); }
  #drawcast .dc-transcript-follow { color: var(--on-main); font-size: 13px; font-weight: 600; }
  .dc-transcript-list { position: relative; max-height: 260px; overflow-y: auto; overscroll-behavior: contain; padding: 2px 8px 10px; scrollbar-width: thin; }
  #drawcast .dc-transcript-list:focus-visible { outline-offset: -2px; }
  .dc-transcript-empty { margin: 0; padding: 22px 12px; color: var(--quiet); text-align: center; }
  .dc-transcript-keys { margin: 0; padding: 8px 14px 10px; border-top: 1px solid var(--edge); color: var(--quiet); font-size: 12px; line-height: 1.9; }
  .dc-transcript-keys kbd { display: inline-block; min-width: 1.4em; margin: 0 1px; padding: 0 4px; border-radius: 5px; background: var(--hover); font: inherit; font-size: 11px; line-height: 1.6; text-align: center; }
  @media (hover: none) { .dc-transcript-keys { display: none; } }
  .dc-step-item + .dc-step-item { margin-top: 6px; }
  .dc-step-head { display: flex; align-items: baseline; gap: 8px; max-width: 100%; padding: 4px 8px 2px; border: 0; border-radius: 8px; background: transparent; text-align: left; }
  #drawcast .dc-step-head { color: var(--quiet); font-size: 12px; }
  #drawcast .dc-step-head:hover, #drawcast .dc-step-item.is-active .dc-step-head { color: var(--ink); }
  .dc-step-badge { flex: none; font-weight: 600; }
  .dc-step-time { flex: none; font-variant-numeric: tabular-nums; }
  .dc-step-silent { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: italic; }
  .dc-cue { display: grid; grid-template-columns: 2.9em minmax(0, 1fr); column-gap: 6px; padding: 5px 10px 5px 0; border-radius: 10px; font-size: 15px; line-height: 1.55; cursor: pointer; transition: background-color .15s, color .15s; }
  .dc-cue:hover, .dc-cue.is-active { background: var(--hover); }
  .dc-cue.is-past { color: var(--quiet); }
  .dc-cue-time { align-self: start; padding: 0 0 0 8px; border: 0; background: none; text-align: left; }
  #drawcast .dc-cue-time { color: var(--quiet); font-size: 12px; line-height: calc(15px * 1.55); font-variant-numeric: tabular-nums; }
  #drawcast .dc-cue.is-active .dc-cue-time { color: var(--ink); }
  .dc-cue-text { min-width: 0; overflow-wrap: anywhere; }
  .dc-word { border-radius: 4px; }
  .dc-word.is-current { background: var(--word); box-shadow: 0 0 0 2px var(--word); color: var(--horn); }
  .dc-anchor { padding: 0; border: 0; background: none; line-height: inherit; text-decoration: underline dotted var(--quiet); text-decoration-thickness: 1.5px; text-underline-offset: 4px; }
  .dc-anchor:hover { text-decoration-style: solid; }
  .dc-match { border-radius: 3px; background: var(--word); color: var(--horn); }

  @media (max-width: 420px) {
    .dc-card { border-radius: 14px; }
    .dc-controls { gap: 2px; padding: 0 8px 8px; }
    .dc-start { height: 52px; gap: 10px; padding: 0 20px 0 7px; }
    #drawcast .dc-start { font-size: 15px; }
    .dc-start-icon { width: 38px; height: 38px; }
    .dc-time { font-size: 12px; }
    .dc-full { display: none; }
  }
  @media (pointer: coarse) {
    .dc-play, .dc-icon, .dc-speed { min-width: 44px; height: 44px; }
    .dc-scrub, .dc-seek::-webkit-slider-runnable-track { height: 36px; }
    .dc-seek::-webkit-slider-thumb { margin-top: 8px; }
  }

  /* dark all through, like a cinema */
  #drawcast .dc-card.dc-scenes { --ink: oklch(96% .008 292); --quiet: oklch(74% .015 284); --card: #0b0d14; --edge: oklch(100% 0 0 / .1); --hover: oklch(100% 0 0 / .1); --rail: oklch(100% 0 0 / .22); --knob: var(--gold); --main: var(--gold); --on-main: var(--horn); --tip: oklch(32% .02 282); color: var(--ink); }
  .dc-scenes .dc-board { background: #0b0d14; }
  .dc-scenes .dc-board-inset { display: none; }
  .dc-scenes .dc-caption { background: transparent; font-weight: 700; font-size: clamp(14px, 2.9cqw, 28px); }
  /* The chat says which theme it has (live.ts), and the device's is only for one that does not. The page must not name a
     color-scheme: a frame whose scheme is not its chat's gets an opaque backdrop, which shows at the card's corners. */
  @media (prefers-color-scheme: dark) { #drawcast:not([data-theme]) { ${DARK} } }
  #drawcast[data-theme=dark] { ${DARK} }

  .dc-card:fullscreen { display: flex; flex-direction: column; justify-content: center; border: 0; border-radius: 0; }
  .dc-card:fullscreen > * { width: min(100%, calc((100vh - 230px) * var(--ratio, 1.7778))); margin-inline: auto; box-sizing: border-box; }
  .dc-card:fullscreen .dc-controls { padding-top: 10px; }
  .dc-card:fullscreen .dc-transcript { display: none; }

  @media (prefers-reduced-motion: reduce) {
    #drawcast *, #drawcast *::before, #drawcast *::after { transition: none; }
    [data-state=waiting] .dc-play::after { animation-duration: 4s; }
  }
`;

/** An oklch() color as sRGB, which every browser can show: Chrome has oklch() since 111 and Safari since 15.4. */
function srgb(color: string): string {
  const [l, c, h, alpha = 1] = color.match(/[\d.]+/g)!.map(Number);
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
  const [L, M, S] = [[0.3963377774, 0.2158037573], [-0.1055613458, -0.0638541728], [-0.0894841775, -1.291485548]].map(([x, y]) => (l / 100 + x * a + y * b) ** 3);
  const rgb = [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ].map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))));
  return `rgba(${rgb.join(", ")}, ${alpha})`;
}

/** The styles as older browsers can read them too, such as the one inside an app on an older phone. */
const PLAIN_STYLE = STYLE
  .replace(/oklch\([^)]*\)/g, srgb)
  // sizes by the width of the card come after the same by the width of the page, for those that know no containers
  .replace(/([\w-]+): ([^;{}]*\dcqw[^;{}]*);/g, (rule, name: string, value: string) => `${name}: ${value.replace(/cqw/g, "vw")}; ${rule}`)
  .replace(/overflow: clip;/g, "overflow: hidden; overflow: clip;");

export function playerPage(base: string): string {
  const quoted = JSON.stringify(base).replace(/</g, "\\u003c");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${PLAIN_STYLE}</style>
<script>window.EXCALIDRAW_ASSET_PATH = ${quoted};</script>
<script type="module" src=${JSON.stringify(new URL("live.js", base).href)}></script>
</head>
<body><div id="drawcast"></div></body>
</html>
`;
}
