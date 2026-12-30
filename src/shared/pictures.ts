/**
 * Ready-made pictures in one flat, outlined style, so that a script can name a prop or a person instead of drawing
 * it: `"pic": "server"`, `"person": "worried"`. Each is a self-contained SVG whose main colour can be chosen.
 */

const INK = "#2b2d42";
/** The main colour a palette name means in a picture: fuller than the pale fills shapes get. */
const FILL: Record<string, string> = {
  red: "#ff6b6b", orange: "#ffa94d", yellow: "#ffd43b", green: "#51cf66", teal: "#38d9a9", blue: "#4dabf7",
  violet: "#9775fa", pink: "#f783ac", gray: "#adb5bd", black: "#495057",
};
export const pictureFill = (color: string | undefined, otherwise: string) => (color === undefined ? otherwise : FILL[color] ?? color);

/** Scaled towards black (k < 1) or white (k > 1). */
function shade(hex: string, k: number): string {
  return `#${[1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1)).toString(16).padStart(2, "0");
  }).join("")}`;
}

type Draw = (c: string, dark: string, light: string) => string;
/** name: [width, height, default colour, drawing]. Strokes are INK, 4 wide, unless the drawing says otherwise. */
const PICTURES: Record<string, [number, number, string, Draw]> = {
  cloud: [120, 76, "#ffffff", (c) => `<path d='M30 70a22 22 0 0 1-2-44 30 30 0 0 1 56-8 24 24 0 0 1 8 52z' fill='${c}' stroke='#ced4da'/>`],
  sun: [100, 100, "#ffd43b", (c, d) => `<path d='M50 4v14M50 82v14M4 50h14M82 50h14M17 17l10 10M73 73l10 10M83 17L73 27M17 83l10-10' stroke='${d}' stroke-width='7'/><circle cx='50' cy='50' r='26' fill='${c}' stroke='${d}'/>`],
  moon: [80, 100, "#ffe066", (c, d) => `<path d='M56 8a42 42 0 1 0 16 66A36 36 0 0 1 56 8z' fill='${c}' stroke='${d}'/>`],
  star: [100, 100, "#ffd43b", (c, d) => `<path d='M50 6l13 29 31 3-23 21 7 31-28-16-28 16 7-31L6 38l31-3z' fill='${c}' stroke='${d}'/>`],
  tree: [100, 130, "#40c057", (c, d) => `<path d='M43 126V80h14v46z' fill='#8d5524'/><path d='M50 6a30 30 0 0 1 28 24 26 26 0 0 1-8 50H30a26 26 0 0 1-8-50A30 30 0 0 1 50 6z' fill='${c}' stroke='${d}'/>`],
  pine: [100, 130, "#2f9e44", (c, d) => `<path d='M44 126v-20h12v20z' fill='#8d5524'/><path d='M50 4l24 34H62l22 32H68l22 36H10l22-36H16l22-32H26z' fill='${c}' stroke='${d}'/>`],
  leaf: [100, 80, "#51cf66", (c, d) => `<path d='M8 72C8 24 44 6 94 8 96 54 66 80 22 66' fill='${c}' stroke='${d}'/><path d='M8 74C30 52 48 38 74 26' fill='none' stroke='${d}'/>`],
  flower: [80, 130, "#f783ac", (c, d) => `<path d='M40 60v66M40 100q18-4 24-18M40 112q-18-4-24-18' fill='none' stroke='#2f9e44' stroke-width='6'/><g fill='${c}' stroke='${d}'><circle cx='40' cy='18' r='14'/><circle cx='60' cy='33' r='14'/><circle cx='52' cy='56' r='14'/><circle cx='28' cy='56' r='14'/><circle cx='20' cy='33' r='14'/></g><circle cx='40' cy='39' r='11' fill='#ffd43b'/>`],
  mountain: [160, 110, "#868e96", (c, d) => `<path d='M4 106L62 10l30 46 16-22 48 72z' fill='${c}' stroke='${d}'/><path d='M62 10l19 30-10 8-9-8-9 8-8-10z' fill='#fff' stroke='${d}'/>`],
  house: [120, 110, "#ffd8a8", (c) => `<path d='M18 50v56h84V50' fill='${c}'/><path d='M6 54L60 8l54 46z' fill='#e8590c'/><path d='M50 106V74h20v32z' fill='#8d5524'/><path d='M28 62h16v16H28zM78 62h16v16H78z' fill='#a5d8ff'/>`],
  building: [100, 150, "#74c0fc", (c) => `<path d='M10 146V8h80v138z' fill='${c}'/><path d='M22 22h16v16H22zM42 22h16v16H42zM62 22h16v16H62zM22 50h16v16H22zM42 50h16v16H42zM62 50h16v16H62zM22 78h16v16H22zM42 78h16v16H42zM62 78h16v16H62z' fill='#fff3bf' stroke-width='3'/><path d='M40 146v-34h20v34z' fill='#495057'/>`],
  shop: [130, 110, "#ff8787", (c) => `<path d='M14 44v62h102V44' fill='#fff9db'/><path d='M10 12h110l6 30a14 14 0 0 1-28 0 14 14 0 0 1-24 0 14 14 0 0 1-22 0 14 14 0 0 1-24 0A12 12 0 0 1 4 42z' fill='${c}'/><path d='M26 62h40v28H26z' fill='#a5d8ff'/><path d='M80 106V62h22v44z' fill='#8d5524'/>`],
  factory: [140, 110, "#ced4da", (c) => `<path d='M100 60V10h20v96' fill='#868e96'/><path d='M8 106V54l30 18V54l30 18V54l32 18v34z' fill='${c}'/><path d='M22 84h14v12H22zM50 84h14v12H50zM78 84h14v12H78z' fill='#ffd43b'/>`],
  bank: [130, 110, "#f1f3f5", (c) => `<path d='M8 38L65 8l57 30z' fill='${c}'/><path d='M22 42h12v44H22zM46 42h12v44H46zM72 42h12v44H72zM96 42h12v44H96z' fill='${c}'/><path d='M10 88h110v16H10z' fill='${c}'/>`],
  car: [150, 80, "#ff6b6b", (c) => `<path d='M8 58V42q0-8 10-10l20-3 14-18q3-5 10-5h36q8 0 12 6l12 18 16 4q8 2 8 10v14z' fill='${c}'/><path d='M50 28l10-13h16v13zM84 15h14l10 13H84z' fill='#d0ebff'/><circle cx='40' cy='60' r='14' fill='#495057'/><circle cx='112' cy='60' r='14' fill='#495057'/><circle cx='40' cy='60' r='5' fill='#fff' stroke='none'/><circle cx='112' cy='60' r='5' fill='#fff' stroke='none'/>`],
  plane: [180, 90, "#f8f9fa", (c) => `<path d='M12 34L4 6h16l22 26' fill='#4dabf7'/><path d='M10 34h120q36 0 44 16-10 14-44 14H44Q14 62 10 34z' fill='${c}'/><path d='M142 40q14 2 20 10h-22z' fill='#a5d8ff'/><path d='M104 50L64 86H48l22-36z' fill='#adb5bd'/><path d='M52 44h4M66 44h4M80 44h4M94 44h4M108 44h4M122 44h4' stroke='#1971c2' stroke-width='6'/>`],
  ship: [180, 100, "#343a40", (c) => `<path d='M52 28V6h13v22zM78 28V6h13v22zM104 28V6h13v22z' fill='#f08c00'/><path d='M34 52V28h106v24z' fill='#f8f9fa'/><path d='M4 50h172l-20 44H24z' fill='${c}'/><path d='M12 78h152l-8 16H24z' fill='#c92a2a' stroke='none'/><path d='M28 64h120' stroke='#ffd43b' stroke-width='6' stroke-dasharray='1 12'/>`],
  boat: [120, 110, "#ffa94d", (c) => `<path d='M58 74V6' stroke-width='6'/><path d='M64 10l40 56H64z' fill='#fff'/><path d='M52 22L20 66h32z' fill='#a5d8ff'/><path d='M8 76h104l-16 28H26z' fill='${c}'/>`],
  rocket: [80, 150, "#f8f9fa", (c) => `<path d='M30 112q-8 18 10 34 18-16 10-34z' fill='#ffa94d'/><path d='M20 74L4 104v14l18-10zM60 74l16 30v14l-18-10z' fill='#ff6b6b'/><path d='M40 4q26 26 22 78l-6 30H24l-6-30Q14 30 40 4z' fill='${c}'/><circle cx='40' cy='50' r='11' fill='#74c0fc'/>`],
  laptop: [140, 100, "#74c0fc", (c) => `<path d='M22 8h96a6 6 0 0 1 6 6v64H16V14a6 6 0 0 1 6-6z' fill='#495057'/><path d='M26 18h88v52H26z' fill='${c}'/><path d='M4 80h132l-8 14H12z' fill='#dee2e6'/>`],
  phone: [64, 120, "#74c0fc", (c) => `<path d='M12 4h40a8 8 0 0 1 8 8v96a8 8 0 0 1-8 8H12a8 8 0 0 1-8-8V12a8 8 0 0 1 8-8z' fill='#495057'/><path d='M12 18h40v76H12z' fill='${c}'/><circle cx='32' cy='105' r='4' fill='#fff' stroke='none'/>`],
  server: [90, 120, "#adb5bd", (c) => `<path d='M6 6h78v32H6zM6 44h78v32H6zM6 82h78v32H6z' fill='${c}'/><path d='M18 22h30M18 60h30M18 98h30' stroke-width='5'/><g stroke='none' fill='#2f9e44'><circle cx='70' cy='22' r='6'/><circle cx='70' cy='60' r='6'/><circle cx='70' cy='98' r='6'/></g>`],
  database: [100, 120, "#74c0fc", (c, _d, l) => `<path d='M8 22v76c0 10 19 18 42 18s42-8 42-18V22' fill='${c}'/><path d='M8 48c0 10 19 18 42 18s42-8 42-18M8 74c0 10 19 18 42 18s42-8 42-18' fill='none'/><ellipse cx='50' cy='22' rx='42' ry='16' fill='${l}'/>`],
  document: [86, 110, "#ffffff", (c) => `<path d='M8 6h46l24 24v74H8z' fill='${c}'/><path d='M54 6v24h24' fill='none'/><path d='M22 48h42M22 64h42M22 80h28' stroke='#868e96'/>`],
  envelope: [120, 84, "#fff3bf", (c) => `<path d='M6 6h108v72H6z' fill='${c}'/><path d='M8 10l52 40 52-40' fill='none'/>`],
  key: [130, 60, "#ffd43b", (c, d) => `<path d='M50 30h70M96 30v18M112 30v14' stroke='${d}' stroke-width='9'/><circle cx='30' cy='30' r='22' fill='${c}' stroke='${d}' stroke-width='5'/><circle cx='30' cy='30' r='8' fill='#fff' stroke='${d}'/>`],
  lock: [90, 116, "#ffd43b", (c) => `<path d='M24 54V32a21 21 0 0 1 42 0v22' fill='none' stroke='#868e96' stroke-width='10'/><path d='M8 52h74v56H8z' fill='${c}'/><circle cx='45' cy='74' r='8' fill='${INK}'/><path d='M45 78v14' stroke-width='7'/>`],
  "open lock": [90, 126, "#ffd43b", (c) => `<path d='M24 62V30a21 21 0 0 1 42-4v8' fill='none' stroke='#868e96' stroke-width='10'/><path d='M8 62h74v56H8z' fill='${c}'/><circle cx='45' cy='84' r='8' fill='${INK}'/><path d='M45 88v14' stroke-width='7'/>`],
  gear: [100, 112, "#adb5bd", (c) => `<path d='M43 6h14l3 12 10 4 11-7 10 10-7 11 4 10 12 3v14l-12 3-4 10 7 11-10 10-11-7-10 4-3 12H43l-3-12-10-4-11 7L9 87l7-11-4-10-6-3V49l6-3 4-10-7-11 10-10 11 7 10-4z' fill='${c}'/><circle cx='50' cy='55' r='15' fill='#fff'/>`],
  clock: [100, 100, "#ffffff", (c) => `<circle cx='50' cy='50' r='44' fill='${c}' stroke-width='6'/><path d='M50 22v28l18 12' fill='none' stroke-width='6'/><path d='M50 10v5M50 85v5M10 50h5M85 50h5'/>`],
  coin: [80, 80, "#ffd43b", (c, d) => `<circle cx='40' cy='40' r='35' fill='${c}' stroke='${d}' stroke-width='5'/><path d='M50 27q-20-8-20 4 0 7 10 9t10 9q0 12-20 4M40 18v44' fill='none' stroke='${d}' stroke-width='5'/>`],
  money: [130, 76, "#8ce99a", (c) => `<path d='M6 6h118v64H6z' fill='${c}' stroke='#2b8a3e'/><circle cx='65' cy='38' r='18' fill='#ebfbee' stroke='#2b8a3e'/><path d='M71 31q-11-5-11 2 0 4 6 5t5 5q0 7-11 2M65 25v26' fill='none' stroke='#2b8a3e' stroke-width='3'/>`],
  bulb: [80, 120, "#ffe066", (c) => `<path d='M40 6a32 32 0 0 1 18 58q-4 4-4 14H26q0-10-4-14A32 32 0 0 1 40 6z' fill='${c}'/><path d='M26 80h28v22a6 6 0 0 1-6 6H32a6 6 0 0 1-6-6z' fill='#adb5bd'/><path d='M26 91h28'/>`],
  heart: [110, 100, "#ff6b6b", (c, d) => `<path d='M55 94C20 68 6 50 6 32a25 25 0 0 1 49-8 25 25 0 0 1 49 8c0 18-14 36-49 62z' fill='${c}' stroke='${d}'/>`],
  brain: [120, 96, "#faa2c1", (c, d) => `<path d='M58 12a20 20 0 0 0-34 8A20 20 0 0 0 10 50a20 20 0 0 0 16 30 20 20 0 0 0 32 4zM62 12a20 20 0 0 1 34 8 20 20 0 0 1 14 30 20 20 0 0 1-16 30 20 20 0 0 1-32 4z' fill='${c}' stroke='${d}'/><path d='M44 26q-12 2-10 14M24 54q12-6 20 4M76 26q12 2 10 14M96 54q-12-6-20 4M60 12v72' fill='none' stroke='${d}'/>`],
  eye: [130, 76, "#74c0fc", (c) => `<path d='M4 38Q34 4 65 4t61 34Q96 72 65 72T4 38z' fill='#fff'/><circle cx='65' cy='38' r='22' fill='${c}'/><circle cx='65' cy='38' r='10' fill='${INK}'/><circle cx='72' cy='31' r='5' fill='#fff' stroke='none'/>`],
  book: [120, 96, "#4dabf7", (c) => `<path d='M4 14h52v76H4zM64 14h52v76H64z' fill='${c}'/><path d='M12 6q28 0 48 12Q80 6 108 6v72q-28 0-48 12-20-12-48-12z' fill='#fff'/><path d='M60 18v72M24 26q14 0 24 5M24 44q14 0 24 5M96 26q-14 0-24 5M96 44q-14 0-24 5' fill='none' stroke='#868e96'/>`],
  cup: [120, 100, "#ff8787", (c, d) => `<path d='M86 34h12a14 14 0 0 1 0 36H84' fill='none' stroke='${d}' stroke-width='9'/><path d='M8 18h80v58a18 18 0 0 1-18 18H26A18 18 0 0 1 8 76z' fill='${c}'/><ellipse cx='48' cy='18' rx='40' ry='10' fill='#5c2e12'/>`],
  box: [110, 100, "#d9a066", (c, d, l) => `<path d='M6 30h98v64H6z' fill='${c}'/><path d='M16 8h78l10 22H6z' fill='${l}'/><path d='M46 8h18v40H46z' fill='${d}'/>`],
  magnifier: [110, 110, "#d0ebff", (c) => `<path d='M70 70l32 32' stroke-width='14'/><circle cx='46' cy='46' r='34' fill='${c}' fill-opacity='.6' stroke-width='8'/>`],
  shield: [90, 110, "#4dabf7", (c, _d, l) => `<path d='M45 6l38 14v32c0 26-16 42-38 52C23 94 7 78 7 52V20z' fill='${c}'/><path d='M45 6v98C23 94 7 78 7 52V20z' fill='${l}'/>`],
  flag: [90, 120, "#ff6b6b", (c) => `<path d='M14 6v110' stroke-width='7'/><path d='M16 10q18-8 34 0t34 0v44q-18 8-34 0t-34 0z' fill='${c}'/>`],
  trophy: [110, 116, "#ffd43b", (c, d) => `<path d='M28 18H8q0 34 26 36M82 18h20q0 34-26 36' fill='none' stroke='${d}' stroke-width='7'/><path d='M26 6h58v30q0 32-29 36-29-4-29-36z' fill='${c}'/><path d='M49 72h12v22H49zM30 94h50v16H30z' fill='${c}'/>`],
  drop: [70, 100, "#4dabf7", (c, d) => `<path d='M35 6q29 38 29 60a29 29 0 0 1-58 0Q6 44 35 6z' fill='${c}' stroke='${d}'/><path d='M20 66a15 15 0 0 0 12 15' fill='none' stroke='#fff' stroke-width='5'/>`],
  flame: [80, 110, "#ff922b", (c, d) => `<path d='M42 4q6 22 20 34t14 34a36 34 0 0 1-72 0q0-18 14-30 2 12 10 14Q22 30 42 4z' fill='${c}' stroke='${d}'/><path d='M40 60q18 16 14 28a15 14 0 0 1-28 0q0-12 14-28z' fill='#ffd43b' stroke='none'/>`],
  bolt: [70, 110, "#ffd43b", (c, d) => `<path d='M42 4L8 62h22l-8 44 40-62H38z' fill='${c}' stroke='${d}'/>`],
  bell: [100, 110, "#ffd43b", (c, d) => `<circle cx='50' cy='94' r='10' fill='${d}'/><path d='M50 8a30 30 0 0 1 30 32c0 26 6 34 14 44H6c8-10 14-18 14-44A30 30 0 0 1 50 8z' fill='${c}'/>`],
  globe: [110, 110, "#4dabf7", (c) => `<circle cx='55' cy='55' r='48' fill='${c}'/><path d='M24 30q16-14 28-6 8 10-4 18-2 14-16 12-16-6-8-24zM60 60q20-8 34 4-2 20-20 30-14-2-10-18-10-4-4-16z' fill='#51cf66' stroke='none'/>`],
  battery: [130, 70, "#51cf66", (c) => `<path d='M112 22h12v26h-12z' fill='${INK}'/><path d='M6 8h106v54H6z' fill='#fff'/><path d='M14 16h20v38H14zM40 16h20v38H40zM66 16h20v38H66z' fill='${c}' stroke='none'/>`],
  magnet: [100, 110, "#ff6b6b", (c) => `<path d='M8 104V48a42 42 0 0 1 84 0v56H66V48a16 16 0 0 0-32 0v56z' fill='${c}'/><path d='M8 80h26v24H8zM66 80h26v24H66z' fill='#f1f3f5'/>`],
  germ: [120, 120, "#69db7c", (c, d) => `<path d='M60 4v18M60 98v18M4 60h18M98 60h18M21 21l13 13M86 86l13 13M99 21L86 34M21 99l13-13' stroke='${d}' stroke-width='9'/><circle cx='60' cy='60' r='38' fill='${c}' stroke='${d}'/><circle cx='47' cy='54' r='6' fill='${INK}' stroke='none'/><circle cx='73' cy='54' r='6' fill='${INK}' stroke='none'/><path d='M38 43l14 5M82 43l-14 5M46 78q14-10 28 0' fill='none'/>`],
  cell: [130, 110, "#a5d8ff", (c, d) => `<path d='M64 6c34-4 62 18 60 48s-24 52-60 50S4 84 6 52 30 10 64 6z' fill='${c}' stroke='${d}'/><circle cx='70' cy='56' r='22' fill='${d}' fill-opacity='.7' stroke='${d}'/>`],
  antibody: [80, 100, "#9775fa", (c) => `<path d='M40 96V52L12 14M40 52L68 14' fill='none' stroke='${INK}' stroke-width='20'/><path d='M40 96V52L12 14M40 52L68 14' fill='none' stroke='${c}' stroke-width='13'/>`],
  molecule: [120, 90, "#ff6b6b", (c) => `<circle cx='26' cy='64' r='20' fill='#f8f9fa'/><circle cx='94' cy='64' r='20' fill='#f8f9fa'/><circle cx='60' cy='38' r='32' fill='${c}'/>`],
};
export const PICTURE_NAMES = Object.keys(PICTURES);

