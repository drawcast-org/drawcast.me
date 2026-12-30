/** For the player tests: a stand-in for drawcast.me/speech, which says every sentence as a tone. */

/** A 16-bit mono WAV of a 440 Hz tone. */
function tone(seconds: number, rate = 8000): Uint8Array {
  const samples = Math.round(seconds * rate);
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF"); view.setUint32(4, 36 + samples * 2, true); ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, "data"); view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), true);
  return bytes;
}

/** The answer to the body of a request: `perWord` seconds for each word, or for each Chinese character. */
export function speech(body: string, perWord = 0.3): string {
  const { sentences } = JSON.parse(body) as { sentences: string[] };
  const spoken = sentences.map((sentence) => {
    const words = [...sentence.matchAll(/[\u3400-\u9fff]|[\w']+/g)].map((m, i) => {
      const first = [...sentence.slice(0, m.index)].length;
      return [first, first + m[0].length, i * perWord];
    });
    return { seconds: Math.max(1, words.length) * perWord, words };
  });
  const seconds = spoken.reduce((n, s) => n + s.seconds, 0) + 0.28 * (spoken.length - 1);
  return JSON.stringify({ audio: Buffer.from(tone(seconds)).toString("base64"), sentences: spoken });
}

/**
 * Answers a page's requests to /speech, before the player's script is added to it. `mode` can be changed while it runs:
 * "ok", "refuse" to answer 400, or "wait" to hold the answers back until it is changed. `late` can have a mode of its
 * own for the steps that start with one of its keys.
 */
export async function answerSpeech(page: import("puppeteer-core").Page, mode: "ok" | "refuse" | "wait" = "ok", perWord = 0.3) {
  const state = { mode, asked: [] as string[][], late: {} as Record<string, "ok" | "refuse" | "wait"> };
  await page.exposeFunction("__speech", async (body: string) => {
    const { sentences } = JSON.parse(body) as { sentences: string[] };
    state.asked.push(sentences);
    const now = () => state.late[Object.keys(state.late).find((start) => sentences[0].startsWith(start)) ?? ""] ?? state.mode;
    while (now() === "wait" && !page.isClosed()) await new Promise((resolve) => setTimeout(resolve, 20));
    return now() === "ok" ? speech(body, perWord) : null;
  });
  await page.evaluate(() => {
    const real = window.fetch.bind(window);
    window.fetch = async (url, init) => {
      if (!String(url).endsWith("/speech")) return real(url, init);
      const answer = await (window as unknown as { __speech(body: string): Promise<string | null> }).__speech(String(init?.body));
      if (init?.signal?.aborted) throw init.signal.reason;
      return answer ? new Response(answer) : new Response("no", { status: 400 });
    };
  });
  return state;
}
