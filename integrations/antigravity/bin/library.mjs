/**
 * Zero-dependency local library for the Drawcast Antigravity plugin.
 *
 * Layout under the library directory (`DRAWCAST_LIBRARY_DIR`, default `~/.drawcast/antigravity/`):
 *   index.json                 metadata for every video, the user playlists and the preferences
 *   index.lock                 held while a process reads, changes and writes the index
 *   videos/<id>.json           one record per video: metadata, narration clips and the script
 *   videos/<id>.payload.json   the validated payload drawcast.me returned (kept apart so listing and
 *                              exporting never parse multi-megabyte payloads)
 *   packs/*.drawcast-pack.json exported packs
 *
 * Every write goes to a temporary file first and is then renamed over the target, so a crash never
 * leaves half a file behind; temporary files a crash left behind are removed on the next start.
 * Every read-modify-write of the index happens under `index.lock` (exclusive create, retried, broken
 * when stale), so two plugin processes never lose each other's changes.
 *
 * A missing index is rebuilt from `videos/`. An index that is not valid JSON, or has the wrong shape,
 * is moved aside as `index.corrupt-<time>.json` and rebuilt, keeping any playlists and preferences it
 * still has. Errors reading the file (a lock held by another program) are retried and then reported
 * without writing anything, and an index written by a newer version of the plugin is never touched.
 */

import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fitStepTiming } from "./transcript-timeline.mjs";

export const LIBRARY_FORMAT = 1;
export const PACK_FORMAT = 1;
export const ID_RE = /^[a-f0-9]{8,64}$/;
export const MAX_NAME_LENGTH = 80;
export const MAX_TITLE_LENGTH = 200;
export const MAX_SCRIPT_BYTES = 512 * 1024;
export const MAX_STORED_PAYLOAD_BYTES = 8 * 1024 * 1024;
/** Narration clip lists larger than this are not kept (they are recorded as dropped). */
export const MAX_STORED_NARRATION_BYTES = 2 * 1024 * 1024;
export const MAX_PACK_BYTES = 4 * 1024 * 1024;
export const MAX_PACK_VIDEOS = 500;
export const MAX_PLAYLISTS = 200;
export const MAX_PLAYLIST_ITEMS = 1000;
export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 200;
export const DEFAULT_MAX_VIDEOS = 500;
export const DEFAULT_MAX_BYTES = 500 * 1024 * 1024;
export const SUPPORTED_LANGUAGES = ["en", "zh-CN"];

const RETRYABLE_IO = new Set(["EBUSY", "EPERM", "EACCES", "EMFILE", "ENFILE", "EAGAIN"]);
const TEMP_FILE_MAX_AGE_MS = 60_000;

export class LibraryError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "LibraryError";
    this.code = code;
  }
}

export function resolveLibraryDir(env = process.env) {
  const fromEnv = typeof env.DRAWCAST_LIBRARY_DIR === "string" ? env.DRAWCAST_LIBRARY_DIR.trim() : "";
  return resolve(fromEnv || join(homedir(), ".drawcast", "antigravity"));
}

/** `DRAWCAST_LIBRARY=off` (or 0 / false / no) turns automatic saving and the library tools off. */
export function isLibraryDisabled(env = process.env) {
  const v = typeof env.DRAWCAST_LIBRARY === "string" ? env.DRAWCAST_LIBRARY.trim().toLowerCase() : "";
  return v === "off" || v === "0" || v === "false" || v === "no";
}

