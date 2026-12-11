const boardStyles = `
  .dc-board { container-type: inline-size; background: #fff; border-radius: 10px; overflow: hidden; border: 1px solid rgba(0,0,0,.1); }
  .dc-board > .dc-stage { background: transparent; border: 0; border-radius: 0; }
  .dc-board-title[hidden] { display: none; }
  .dc-board-title { display: block; width: 100%; height: clamp(36px, calc(5cqw + 4px), 56px); }
  .dc-board-inset { height: clamp(8px, 1.25cqw, 12px); background: var(--dc-canvas-background, #fff); }
  .dc-stage { position: relative; aspect-ratio: 16 / 9; background: #fff; border-radius: 10px; overflow: hidden; border: 1px solid rgba(0,0,0,.1); display: flex; align-items: center; justify-content: center; }
  .dc-canvas { display: block; width: 100%; height: 100%; object-fit: contain; }
  .dc-caption-strip[hidden] { display: none; }
  .dc-caption-strip { min-width: 0; height: clamp(32px, 8cqw, 76px); margin-inline: 8px; display: grid; place-items: center; overflow: hidden; }
  .dc-caption {
    box-sizing: border-box;
    max-width: 100%;
    margin: 0;
    padding: .25em .8em;
    border-radius: .45em;
    background: rgba(20,20,24,.82);
    color: #fff;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    font: 500 clamp(12px, 2.3cqw, 22px)/1.4 Nunito, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", Xiaolai, sans-serif;
  }
  .dc-caption[hidden] { display: none; }
  .dc-status { margin: 0; padding: 16px; color: #666; text-align: center; }
`;

export const playerStyles = boardStyles + `
  .dc-controls { display: flex; align-items: center; gap: 10px; padding: 8px 2px 2px; }
  .dc-controls[hidden] { display: none; }
  .dc-play { width: 34px; height: 30px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 13px; }
  .dc-sound { width: 34px; height: 30px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 14px; }
  .dc-sound[hidden] { display: none; }
  .dc-download:disabled { cursor: progress; opacity: .6; }
  .dc-note { margin: 6px 2px 0; color: #c92a2a; font-size: 13px; }
  .dc-note[hidden] { display: none; }
  .dc-seek { flex: 1; min-width: 0; accent-color: #1971c2; }
  .dc-time { font-variant-numeric: tabular-nums; color: #555; min-width: 84px; text-align: right; }
  @media (prefers-color-scheme: dark) {
    .dc-play, .dc-sound { background: #2a2a2a; color: #eee; border-color: rgba(255,255,255,.2); }
    .dc-note { color: #ff8787; }
    .dc-time { color: #aaa; }
  }
`;

