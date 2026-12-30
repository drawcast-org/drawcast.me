/**
 * Places a scene can name, drawn behind everything else so that no frame is empty: `"scene": "meadow"`. Each is a
 * background from top to bottom and a quiet picture as large as the frame. They are pale or dim enough to put any
 * subject on. The guide says where the ground of each is.
 */
import type { SceneFill } from "./types.ts";

/** Repeatable scatter: n points over a box. */
function scatter(n: number, x: number, y: number, w: number, h: number, seed: number): [number, number, number][] {
  let s = seed;
  const next = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, () => [Math.round(x + next() * w), Math.round(y + next() * h), next()]);
}

const cloud = (x: number, y: number, k: number, fill = "#fff", opacity = 0.85) =>
  `<path transform='translate(${x} ${y}) scale(${k})' d='M30 70a22 22 0 0 1-2-44 30 30 0 0 1 56-8 24 24 0 0 1 8 52z' fill='${fill}' opacity='${opacity}'/>`;
const stars = (n: number, h: number, seed: number) =>
  scatter(n, 0, 0, 1280, h, seed).map(([x, y, r]) => `<circle cx='${x}' cy='${y}' r='${(1 + r * 2).toFixed(1)}' fill='#fff' opacity='${(0.35 + r * 0.6).toFixed(2)}'/>`).join("");
const windows = (x: number, y: number, w: number, h: number, seed: number) =>
  scatter(Math.round((w * h) / 2600), x + 8, y + 12, w - 22, h - 30, seed).map(([a, b]) => `<rect x='${a}' y='${b}' width='9' height='12' fill='#ffd43b' opacity='.55'/>`).join("");
const skyline = (y: number, fill: string, blocks: [number, number, number][], lit: boolean) =>
  blocks.map(([x, w, h], i) => `<rect x='${x}' y='${y - h}' width='${w}' height='${h}' fill='${fill}'/>${lit ? windows(x, y - h, w, h, 11 + i * 7) : ""}`).join("");

const FAR: [number, number, number][] = [[-10, 90, 190], [90, 70, 260], [170, 110, 170], [300, 60, 300], [370, 120, 210], [510, 80, 150], [600, 100, 270], [720, 70, 190], [800, 120, 240], [940, 60, 320], [1010, 100, 180], [1120, 80, 250], [1210, 90, 200]];
const NEAR: [number, number, number][] = [[20, 110, 120], [220, 90, 160], [420, 130, 100], [640, 90, 150], [860, 120, 110], [1060, 100, 160], [1200, 100, 120]];