/** Caps from `DRAWCAST_LIBRARY_MAX_VIDEOS` and `DRAWCAST_LIBRARY_MAX_MB` (positive numbers; defaults otherwise). */
export function resolveLibraryLimits(env = process.env) {
  const num = (raw) => {
    const n = Number(typeof raw === "string" ? raw.trim() : raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const videos = num(env.DRAWCAST_LIBRARY_MAX_VIDEOS);
  const mb = num(env.DRAWCAST_LIBRARY_MAX_MB);
  return {
    maxVideos: videos ? Math.floor(videos) : DEFAULT_MAX_VIDEOS,
    maxBytes: mb ? Math.floor(mb * 1024 * 1024) : DEFAULT_MAX_BYTES,
  };
}

/** JSON with object keys sorted at every level, so equal scripts always hash the same. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function videoIdForScript(script) {
  return createHash("sha256").update(canonicalJson(script), "utf8").digest("hex").slice(0, 16);
}

export function assertId(id, what = "id") {
  if (typeof id !== "string" || !ID_RE.test(id)) {
    throw new LibraryError("invalid", `${what} must match ${ID_RE}.`);
  }
  return id;
}

function cleanText(raw, maxLen) {
  if (typeof raw !== "string") return "";
  // Drop control characters, collapse whitespace, cap the length (by code points so CJK is never cut mid-character).
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return [...cleaned].slice(0, maxLen).join("");
}

export function cleanName(raw) {
  const name = cleanText(raw, MAX_NAME_LENGTH);
  if (!name) throw new LibraryError("name_required", "A non-empty name is required.");
  return name;
}

function nameKey(name) {
  return name.toLocaleLowerCase("en-US");
}

/** Checks the shape of a Drawcast v1 script well enough to store and replay it. */
export function validateScriptShape(script) {
  if (!script || typeof script !== "object" || Array.isArray(script)) {
    throw new LibraryError("invalid_script", "script must be a Drawcast JSON object.");
  }
  if (script.drawcast !== 1 || !Array.isArray(script.steps)) {
    throw new LibraryError("invalid_script", "script must be a Drawcast v1 object with a steps array.");
  }
  const bytes = Buffer.byteLength(canonicalJson(script), "utf8");
  if (bytes > MAX_SCRIPT_BYTES) {
    throw new LibraryError("too_large", `script is ${bytes} bytes; the library keeps scripts up to ${MAX_SCRIPT_BYTES} bytes.`);
  }
  return bytes;
}

export function estimateDurationSec(script) {
  const steps = Array.isArray(script?.steps) ? script.steps : [];
  let total = 0;
  for (const step of steps) {
    const timing = typeof step?.say === "string" ? fitStepTiming(step.say) : null;
    total += timing ? timing.duration : 1;
  }
  return Math.round(total * 10) / 10;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function atomicWriteFileSync(target, text) {
  const tmp = `${target}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tmp, text, "utf8");
  // Windows can briefly refuse the rename while another process (an indexer, antivirus) has the target open.
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(tmp, target);
      return;
    } catch (err) {
      if (attempt >= 6 || !RETRYABLE_IO.has(err?.code)) {
        try {
          unlinkSync(tmp);
        } catch {
          // ignore
        }
        throw err;
      }
      sleepSync(15 * (attempt + 1));
    }
  }
}

function nowIso() {
  return new Date().toISOString();
}

function newPlaylistId() {
  return randomBytes(6).toString("hex");
}

function emptyIndex() {
  return { drawcastLibrary: LIBRARY_FORMAT, videos: {}, playlists: [], prefs: {} };
}

function plural(n, one, other) {
  return `${n} ${n === 1 ? one : other}`;
}

function metaFromRecord(rec, bytes = null) {
  return {
    id: rec.id,
    title: typeof rec.title === "string" ? rec.title : "",
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    stepCount: Number.isFinite(rec.stepCount) ? rec.stepCount : 0,
    approxDurationSec: Number.isFinite(rec.approxDurationSec) ? rec.approxDurationSec : null,
    speed: Number.isFinite(rec.speed) ? rec.speed : 1,
    hasNarration: Array.isArray(rec.narration) && rec.narration.length > 0,
    narrationDropped: Boolean(rec.narrationDropped),
    hasPayload: Boolean(rec.hasPayload || rec.payload),
    bytes: Number.isFinite(bytes) ? bytes : Number.isFinite(rec.bytes) ? rec.bytes : 0,
  };
}

function sanitizePlaylists(raw) {
  const out = [];
  const seenIds = new Set();
  for (const pl of Array.isArray(raw) ? raw : []) {
    if (!pl || typeof pl !== "object" || typeof pl.id !== "string" || !ID_RE.test(pl.id) || seenIds.has(pl.id)) continue;
    const name = cleanText(pl.name, MAX_NAME_LENGTH);
    if (!name) continue;
    seenIds.add(pl.id);
    const seen = new Set();
    const itemIds = (Array.isArray(pl.itemIds) ? pl.itemIds : []).filter((x) => {
      if (typeof x !== "string" || !ID_RE.test(x) || seen.has(x)) return false;
      seen.add(x);
      return true;
    });
    out.push({
      id: pl.id,
      name,
      createdAt: typeof pl.createdAt === "string" ? pl.createdAt : nowIso(),
      updatedAt: typeof pl.updatedAt === "string" ? pl.updatedAt : nowIso(),
      itemIds,
    });
  }
  return out;
}

function sanitizePrefs(raw) {
  const prefs = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw) && SUPPORTED_LANGUAGES.includes(raw.language)) {
    prefs.language = raw.language;
  }
  return prefs;
}

function hasIndexShape(idx) {
  return (
    idx &&
    typeof idx === "object" &&
    !Array.isArray(idx) &&
    idx.drawcastLibrary === LIBRARY_FORMAT &&
    idx.videos &&
    typeof idx.videos === "object" &&
    !Array.isArray(idx.videos) &&
    Array.isArray(idx.playlists)
  );
}

export class DrawcastLibrary {
  /**
   * @param {string} dir library directory
   * @param {{maxVideos?: number, maxBytes?: number, lockTimeoutMs?: number, staleLockMs?: number}} [options]
   */
  constructor(dir, options = {}) {
    if (typeof dir !== "string" || !dir.trim()) throw new LibraryError("invalid", "library directory is required.");
    this.dir = resolve(dir);
    this.videosDir = join(this.dir, "videos");
    this.packsDir = join(this.dir, "packs");
    this.indexPath = join(this.dir, "index.json");
    this.lockPath = join(this.dir, "index.lock");
    this.maxVideos = Number.isFinite(options.maxVideos) && options.maxVideos > 0 ? options.maxVideos : DEFAULT_MAX_VIDEOS;
    this.maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0 ? options.maxBytes : DEFAULT_MAX_BYTES;
    this.lockTimeoutMs = Number.isFinite(options.lockTimeoutMs) ? options.lockTimeoutMs : 5000;
    this.staleLockMs = Number.isFinite(options.staleLockMs) ? options.staleLockMs : 15_000;
    this._lockDepth = 0;
    this._cleaned = false;
  }

  // ---------- locking and storage ----------

  _ensureDirs() {
    mkdirSync(this.videosDir, { recursive: true });
  }

  /** Runs `fn` while holding `index.lock`; re-entrant within one process. */
  _withLock(fn) {
    if (this._lockDepth > 0) {
      this._lockDepth++;
      try {
        return fn();
      } finally {
        this._lockDepth--;
      }
    }
    this._ensureDirs();
    const started = Date.now();
    for (let attempt = 0; ; attempt++) {
      try {
        const fd = openSync(this.lockPath, "wx");
        try {
          writeSync(fd, `${process.pid} ${nowIso()}\n`);
        } finally {
          closeSync(fd);
        }
        break;
      } catch (err) {
        if (err?.code !== "EEXIST" && !RETRYABLE_IO.has(err?.code)) throw err;
        let age = 0;
        try {
          age = Date.now() - statSync(this.lockPath).mtimeMs;
        } catch {
          continue; // released between our attempts
        }
        if (age > this.staleLockMs) {
          // A process that crashed while holding the lock; break it.
          try {
            unlinkSync(this.lockPath);
          } catch {
            // someone else broke it first
          }
          continue;
        }
        if (Date.now() - started > this.lockTimeoutMs) {
          throw new LibraryError("busy", "The library is busy in another Drawcast process; try again.");
        }
        sleepSync(Math.min(40, 4 + attempt * 2));
      }
    }
    this._lockDepth = 1;
    try {
      if (!this._cleaned) {
        this._cleaned = true;
        this._removeStaleTempFiles();
      }
      return fn();
    } finally {
      this._lockDepth = 0;
      try {
        unlinkSync(this.lockPath);
      } catch {
        // ignore
      }
    }
  }

  /** Removes `*.tmp` files a crashed write left behind (only old ones: another process may be mid-write). */
  _removeStaleTempFiles() {
    for (const dir of [this.dir, this.videosDir, this.packsDir]) {
      let names = [];
      try {
        names = readdirSync(dir);
      } catch {
        continue;
      }
      for (const name of names) {
        if (!name.endsWith(".tmp")) continue;
        const file = join(dir, name);
        try {
          if (Date.now() - statSync(file).mtimeMs > TEMP_FILE_MAX_AGE_MS) unlinkSync(file);
        } catch {
          // ignore
        }
      }
    }
  }

  _videoPath(id) {
    assertId(id, "video id");
    return join(this.videosDir, `${id}.json`);
  }

  _payloadPath(id) {
    assertId(id, "video id");
    return join(this.videosDir, `${id}.payload.json`);
  }

  _readRecord(id) {
    const file = this._videoPath(id);
    if (!existsSync(file)) return null;
    try {
      const rec = JSON.parse(readFileSync(file, "utf8"));
      if (!rec || typeof rec !== "object" || rec.id !== id || !rec.script) return null;
      return rec;
    } catch {
      return null;
    }
  }

  _readPayload(id, rec) {
    if (rec?.payload) return rec.payload; // records written before payloads moved to their own file
    const file = this._payloadPath(id);
    if (!existsSync(file)) return null;
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  }

  _fileSize(file) {
    try {
      return statSync(file).size;
    } catch {
      return 0;
    }
  }

  /** Writes the record (and the payload when given) and returns the bytes both use on disk. */
  _writeRecord(rec, payloadText = null) {
    this._ensureDirs();
    if (payloadText !== null) atomicWriteFileSync(this._payloadPath(rec.id), payloadText);
    const { payload: _legacy, ...clean } = rec;
    atomicWriteFileSync(this._videoPath(rec.id), JSON.stringify(clean));
    return this._fileSize(this._videoPath(rec.id)) + this._fileSize(this._payloadPath(rec.id));
  }

  _listVideoFiles() {
    if (!existsSync(this.videosDir)) return [];
    return readdirSync(this.videosDir)
      .filter((f) => f.endsWith(".json") && !f.endsWith(".payload.json"))
      .map((f) => f.slice(0, -5))
      .filter((id) => ID_RE.test(id));
  }

  _metaFromDisk(id) {
    const rec = this._readRecord(id);
    if (!rec) return null;
    return metaFromRecord(rec, this._fileSize(this._videoPath(id)) + this._fileSize(this._payloadPath(id)));
  }

  _rebuildIndex(base = emptyIndex()) {
    const idx = { ...emptyIndex(), playlists: base.playlists ?? [], prefs: base.prefs ?? {} };
    for (const id of this._listVideoFiles()) {
      const meta = this._metaFromDisk(id);
      if (meta) idx.videos[id] = meta;
    }
    return idx;
  }

  /** Raw file read (a seam for tests that simulate a locked file). */
  _readFile(file) {
    return readFileSync(file, "utf8");
  }

  /** Reads index.json, retrying transient I/O errors; returns null when it does not exist. */
  _readIndexText() {
    for (let attempt = 0; ; attempt++) {
      try {
        return this._readFile(this.indexPath);
      } catch (err) {
        if (err?.code === "ENOENT") return null;
        if (!RETRYABLE_IO.has(err?.code) || attempt >= 8) {
          throw new LibraryError("io", `Could not read the library index (${err?.code ?? err?.message}); nothing was changed.`);
        }
        sleepSync(20 * (attempt + 1));
      }
    }
  }

  /** Loads the index (call with the lock held). */
  _loadIndex() {
    this._ensureDirs();
    const text = this._readIndexText();
    if (text === null) {
      const rebuilt = this._rebuildIndex();
      this._saveIndex(rebuilt);
      return rebuilt;
    }
    let parsed;
    let parseFailed = false;
    try {
      parsed = JSON.parse(text);
    } catch {
      parseFailed = true;
    }
    if (!parseFailed && parsed && typeof parsed === "object" && typeof parsed.drawcastLibrary === "number" && parsed.drawcastLibrary > LIBRARY_FORMAT) {
      throw new LibraryError(
        "newer_version",
        `The library index was written by a newer Drawcast plugin (format ${parsed.drawcastLibrary}); update the plugin. Nothing was changed.`,
      );
    }
    if (parseFailed || !hasIndexShape(parsed)) {
      // Keep whatever playlists and preferences the damaged index still holds.
      const salvage = !parseFailed && parsed && typeof parsed === "object"
        ? { playlists: sanitizePlaylists(parsed.playlists), prefs: sanitizePrefs(parsed.prefs) }
        : {};
      const aside = join(this.dir, `index.corrupt-${Date.now()}.json`);
      try {
        renameSync(this.indexPath, aside);
        process.stderr.write(`[drawcast] Library index was damaged; moved it to ${aside} and rebuilt it from videos/.\n`);
      } catch {
        // ignore: the rebuilt index replaces it below
      }
      const rebuilt = this._rebuildIndex(salvage);
      this._saveIndex(rebuilt);
      return rebuilt;
    }
    const idx = emptyIndex();
    for (const [id, meta] of Object.entries(parsed.videos)) {
      if (ID_RE.test(id) && meta && typeof meta === "object") idx.videos[id] = { ...meta, id };
    }
    idx.playlists = sanitizePlaylists(parsed.playlists);
    idx.prefs = sanitizePrefs(parsed.prefs);
    return idx;
  }

  _saveIndex(idx) {
    this._ensureDirs();
    atomicWriteFileSync(this.indexPath, JSON.stringify(idx, null, 1));
  }

  /** Brings the index in line with `videos/` (call with the lock held). */
  _reconcile(idx) {
    const onDisk = new Set(this._listVideoFiles());
    let changed = false;
    for (const id of Object.keys(idx.videos)) {
      if (!onDisk.has(id)) {
        delete idx.videos[id];
        changed = true;
      }
    }
    for (const id of onDisk) {
      if (!idx.videos[id]) {
        const meta = this._metaFromDisk(id);
        if (meta) {
          idx.videos[id] = meta;
          changed = true;
        }
      }
    }
    for (const pl of idx.playlists) {
      const kept = pl.itemIds.filter((id) => idx.videos[id]);
      if (kept.length !== pl.itemIds.length) {
        pl.itemIds = kept;
        changed = true;
      }
    }
    if (changed) this._saveIndex(idx);
    return idx;
  }

  _findPlaylist(idx, playlistId) {
    assertId(playlistId, "playlist id");
    const pl = idx.playlists.find((p) => p.id === playlistId);
    if (!pl) throw new LibraryError("not_found", `No playlist with id ${playlistId}.`);
    return pl;
  }

  _findPlaylistByName(idx, name) {
    const key = nameKey(name);
    return idx.playlists.find((p) => nameKey(p.name) === key) ?? null;
  }

  _createPlaylistIn(idx, name) {
    const clean = cleanName(name);
    if (this._findPlaylistByName(idx, clean)) {
      throw new LibraryError("name_taken", `A playlist named "${clean}" already exists.`);
    }
    if (idx.playlists.length >= MAX_PLAYLISTS) {
      throw new LibraryError("limit", `The library holds at most ${MAX_PLAYLISTS} playlists.`);
    }
    const at = nowIso();
    const pl = { id: newPlaylistId(), name: clean, createdAt: at, updatedAt: at, itemIds: [] };
    idx.playlists.push(pl);
    return pl;
  }

  _addItems(pl, ids, position) {
    const skipped = [];
    const fresh = [];
    for (const id of ids) {
      if (pl.itemIds.includes(id) || fresh.includes(id)) skipped.push(id);
      else fresh.push(id);
    }
    if (pl.itemIds.length + fresh.length > MAX_PLAYLIST_ITEMS) {
      throw new LibraryError("limit", `A playlist holds at most ${MAX_PLAYLIST_ITEMS} videos.`);
    }
    const at = Number.isInteger(position) ? Math.max(0, Math.min(pl.itemIds.length, position)) : pl.itemIds.length;
    pl.itemIds.splice(at, 0, ...fresh);
    if (fresh.length) pl.updatedAt = nowIso();
    return { added: fresh, skipped };
  }

  _playlistSummary(pl) {
    return { id: pl.id, name: pl.name, createdAt: pl.createdAt, updatedAt: pl.updatedAt, count: pl.itemIds.length };
  }

  _allIdsNewestFirst(idx) {
    return Object.values(idx.videos)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || a.id.localeCompare(b.id))
      .map((m) => m.id);
  }

  _deleteFiles(id) {
    rmSync(this._videoPath(id), { force: true });
    rmSync(this._payloadPath(id), { force: true });
  }

  /**
   * Deletes the least recently shown videos until the library is within its caps. Videos in any user
   * playlist and the video just saved (`keepId`) are never pruned. Returns the pruned ids.
   */
  _prune(idx, keepId) {
    const inPlaylist = new Set(idx.playlists.flatMap((p) => p.itemIds));
    const metas = Object.values(idx.videos);
    let count = metas.length;
    let bytes = metas.reduce((sum, m) => sum + (Number(m.bytes) || 0), 0);
    if (count <= this.maxVideos && bytes <= this.maxBytes) return [];
    const candidates = metas
      .filter((m) => m.id !== keepId && !inPlaylist.has(m.id))
      .sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)) || a.id.localeCompare(b.id));
    const pruned = [];
    for (const m of candidates) {
      if (count <= this.maxVideos && bytes <= this.maxBytes) break;
      this._deleteFiles(m.id);
      delete idx.videos[m.id];
      count--;
      bytes -= Number(m.bytes) || 0;
      pruned.push(m.id);
    }
    if (pruned.length) {
      process.stderr.write(`[drawcast] Library over its limit; removed ${plural(pruned.length, "old video", "old videos")} that were in no playlist.\n`);
    }
    return pruned;
  }

  // ---------- videos ----------

  /**
   * Saves (or refreshes) a validated video. Re-saving the same script keeps its id, creation time and
   * custom title and only moves `updatedAt`; `speed` and `narration` keep their stored values unless
   * new ones are given. `playlist` files the video into a playlist by name, creating it when needed.
   */
  saveVideo({ script, payload = null, speed, narration, playlist = null } = {}) {
    validateScriptShape(script);
    const playlistName = playlist !== null && playlist !== undefined && playlist !== "" ? cleanName(playlist) : null;
    const id = videoIdForScript(script);
    return this._withLock(() => {
      const idx = this._loadIndex();
      const existing = this._readRecord(id);
      const at = nowIso();
      const scriptTitle = cleanText(script.title, MAX_TITLE_LENGTH);

      let payloadText = null;
      if (payload && typeof payload === "object") {
        const text = JSON.stringify(payload);
        if (Buffer.byteLength(text, "utf8") <= MAX_STORED_PAYLOAD_BYTES) payloadText = text;
      }

      let storedNarration = existing?.narration ?? null;
      let narrationDropped = Boolean(existing?.narrationDropped);
      if (Array.isArray(narration) && narration.length) {
        if (Buffer.byteLength(JSON.stringify(narration), "utf8") <= MAX_STORED_NARRATION_BYTES) {
          storedNarration = narration;
          narrationDropped = false;
        } else {
          storedNarration = null;
          narrationDropped = true;
          process.stderr.write(`[drawcast] Narration for ${id} is over ${MAX_STORED_NARRATION_BYTES} bytes; not kept in the library.\n`);
        }
      }

      const speedOk = typeof speed === "number" && Number.isFinite(speed) && speed >= 0.25 && speed <= 4;
      const rec = {
        id,
        title: existing?.customTitle ? existing.title : scriptTitle,
        customTitle: Boolean(existing?.customTitle),
        createdAt: existing?.createdAt ?? at,
        updatedAt: at,
        stepCount: script.steps.length,
        approxDurationSec: estimateDurationSec(script),
        speed: speedOk ? speed : Number.isFinite(existing?.speed) ? existing.speed : 1,
        narration: storedNarration,
        narrationDropped,
        hasPayload: Boolean(payloadText) || Boolean(existing?.hasPayload || existing?.payload),
        script,
      };
      if (!payloadText && existing?.payload) payloadText = JSON.stringify(existing.payload); // migrate inline payloads
      const bytes = this._writeRecord(rec, payloadText);
      idx.videos[id] = metaFromRecord(rec, bytes);

      let playlistInfo = null;
      if (playlistName) {
        const pl = this._findPlaylistByName(idx, playlistName) ?? this._createPlaylistIn(idx, playlistName);
        this._addItems(pl, [id]);
        playlistInfo = { id: pl.id, name: pl.name };
      }
      const pruned = this._prune(idx, id);
      this._saveIndex(idx);
      return { video: idx.videos[id], created: !existing, playlist: playlistInfo, pruned };
    });
  }

  listVideos({ playlistId = null, offset = 0, limit = DEFAULT_LIST_LIMIT } = {}) {
    if (playlistId !== null && playlistId !== undefined && playlistId !== "") assertId(playlistId, "playlist id");
    return this._withLock(() => {
      const idx = this._reconcile(this._loadIndex());
      const safeOffset = Number.isInteger(offset) && offset > 0 ? offset : 0;
      const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, MAX_LIST_LIMIT) : DEFAULT_LIST_LIMIT;
      let ids;
      let playlist = null;
      if (playlistId === null || playlistId === undefined || playlistId === "") {
        ids = this._allIdsNewestFirst(idx);
      } else {
        const pl = this._findPlaylist(idx, playlistId);
        ids = pl.itemIds.slice();
        playlist = this._playlistSummary(pl);
      }
      const page = ids.slice(safeOffset, safeOffset + safeLimit).map((id) => idx.videos[id]);
      const next = safeOffset + safeLimit < ids.length ? safeOffset + safeLimit : null;
      return {
        playlistId: playlist ? playlist.id : null,
        playlist,
        total: ids.length,
        offset: safeOffset,
        limit: safeLimit,
        nextOffset: next,
        ids,
        items: page,
        playlists: idx.playlists.map((p) => this._playlistSummary(p)),
        prefs: { ...idx.prefs },
      };
    });
  }

  /** One video with its script, narration and payload (payload read from its own file). */
  getVideo(id) {
    assertId(id, "video id");
    const rec = this._readRecord(id);
    if (!rec) throw new LibraryError("not_found", `No video with id ${id}.`);
    return {
      video: metaFromRecord(rec, this._fileSize(this._videoPath(id)) + this._fileSize(this._payloadPath(id))),
      script: rec.script,
      narration: rec.narration ?? null,
      payload: this._readPayload(id, rec),
    };
  }

  renameVideo(id, title) {
    assertId(id, "video id");
    return this._withLock(() => {
      const idx = this._loadIndex();
      const rec = this._readRecord(id);
      if (!rec) throw new LibraryError("not_found", `No video with id ${id}.`);
      const clean = cleanText(title, MAX_TITLE_LENGTH);
      if (clean) {
        rec.title = clean;
        rec.customTitle = true;
      } else {
        rec.title = cleanText(rec.script?.title, MAX_TITLE_LENGTH);
        rec.customTitle = false;
      }
      rec.updatedAt = nowIso();
      const payloadText = rec.payload ? JSON.stringify(rec.payload) : null;
      if (rec.payload) rec.hasPayload = true;
      const bytes = this._writeRecord(rec, payloadText);
      idx.videos[id] = metaFromRecord(rec, bytes);
      this._saveIndex(idx);
      return idx.videos[id];
    });
  }

  deleteVideo(id) {
    assertId(id, "video id");
    return this._withLock(() => {
      const idx = this._loadIndex();
      if (!existsSync(this._videoPath(id)) && !idx.videos[id]) throw new LibraryError("not_found", `No video with id ${id}.`);
      this._deleteFiles(id);
      delete idx.videos[id];
      for (const pl of idx.playlists) {
        const before = pl.itemIds.length;
        pl.itemIds = pl.itemIds.filter((x) => x !== id);
        if (pl.itemIds.length !== before) pl.updatedAt = nowIso();
      }
      this._saveIndex(idx);
      return { deleted: id };
    });
  }

  // ---------- playlists ----------

  createPlaylist(name, videoIds = []) {
    return this._withLock(() => {
      const idx = this._loadIndex();
      const ids = this._checkVideoIds(idx, videoIds);
      const pl = this._createPlaylistIn(idx, name);
      this._addItems(pl, ids);
      this._saveIndex(idx);
      return this._playlistSummary(pl);
    });
  }

  renamePlaylist(playlistId, name) {
    assertId(playlistId, "playlist id");
    return this._withLock(() => {
      const idx = this._loadIndex();
      const pl = this._findPlaylist(idx, playlistId);
      const clean = cleanName(name);
      const clash = this._findPlaylistByName(idx, clean);
      if (clash && clash.id !== pl.id) throw new LibraryError("name_taken", `A playlist named "${clean}" already exists.`);
      pl.name = clean;
      pl.updatedAt = nowIso();
      this._saveIndex(idx);
      return this._playlistSummary(pl);
    });
  }

  deletePlaylist(playlistId) {
    assertId(playlistId, "playlist id");
    return this._withLock(() => {
      const idx = this._loadIndex();
      const pl = this._findPlaylist(idx, playlistId);
      idx.playlists = idx.playlists.filter((p) => p.id !== pl.id);
      this._saveIndex(idx);
      return { deleted: pl.id };
    });
  }

  _checkVideoIds(idx, videoIds) {
    if (!Array.isArray(videoIds)) throw new LibraryError("invalid", "videoIds must be an array.");
    if (videoIds.length > MAX_PLAYLIST_ITEMS) throw new LibraryError("limit", "Too many video ids.");
    for (const id of videoIds) {
      assertId(id, "video id");
      if (!idx.videos[id]) throw new LibraryError("not_found", `No video with id ${id}.`);
    }
    return videoIds;
  }

  addToPlaylist(playlistId, videoIds, position = null) {
    assertId(playlistId, "playlist id");
    if (Array.isArray(videoIds)) for (const id of videoIds) assertId(id, "video id");
    return this._withLock(() => {
      const idx = this._loadIndex();
      const pl = this._findPlaylist(idx, playlistId);
      const ids = this._checkVideoIds(idx, videoIds);
      const res = this._addItems(pl, ids, position);
      this._saveIndex(idx);
      return { playlist: this._playlistSummary(pl), itemIds: pl.itemIds.slice(), ...res };
    });
  }

  removeFromPlaylist(playlistId, videoIds) {
    assertId(playlistId, "playlist id");
    if (!Array.isArray(videoIds)) throw new LibraryError("invalid", "videoIds must be an array.");
    for (const id of videoIds) assertId(id, "video id");
    return this._withLock(() => {
      const idx = this._loadIndex();
      const pl = this._findPlaylist(idx, playlistId);
      const drop = new Set(videoIds);
      const before = pl.itemIds.length;
      pl.itemIds = pl.itemIds.filter((x) => !drop.has(x));
      if (pl.itemIds.length !== before) pl.updatedAt = nowIso();
      this._saveIndex(idx);
      return { playlist: this._playlistSummary(pl), itemIds: pl.itemIds.slice(), removed: before - pl.itemIds.length };
    });
  }

  /** Sets the full order of a playlist; `itemIds` must be a permutation of the current items. */
  reorderPlaylist(playlistId, itemIds) {
    assertId(playlistId, "playlist id");
    if (!Array.isArray(itemIds)) throw new LibraryError("invalid", "itemIds must be an array.");
    for (const id of itemIds) assertId(id, "video id");
    return this._withLock(() => {
      const idx = this._loadIndex();
      const pl = this._findPlaylist(idx, playlistId);
      const current = new Set(pl.itemIds);
      const proposed = new Set(itemIds);
      if (
        itemIds.length !== pl.itemIds.length ||
        proposed.size !== itemIds.length ||
        [...proposed].some((id) => !current.has(id))
      ) {
        throw new LibraryError("invalid", "itemIds must contain exactly the playlist's current items.");
      }
      pl.itemIds = itemIds.slice();
      pl.updatedAt = nowIso();
      this._saveIndex(idx);
      return { playlist: this._playlistSummary(pl), itemIds: pl.itemIds.slice() };
    });
  }

  // ---------- packs ----------

  /**
   * Builds a pack from a playlist, a selection of videos, or (with neither) the whole library, newest first,
   * and writes it under `packs/`. Packs over the import limits (videos or bytes) are refused, so every
   * exported pack can be imported again.
   */
  exportPack({ playlistId = null, videoIds = null, name = null } = {}) {
    const { ids, packName } = this._withLock(() => {
      const idx = this._reconcile(this._loadIndex());
      if (playlistId) {
        const pl = this._findPlaylist(idx, playlistId);
        return { ids: pl.itemIds.slice(), packName: pl.name };
      }
      if (Array.isArray(videoIds)) return { ids: this._checkVideoIds(idx, videoIds), packName: "Drawcast videos" };
      return { ids: this._allIdsNewestFirst(idx), packName: "Drawcast library" };
    });
    const finalName = name !== null && name !== undefined && name !== "" ? cleanName(name) : packName;
    if (ids.length > MAX_PACK_VIDEOS) {
      throw new LibraryError("too_large", `A pack holds at most ${MAX_PACK_VIDEOS} videos; this selection has ${ids.length}.`);
    }
    // Records hold the script and narration only; payloads live in separate files and are never read here.
    const videos = [];
    for (const id of ids) {
      const rec = this._readRecord(id);
      if (!rec) continue;
      const entry = { title: rec.title, script: rec.script, createdAt: rec.createdAt, speed: rec.speed };
      if (rec.narration) entry.narration = rec.narration;
      videos.push(entry);
    }
    const pack = { drawcastPack: PACK_FORMAT, name: finalName, exportedAt: nowIso(), videos };
    const text = JSON.stringify(pack, null, 2);
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > MAX_PACK_BYTES) {
      throw new LibraryError("too_large", `This pack would be ${bytes} bytes; packs can be at most ${MAX_PACK_BYTES} bytes.`);
    }
    mkdirSync(this.packsDir, { recursive: true });
    const slug = finalName
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "pack";
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
    const fileName = `${slug}-${stamp}-${randomBytes(2).toString("hex")}.drawcast-pack.json`;
    const path = join(this.packsDir, fileName);
    atomicWriteFileSync(path, text);
    return { pack, path, fileName, count: videos.length, bytes };
  }

  /**
   * Imports a pack (object or JSON text). Videos already in the library (same script id) are skipped.
   * With `intoPlaylist` (default), the pack's videos are also filed into the playlist named after the
   * pack, reusing an existing playlist of that name. The result says exactly what happened, including
   * videos that could not be saved and a playlist that was full.
   */
  importPack(input, { intoPlaylist = true } = {}) {
    let pack = input;
    if (typeof input === "string") {
      if (Buffer.byteLength(input, "utf8") > MAX_PACK_BYTES) {
        throw new LibraryError("too_large", `Packs can be at most ${MAX_PACK_BYTES} bytes.`);
      }
      try {
        pack = JSON.parse(input);
      } catch {
        throw new LibraryError("invalid_pack", "The pack is not valid JSON.");
      }
    } else if (pack && typeof pack === "object") {
      if (Buffer.byteLength(JSON.stringify(pack), "utf8") > MAX_PACK_BYTES) {
        throw new LibraryError("too_large", `Packs can be at most ${MAX_PACK_BYTES} bytes.`);
      }
    }
    if (!pack || typeof pack !== "object" || Array.isArray(pack) || pack.drawcastPack !== PACK_FORMAT || !Array.isArray(pack.videos)) {
      throw new LibraryError("invalid_pack", 'A pack must be {"drawcastPack": 1, "name": ..., "videos": [...]}.');
    }
    if (pack.videos.length > MAX_PACK_VIDEOS) {
      throw new LibraryError("too_large", `Packs can hold at most ${MAX_PACK_VIDEOS} videos.`);
    }
    const entries = [];
    let invalid = 0;
    for (const v of pack.videos) {
      try {
        if (!v || typeof v !== "object") throw new LibraryError("invalid_script", "bad entry");
        validateScriptShape(v.script);
        entries.push(v);
      } catch {
        invalid++;
      }
    }
    if (!entries.length) throw new LibraryError("invalid_pack", "The pack contains no valid Drawcast scripts.");

    return this._withLock(() => {
      const ids = [];
      let added = 0;
      let skipped = 0;
      let failed = 0;
      for (const v of entries) {
        const id = videoIdForScript(v.script);
        if (ids.includes(id)) {
          skipped++;
          continue;
        }
        if (this._readRecord(id)) {
          ids.push(id);
          skipped++;
          continue;
        }
        try {
          const speed = typeof v.speed === "number" && Number.isFinite(v.speed) && v.speed >= 0.25 && v.speed <= 4 ? v.speed : 1;
          const narration = Array.isArray(v.narration) ? v.narration.filter((n) => n && typeof n === "object").slice(0, 500) : null;
          this.saveVideo({ script: v.script, speed, narration });
          const title = cleanText(v.title, MAX_TITLE_LENGTH);
          if (title && title !== cleanText(v.script.title, MAX_TITLE_LENGTH)) this.renameVideo(id, title);
          ids.push(id);
          added++;
        } catch (err) {
          failed++;
          process.stderr.write(`[drawcast] Could not import a pack video: ${err?.message ?? err}\n`);
        }
      }

      let playlist = null;
      let playlistAdded = 0;
      let playlistSkipped = 0;
      let playlistError = null;
      if (intoPlaylist) {
        const idx = this._loadIndex();
        const name = cleanText(pack.name, MAX_NAME_LENGTH) || "Imported pack";
        let pl = this._findPlaylistByName(idx, name);
        const reused = Boolean(pl);
        try {
          if (!pl) pl = this._createPlaylistIn(idx, name);
          const res = this._addItems(pl, ids.filter((id) => idx.videos[id]));
          playlistAdded = res.added.length;
          playlistSkipped = res.skipped.length;
        } catch (err) {
          playlistError = err instanceof LibraryError ? err.code : "internal";
        }
        if (pl && !playlistError) this._saveIndex(idx);
        if (pl) playlist = { ...this._playlistSummary(pl), reused };
      }
      return { added, skipped, invalid, failed, ids, playlist, playlistAdded, playlistSkipped, playlistError };
    });
  }

  // ---------- preferences ----------

  getPrefs() {
    return this._withLock(() => ({ ...this._loadIndex().prefs }));
  }

  setPrefs(patch = {}) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new LibraryError("invalid", "prefs must be an object.");
    if ("language" in patch && patch.language !== null && !SUPPORTED_LANGUAGES.includes(patch.language)) {
      throw new LibraryError("invalid", `language must be one of ${SUPPORTED_LANGUAGES.join(", ")} or null.`);
    }
    return this._withLock(() => {
      const idx = this._loadIndex();
      if ("language" in patch) {
        if (patch.language === null) delete idx.prefs.language;
        else idx.prefs.language = patch.language;
      }
      this._saveIndex(idx);
      return { ...idx.prefs };
    });
  }
}

const libraries = new Map();

/**
 * Returns the library for `dir` (default: `DRAWCAST_LIBRARY_DIR` or `~/.drawcast/antigravity/`), with
 * the caps from `DRAWCAST_LIBRARY_MAX_VIDEOS` / `DRAWCAST_LIBRARY_MAX_MB`.
 */
export function getLibrary(dir = resolveLibraryDir(), env = process.env) {
  const key = resolve(dir);
  let lib = libraries.get(key);
  if (!lib) {
    lib = new DrawcastLibrary(key, resolveLibraryLimits(env));
    libraries.set(key, lib);
  }
  return lib;
}