const wrap = (width: number, height: number, inside: string) =>
  `<svg xmlns='http://www.w3.org/2000/svg' width='${width * 4}' height='${height * 4}' viewBox='0 0 ${width} ${height}'><g stroke='${INK}' stroke-width='4' stroke-linejoin='round' stroke-linecap='round'>${inside}</g></svg>`;

export interface Picture {
  svg: string;
  /** width over height */
  aspect: number;
}

/** The picture of a prop by name, or null when there is none of that name. */
export function picture(name: string, color?: string): Picture | null {
  const key = name.trim().toLowerCase().replaceAll("_", " ").replaceAll("-", " ");
  const found = PICTURES[key] ?? PICTURES[key.replace(/s$/, "")];
  if (!found) return null;
  const [width, height, usual, draw] = found;
  const c = pictureFill(color, usual);
  return { svg: wrap(width, height, draw(c, shade(c, 0.65), shade(c, 1.45))), aspect: width / height };
}

export const MOODS = ["happy", "sad", "worried", "surprised", "angry", "asleep", "thinking", "calm"] as const;
export const POSES = ["stand", "wave", "cheer", "point", "sit"] as const;

const SKIN = ["#ffe0bd", "#f1c27d", "#e0ac69", "#c68642", "#8d5524"];
const HAIR = ["#2b1b12", "#5c3a21", "#a5682a", "#e6b34d", "#b5472f", "#495057"];
const SHIRTS = ["#4dabf7", "#ff8787", "#ffd43b", "#69db7c", "#9775fa", "#ffa94d", "#38d9a9", "#f783ac"];