export const chatStyles = boardStyles + `
  html, body { margin: 0; background: transparent; font: 14px system-ui, sans-serif; color: #1e1e1e; }
  #drawcast { max-width: 960px; margin: 0 auto; }
  .dc-controls { display: flex; align-items: center; gap: 8px; padding: 8px 2px 2px; }
  .dc-controls[hidden] { display: none; }
  .dc-play { width: 34px; height: 30px; flex: none; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 13px; }
  .dc-download, .dc-transcript-toggle { width: 32px; height: 30px; flex: none; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 14px; }
  .dc-transcript-toggle { display: grid; place-items: center; padding: 0; color: #1e1e1e; }
  .dc-transcript-toggle svg { width: 16px; height: 16px; }
  .dc-speed { min-width: 42px; height: 30px; flex: none; padding: 0 6px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font: 600 12px/1 system-ui, sans-serif; font-variant-numeric: tabular-nums; color: #1e1e1e; }
  .dc-speed:not([data-speed="1"]) { color: #1971c2; border-color: rgba(25,113,194,.5); }
  .dc-transcript-toggle[aria-expanded="true"] { background: #e7f5ff; border-color: rgba(25,113,194,.5); color: #1971c2; }
  .dc-transcript-toggle[hidden] { display: none; }
  .dc-start { position: absolute; inset: 0; margin: auto; width: max-content; height: max-content; padding: .7em 1.4em; border: 0; border-radius: 999px; background: #1971c2; color: #fff; font: 600 clamp(14px, 2.4cqw, 20px) system-ui, sans-serif; cursor: pointer; box-shadow: 0 4px 18px rgba(0,0,0,.25); }
  .dc-start:hover { background: #1864ab; }
  .dc-start[hidden] { display: none; }
  .dc-share { display: inline-grid; place-items: center; width: 34px; height: 30px; flex: none; padding: 0; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; color: inherit; cursor: pointer; }
  .dc-share:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
  .dc-share:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
  .dc-share:disabled { cursor: progress; opacity: .6; }
  .dc-share-feedback { margin: 6px 2px 0; font-size: 13px; }
  .dc-share-status { margin: 0 0 4px; }
  .dc-download:disabled { cursor: progress; opacity: .6; }
  .dc-controls button:focus-visible, .dc-seek:focus-visible, .dc-transcript button:focus-visible { outline: 2px solid #1971c2; outline-offset: 2px; }
  .dc-note { margin: 6px 2px 0; color: #c92a2a; font-size: 13px; }
  .dc-note[hidden] { display: none; }
  .dc-seek { flex: 1; min-width: 40px; accent-color: #1971c2; }
  .dc-time { font-variant-numeric: tabular-nums; color: #555; min-width: 78px; text-align: right; flex: none; font-size: 13px; }
  .dc-transcript { margin-top: 8px; border: 1px solid rgba(0,0,0,.1); border-radius: 10px; background: #fff; overflow: hidden; }
  .dc-transcript[hidden] { display: none; }
  .dc-transcript-head { display: flex; align-items: center; gap: 8px; padding: 6px; border-bottom: 1px solid rgba(0,0,0,.08); }
  .dc-transcript-filter { flex: 1; min-width: 0; height: 30px; padding: 0 10px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; color: inherit; font: inherit; font-size: 13px; }
  .dc-transcript-filter::placeholder { color: #868e96; }
  .dc-transcript-filter:focus-visible { outline: 2px solid #1971c2; outline-offset: -1px; border-color: transparent; }
  .dc-transcript-count { flex: none; font-size: 12px; color: #666; font-variant-numeric: tabular-nums; }
  .dc-transcript-count[hidden] { display: none; }
  .dc-transcript-follow { flex: none; height: 30px; padding: 0 10px; border: 1px solid rgba(25,113,194,.5); border-radius: 6px; background: #fff; color: #1971c2; font: inherit; font-size: 12.5px; cursor: pointer; }
  .dc-transcript-follow[hidden] { display: none; }
  .dc-transcript-list { max-height: 240px; overflow-y: auto; overscroll-behavior: contain; padding: 4px 6px 6px; position: relative; }
  .dc-transcript-list[hidden] { display: none; }
  .dc-transcript-list:focus-visible { outline: 2px solid #1971c2; outline-offset: -2px; }
  .dc-transcript-empty { margin: 0; padding: 18px 12px; text-align: center; color: #666; font-size: 13px; }
  .dc-transcript-empty[hidden] { display: none; }
  .dc-transcript-keys { margin: 0; padding: 6px 10px; border-top: 1px solid rgba(0,0,0,.08); color: #868e96; font-size: 11.5px; line-height: 1.8; }
  .dc-transcript-keys kbd { display: inline-block; min-width: 1.3em; margin: 0 1px; padding: 0 3px; border: 1px solid rgba(0,0,0,.12); border-radius: 4px; color: #495057; font: inherit; font-size: 11px; line-height: 1.45; text-align: center; }
  @media (hover: none) { .dc-transcript-keys { display: none; } }
  .dc-step-item + .dc-step-item { margin-top: 4px; padding-top: 4px; border-top: 1px solid rgba(0,0,0,.06); }
  .dc-step-head { display: flex; align-items: baseline; gap: 8px; max-width: 100%; padding: 4px 8px 2px; border: 0; border-radius: 6px; background: transparent; color: #868e96; font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
  .dc-step-head:hover { color: #1e1e1e; }
  .dc-step-item.is-active .dc-step-head { color: #1971c2; }
  .dc-step-badge { flex: none; font-weight: 600; }
  .dc-step-time { flex: none; font-variant-numeric: tabular-nums; }
  .dc-step-silent { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: italic; }
  .dc-cue { display: grid; grid-template-columns: 2.9em minmax(0, 1fr); column-gap: 6px; padding: 3px 8px 3px 0; border-radius: 6px; color: #1e1e1e; font-size: 14px; line-height: 1.55; cursor: pointer; transition: background-color .15s ease, color .15s ease; }
  .dc-cue:hover { background: rgba(0,0,0,.035); }
  .dc-cue.is-past { color: #868e96; }
  .dc-cue.is-active { background: rgba(25,113,194,.08); box-shadow: inset 2px 0 0 #1971c2; color: #1e1e1e; }
  .dc-cue-time { padding: 0 0 0 8px; border: 0; background: none; color: #868e96; font: inherit; font-size: 12px; line-height: calc(14px * 1.55); font-variant-numeric: tabular-nums; text-align: left; cursor: pointer; align-self: start; }
  .dc-cue.is-active .dc-cue-time { color: #1971c2; }
  .dc-cue-text { min-width: 0; overflow-wrap: anywhere; }
  .dc-word { border-radius: 3px; }
  .dc-word.is-current { background: #fff3bf; box-shadow: 0 0 0 2px #fff3bf; }
  .dc-anchor { padding: 0; border: 0; background: none; color: inherit; font: inherit; line-height: inherit; text-decoration: underline dotted rgba(25,113,194,.65); text-decoration-thickness: 1px; text-underline-offset: 3px; cursor: pointer; }
  .dc-anchor:hover { color: #1971c2; text-decoration-style: solid; }
  .dc-anchor:focus-visible { outline-offset: 1px; border-radius: 3px; }
  .dc-match { background: #ffec99; color: #1e1e1e; border-radius: 2px; }
  @media (max-width: 420px) {
    .dc-controls { gap: 4px; }
    .dc-play, .dc-download, .dc-transcript-toggle, .dc-share { width: 28px; font-size: 13px; }
    .dc-speed { min-width: 36px; padding: 0 4px; font-size: 11.5px; }
    .dc-time { min-width: 66px; font-size: 12px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .dc-cue { transition: none; }
  }
  @media (prefers-color-scheme: dark) {
    body { color: #ddd; }
    .dc-play, .dc-download, .dc-speed, .dc-transcript-toggle, .dc-share { background: #2a2a2a; color: #eee; border-color: rgba(255,255,255,.2); }
    .dc-speed:not([data-speed="1"]) { color: #74c0fc; border-color: rgba(116,192,252,.5); }
    .dc-transcript-toggle[aria-expanded="true"] { background: #1b2d40; border-color: rgba(116,192,252,.5); color: #74c0fc; }
    .dc-controls button:focus-visible, .dc-seek:focus-visible, .dc-transcript button:focus-visible, .dc-transcript-filter:focus-visible, .dc-transcript-list:focus-visible { outline-color: #4dabf7; }
    .dc-note { color: #ff8787; }
    .dc-time { color: #aaa; }
    .dc-transcript { background: #1f1f21; border-color: rgba(255,255,255,.14); }
    .dc-transcript-head { border-bottom-color: rgba(255,255,255,.1); }
    .dc-transcript-filter { background: #2a2a2a; border-color: rgba(255,255,255,.2); color: #eee; }
    .dc-transcript-count, .dc-transcript-empty { color: #aaa; }
    .dc-transcript-follow { background: #2a2a2a; border-color: rgba(116,192,252,.5); color: #74c0fc; }
    .dc-transcript-keys { border-top-color: rgba(255,255,255,.1); color: #8a8f98; }
    .dc-transcript-keys kbd { border-color: rgba(255,255,255,.2); color: #ccc; }
    .dc-step-item + .dc-step-item { border-top-color: rgba(255,255,255,.08); }
    .dc-step-head { color: #8a8f98; }
    .dc-step-head:hover { color: #eee; }
    .dc-step-item.is-active .dc-step-head, .dc-cue.is-active .dc-cue-time { color: #74c0fc; }
    .dc-cue { color: #e6e6e6; }
    .dc-cue:hover { background: rgba(255,255,255,.05); }
    .dc-cue.is-past, .dc-cue-time { color: #8a8f98; }
    .dc-cue.is-active { background: rgba(77,171,247,.12); box-shadow: inset 2px 0 0 #4dabf7; color: #f1f1f1; }
    .dc-word.is-current { background: rgba(255,212,59,.3); box-shadow: 0 0 0 2px rgba(255,212,59,.3); }
    .dc-anchor { text-decoration-color: rgba(116,192,252,.7); }
    .dc-anchor:hover { color: #74c0fc; }
    .dc-match { background: #7c5c00; color: #fff; }
  }
`;