interface Place { fill: SceneFill; draw: string }
const PLACES: Record<string, Place> = {
  meadow: {
    fill: ["#8fd0ff", "#e8f7ff"],
    draw: `<circle cx='1130' cy='110' r='120' fill='#fff3bf' opacity='.5'/><circle cx='1130' cy='110' r='58' fill='#ffe066'/>${cloud(120, 70, 1.5)}${cloud(620, 40, 1.1)}${cloud(880, 150, 0.9)}
<path d='M0 520q160-110 340-40t330-50 330 10 280-50v330H0z' fill='#a9e2a0'/><path d='M0 575q220-50 460-15t420-10 400 0v170H0z' fill='#69c46d'/><path d='M0 640q300-30 640-8t640-6v94H0z' fill='#57b35c'/>`,
  },
  sunset: {
    fill: ["#ff9e6d", "#ffe0b0"],
    draw: `<circle cx='900' cy='470' r='190' fill='#fff3bf' opacity='.45'/><circle cx='900' cy='470' r='110' fill='#ffd43b'/>${cloud(140, 90, 1.5, "#ffc9a3", 0.9)}${cloud(560, 150, 1.1, "#ffd8bf", 0.9)}
<path d='M0 500q190-120 400-30t400-40 480 10v280H0z' fill='#c97b63'/><path d='M0 580q240-50 520-10t760-14v164H0z' fill='#8f4f4a'/>`,
  },
  night: {
    fill: ["#0b1030", "#2b3b7c"],
    draw: `${stars(90, 460, 7)}<circle cx='1110' cy='130' r='100' fill='#fff' opacity='.08'/><circle cx='1110' cy='130' r='52' fill='#fff3bf'/><circle cx='1130' cy='118' r='46' fill='#141c48'/>
<path d='M0 520q200-120 420-40t400-50 460 20v270H0z' fill='#18224f'/><path d='M0 585q260-50 560-12t720-12v159H0z' fill='#10183b'/>`,
  },
  city: {
    fill: ["#1d2a5b", "#e08a7a"],
    draw: `${stars(40, 260, 23)}${skyline(600, "#26346b", FAR, false)}${skyline(600, "#17214a", NEAR, true)}<rect y='600' width='1280' height='120' fill='#2b2f45'/><path d='M0 660h1280' stroke='#ffd43b' stroke-width='6' stroke-dasharray='60 46' opacity='.7'/>`,
  },
  room: {
    fill: ["#fdebd3", "#f8dcb8"],
    draw: `<path d='M0 560h1280v160H0z' fill='#c48a5a'/><path d='M0 600h1280M0 650h1280M210 560v40M640 600v50M980 560v40M400 650v70M1100 650v70' stroke='#a87245' stroke-width='4'/><path d='M0 546h1280v16H0z' fill='#fff6e9'/>
<rect x='900' y='110' width='260' height='230' rx='8' fill='#bfe3ff' stroke='#fff' stroke-width='16'/><path d='M1030 110v230M900 225h260' stroke='#fff' stroke-width='10'/>${cloud(925, 130, 0.8)}
<rect x='120' y='130' width='170' height='130' rx='4' fill='#ffd8a8' stroke='#b98252' stroke-width='10'/><path d='M130 240l45-55 34 34 26-20 45 41z' fill='#8ecf8a'/>`,
  },
  sea: {
    fill: ["#9ad6ff", "#e6f6ff"],
    draw: `<circle cx='1090' cy='120' r='56' fill='#ffe066'/>${cloud(170, 80, 1.5)}${cloud(700, 60, 1.1)}<path d='M0 430h1280v290H0z' fill='#2b7fc3'/><path d='M0 520h1280v200H0z' fill='#236fae'/><path d='M0 610h1280v110H0z' fill='#1b5e99'/>
<g fill='none' stroke='#fff' stroke-width='4' stroke-linecap='round' opacity='.35'>${scatter(26, 20, 455, 1200, 240, 5).map(([x, y]) => `<path d='M${x} ${y}q14-9 28 0t28 0'/>`).join("")}</g>`,
  },
  underwater: {
    fill: ["#1a86c7", "#062a4d"],
    draw: `<g fill='#fff' opacity='.07'><path d='M180 0h110L120 720H-60zM470 0h80l-60 720H300zM800 0h130l90 720H820z'/></g><g fill='none' stroke='#fff' stroke-width='3' opacity='.3'>${scatter(30, 20, 60, 1240, 560, 31).map(([x, y, r]) => `<circle cx='${x}' cy='${y}' r='${Math.round(4 + r * 9)}'/>`).join("")}</g>
<path d='M0 650q180-40 380-10t420-14 480 6v88H0z' fill='#0b3b5e'/><g fill='none' stroke='#14746f' stroke-width='12' stroke-linecap='round'><path d='M90 660q-22-60 4-110t-4-90M130 664q20-46 0-86M1190 656q24-60-2-116t8-84M1150 660q-18-40 2-80'/></g>`,
  },
  underground: {
    fill: ["#a5d8ff", "#dff1ff"],
    draw: `${cloud(140, 50, 1.2)}${cloud(980, 80, 1)}<path d='M0 262h1280v26H0z' fill='#69c46d'/><path d='M0 286h1280v434H0z' fill='#a9744a'/><path d='M0 440q320-26 640 0t640 0v280H0z' fill='#8d5c39'/><path d='M0 590q320 24 640 0t640 0v130H0z' fill='#6f452a'/>
<g fill='#c79a72' opacity='.55'>${scatter(34, 10, 310, 1250, 390, 17).map(([x, y, r]) => `<ellipse cx='${x}' cy='${y}' rx='${Math.round(6 + r * 13)}' ry='${Math.round(4 + r * 8)}'/>`).join("")}</g>`,
  },
  body: {
    fill: ["#ffd3d9", "#ffb3bf"],
    draw: `<g fill='#ff8fa0' opacity='.28'>${scatter(26, 0, 20, 1280, 700, 41).map(([x, y, r]) => `<ellipse cx='${x}' cy='${y}' rx='${Math.round(34 + r * 48)}' ry='${Math.round(24 + r * 32)}' transform='rotate(${Math.round(r * 180)} ${x} ${y})'/>`).join("")}</g>
<path d='M0 0h1280v46q-160 34-320 8t-320 10-320-6T0 50z' fill='#f0788c' opacity='.75'/><path d='M0 720h1280v-46q-160-34-320-8t-320-10-320 6T0 670z' fill='#f0788c' opacity='.75'/>`,
  },
  space: {
    fill: ["#05060f", "#221452"],
    draw: `${stars(130, 720, 3)}<circle cx='1120' cy='590' r='150' fill='#5f3dc4' opacity='.45'/><circle cx='150' cy='130' r='46' fill='#e8590c' opacity='.5'/><ellipse cx='150' cy='130' rx='82' ry='16' fill='none' stroke='#ffa94d' stroke-width='6' opacity='.5' transform='rotate(-18 150 130)'/>`,
  },
  grid: {
    fill: ["#16264d", "#0d1733"],
    draw: `<g stroke='#7aa7ff' stroke-width='1.5' opacity='.16'>${Array.from({ length: 31 }, (_, i) => `<path d='M${(i + 1) * 40} 0v720'/>`).join("")}${Array.from({ length: 17 }, (_, i) => `<path d='M0 ${(i + 1) * 40}h1280'/>`).join("")}</g>`,
  },
  paper: {
    fill: ["#fffaf0", "#fdf0d8"],
    draw: `<g fill='#e8cfa0' opacity='.6'>${Array.from({ length: 31 * 17 }, (_, i) => `<circle cx='${((i % 31) + 1) * 40}' cy='${(Math.floor(i / 31) + 1) * 40}' r='2.4'/>`).join("")}</g>`,
  },
};
export const PLACE_NAMES = Object.keys(PLACES);

export function scenery(name: string): { fill: SceneFill; svg: string } | null {
  if (!Object.hasOwn(PLACES, name)) return null;
  const { fill, draw } = PLACES[name];
  return { fill: [...fill], svg: `<svg xmlns='http://www.w3.org/2000/svg' width='1280' height='720' viewBox='0 0 1280 720'>${draw}</svg>` };
}