const FACE: Record<string, string> = {
  happy: `<path d='M38 53q12 13 24 0z' fill='#fff'/>`,
  sad: `<path d='M40 60q10-10 20 0M33 33l9-4M67 33l-9-4' fill='none'/>`,
  worried: `<path d='M40 58q5-6 10 0t10 0M32 34l10-5M68 34l-10-5' fill='none'/>`,
  surprised: `<ellipse cx='50' cy='58' rx='6' ry='8' fill='#5c2e2e'/><path d='M33 28q5-5 10 0M57 28q5-5 10 0' fill='none'/>`,
  angry: `<path d='M41 60q9-7 18 0M32 30l12 6M68 30l-12 6' fill='none'/>`,
  asleep: `<path d='M44 57q6 5 12 0' fill='none'/>`,
  thinking: `<path d='M44 58l12-3M57 30q5-5 10 0' fill='none'/>`,
  calm: `<path d='M42 56q8 5 16 0' fill='none'/>`,
};

/** Somebody. Who they are, their skin, hair and shirt, follows from \`who\`, so the same person keeps their looks. */
export function person(mood: string, who: string, color?: string, pose = "stand"): Picture {
  let h = 2166136261;
  for (const c of who) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const pick = (n: number, shift: number) => ((Math.imul(h ^ (h >>> 15), 2246822507) >>> shift) & 1023) % n;
  const skin = SKIN[pick(SKIN.length, 3)], hair = HAIR[pick(HAIR.length, 9)], style = pick(5, 15);
  const shirt = pictureFill(color, SHIRTS[pick(SHIRTS.length, 20)]);
  const behind = style === 1 ? `<path d='M20 40a30 30 0 0 1 60 0v34H20z' fill='${hair}'/>` : style === 2 ? `<circle cx='50' cy='10' r='11' fill='${hair}'/>` : "";
  const top = [
    `<path d='M22 38q0-26 28-26t28 26q-8-12-22-12-20 0-34 12z' fill='${hair}'/>`,
    `<path d='M21 44q0-32 29-32t29 32q-4-14-16-20-20 8-42 20z' fill='${hair}'/>`,
    `<path d='M22 36q2-22 28-22t28 22q-28-10-56 0z' fill='${hair}'/>`,
    `<g fill='${hair}'><circle cx='28' cy='24' r='10'/><circle cx='42' cy='15' r='11'/><circle cx='58' cy='15' r='11'/><circle cx='72' cy='24' r='10'/></g>`,
    `<path d='M21 34q4-24 34-22 26 2 24 26-6-8-10-12-24 6-48 8z' fill='${hair}'/>`,
  ][style];
  const eyes = mood === "asleep" ? `<path d='M35 43q5 4 10 0M55 43q5 4 10 0' fill='none'/>`
    : `<g fill='${INK}' stroke='none'><circle cx='40' cy='42' r='${mood === "surprised" ? 5 : 4}'/><circle cx='60' cy='42' r='${mood === "surprised" ? 5 : 4}'/></g>`;
  const arm = (path: string, x: number, y: number) => `<path d='${path}' fill='none' stroke='${INK}' stroke-width='17'/><path d='${path}' fill='none' stroke='${shirt}' stroke-width='10'/><circle cx='${x}' cy='${y}' r='7' fill='${skin}'/>`;
  const down = { left: arm("M28 94Q16 108 16 128", 16, 136), right: arm("M72 94q12 14 12 34", 84, 136) };
  const arms = pose === "cheer" ? arm("M28 94Q10 84 8 62", 8, 53) + arm("M72 94q18-10 20-32", 92, 53)
    : pose === "wave" ? down.left + arm("M72 94q18-10 20-32", 92, 53)
    : pose === "point" ? down.left + arm("M72 94q12 0 20-4", 93, 88)
    : mood === "thinking" ? down.left + arm("M72 96q12 8-2-8-6-6-8-14", 61, 70)
    : down.left + down.right;
  const legs = pose === "sit" ? `<path d='M30 132h40q14 0 14 14v36H70v-32H30z' fill='#495057'/>` : `<path d='M31 128h38v62H54v-44h-8v44H31z' fill='#495057'/>`;
  const body = `<path d='M28 134v-34q0-24 22-24t22 24v34z' fill='${shirt}'/>`;
  return {
    svg: wrap(100, 196, `${behind}${legs}${body}<circle cx='50' cy='42' r='28' fill='${skin}'/>${top}${eyes}${FACE[mood] ?? FACE.calm}${arms}`),
    aspect: 100 / 196,
  };
}
