/**
 * Zero-dependency local library for the Drawcast Antigravity plugin.
 *
 * Layout under the library directory (`DRAWCAST_LIBRARY_DIR`, default `~/.drawcast/antigravity/`):
 *   index.json          metadata for every video, the user playlists and the preferences
 *   videos/<id>.json    one record per video: metadata, the script and (when small enough) the validated payload
 *   packs/*.json        exported packs
 *
 * Every write goes to a temporary file first and is then renamed over the target, so a crash never
 * leaves half a file behind. A missing or unreadable index is rebuilt from `videos/`; an unreadable
 * index is moved aside as `index.corrupt-<time>.json` first so nothing is silently thrown away.
 */

import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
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
export const MAX_PACK_BYTES = 4 * 1024 * 1024;
export const MAX_PACK_VIDEOS = 500;
export const MAX_PLAYLISTS = 200;
export const MAX_PLAYLIST_ITEMS = 1000;
export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 200;
export const SUPPORTED_LANGUAGES = ["en", "zh-CN"];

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
      if (attempt >= 6 || !["EPERM", "EACCES", "EBUSY"].includes(err?.code)) {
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

function metaFromRecord(rec) {
  return {
    id: rec.id,
    title: typeof rec.title === "string" ? rec.title : "",
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    stepCount: Number.isFinite(rec.stepCount) ? rec.stepCount : 0,
    approxDurationSec: Number.isFinite(rec.approxDurationSec) ? rec.approxDurationSec : null,
    speed: Number.isFinite(rec.speed) ? rec.speed : 1,
    hasNarration: Array.isArray(rec.narration) && rec.narration.length > 0,
    hasPayload: Boolean(rec.payload),
  };
}

function isValidIndex(idx) {
  return (
    idx &&
    typeof idx === "object" &&
    idx.drawcastLibrary === LIBRARY_FORMAT &&
    idx.videos &&
    typeof idx.videos === "object" &&
    !Array.isArray(idx.videos) &&
    Array.isArray(idx.playlists)
  );
}

function sanitizeIndex(idx) {
  const out = emptyIndex();
  for (const [id, meta] of Object.entries(idx.videos)) {
    if (ID_RE.test(id) && meta && typeof meta === "object") out.videos[id] = { ...meta, id };
  }
  for (const pl of idx.playlists) {
    if (!pl || typeof pl !== "object" || typeof pl.id !== "string" || !ID_RE.test(pl.id)) continue;
    const name = cleanText(pl.name, MAX_NAME_LENGTH);
    if (!name) continue;
    const seen = new Set();
    const itemIds = (Array.isArray(pl.itemIds) ? pl.itemIds : []).filter((x) => {
      if (typeof x !== "string" || !ID_RE.test(x) || seen.has(x)) return false;
      seen.add(x);
      return true;
    });
    out.playlists.push({
      id: pl.id,
      name,
      createdAt: typeof pl.createdAt === "string" ? pl.createdAt : nowIso(),
      updatedAt: typeof pl.updatedAt === "string" ? pl.updatedAt : nowIso(),
      itemIds,
    });
  }
  if (idx.prefs && typeof idx.prefs === "object" && !Array.isArray(idx.prefs)) {
    if (SUPPORTED_LANGUAGES.includes(idx.prefs.language)) out.prefs.language = idx.prefs.language;
  }
  return out;
}

export class DrawcastLibrary {
  constructor(dir) {
    if (typeof dir !== "string" || !dir.trim()) throw new LibraryError("invalid", "library directory is required.");
    this.dir = resolve(dir);
    this.videosDir = join(this.dir, "videos");
    this.packsDir = join(this.dir, "packs");
    this.indexPath = join(this.dir, "index.json");
  }

  // ---------- storage ----------

  _ensureDirs() {
    mkdirSync(this.videosDir, { recursive: true });
  }

  _videoPath(id) {
    assertId(id, "video id");
    return join(this.videosDir, `${id}.json`);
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

  _writeRecord(rec) {
    this._ensureDirs();
    atomicWriteFileSync(this._videoPath(rec.id), JSON.stringify(rec));
  }

  _listVideoFiles() {
    if (!existsSync(this.videosDir)) return [];
    return readdirSync(this.videosDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -5))
      .filter((id) => ID_RE.test(id));
  }

  _rebuildIndex(base = emptyIndex()) {
    const idx = { ...base, videos: {} };
    for (const id of this._listVideoFiles()) {
      const rec = this._readRecord(id);
      if (rec) idx.videos[id] = metaFromRecord(rec);
    }
    return idx;
  }

  /** Reads the index, rebuilding it from `videos/` when it is missing or unreadable. */
  _loadIndex() {
    this._ensureDirs();
    if (!existsSync(this.indexPath)) {
      const rebuilt = this._rebuildIndex();
      this._saveIndex(rebuilt);
      return rebuilt;
    }
    let parsed = null;
    try {
      parsed = JSON.parse(readFileSync(this.indexPath, "utf8"));
    } catch {
      parsed = null;
    }
    if (!isValidIndex(parsed)) {
      const aside = join(this.dir, `index.corrupt-${Date.now()}.json`);
      try {
        renameSync(this.indexPath, aside);
        process.stderr.write(`[drawcast] Library index was unreadable; moved it to ${aside} and rebuilt it from videos/.\n`);
      } catch {
        // ignore: the rebuilt index overwrites it below
      }
      const rebuilt = this._rebuildIndex();
      this._saveIndex(rebuilt);
      return rebuilt;
    }
    return sanitizeIndex(parsed);
  }

  _saveIndex(idx) {
    this._ensureDirs();
    atomicWriteFileSync(this.indexPath, JSON.stringify(idx, null, 1));
  }

  /** Brings the index in line with `videos/` (another plugin process may have written a video). */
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
        const rec = this._readRecord(id);
        if (rec) {
          idx.videos[id] = metaFromRecord(rec);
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
    const added = [];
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
    added.push(...fresh);
    if (fresh.length) pl.updatedAt = nowIso();
    return { added, skipped };
  }

  _playlistSummary(pl) {
    return { id: pl.id, name: pl.name, createdAt: pl.createdAt, updatedAt: pl.updatedAt, count: pl.itemIds.length };
  }

  _allIdsNewestFirst(idx) {
    return Object.values(idx.videos)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || a.id.localeCompare(b.id))
      .map((m) => m.id);
  }

  // ---------- videos ----------

  /**
   * Saves (or refreshes) a validated video. Re-saving the same script keeps its id, creation time and
   * custom title and only moves `updatedAt`. `playlist` files the video into a playlist by name,
   * creating the playlist when needed.
   */
  saveVideo({ script, payload = null, speed = 1, narration = null, playlist = null } = {}) {
    validateScriptShape(script);
    const playlistName = playlist !== null && playlist !== undefined && playlist !== "" ? cleanName(playlist) : null;
    const id = videoIdForScript(script);
    const idx = this._loadIndex();
    const existing = this._readRecord(id);
    const at = nowIso();
    const scriptTitle = cleanText(script.title, MAX_TITLE_LENGTH);

    let storedPayload = null;
    if (payload && typeof payload === "object") {
      const payloadBytes = Buffer.byteLength(JSON.stringify(payload), "utf8");
      if (payloadBytes <= MAX_STORED_PAYLOAD_BYTES) storedPayload = payload;
    }

    const rec = {
      id,
      title: existing?.customTitle ? existing.title : scriptTitle,
      customTitle: Boolean(existing?.customTitle),
      createdAt: existing?.createdAt ?? at,
      updatedAt: at,
      stepCount: script.steps.length,
      approxDurationSec: estimateDurationSec(script),
      speed: Number.isFinite(speed) ? speed : 1,
      narration: Array.isArray(narration) && narration.length ? narration : null,
      script,
      payload: storedPayload ?? existing?.payload ?? null,
    };
    this._writeRecord(rec);
    idx.videos[id] = metaFromRecord(rec);

    let playlistInfo = null;
    if (playlistName) {
      const pl = this._findPlaylistByName(idx, playlistName) ?? this._createPlaylistIn(idx, playlistName);
      this._addItems(pl, [id]);
      playlistInfo = { id: pl.id, name: pl.name };
    }
    this._saveIndex(idx);
    return { video: idx.videos[id], created: !existing, playlist: playlistInfo };
  }

  listVideos({ playlistId = null, offset = 0, limit = DEFAULT_LIST_LIMIT } = {}) {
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
  }

  getVideo(id) {
    assertId(id, "video id");
    const rec = this._readRecord(id);
    if (!rec) throw new LibraryError("not_found", `No video with id ${id}.`);
    return { video: metaFromRecord(rec), script: rec.script, payload: rec.payload ?? null, narration: rec.narration ?? null };
  }

  renameVideo(id, title) {
    assertId(id, "video id");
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
    this._writeRecord(rec);
    idx.videos[id] = metaFromRecord(rec);
    this._saveIndex(idx);
    return idx.videos[id];
  }

  deleteVideo(id) {
    assertId(id, "video id");
    const idx = this._loadIndex();
    const file = this._videoPath(id);
    if (!existsSync(file) && !idx.videos[id]) throw new LibraryError("not_found", `No video with id ${id}.`);
    rmSync(file, { force: true });
    delete idx.videos[id];
    for (const pl of idx.playlists) {
      const before = pl.itemIds.length;
      pl.itemIds = pl.itemIds.filter((x) => x !== id);
      if (pl.itemIds.length !== before) pl.updatedAt = nowIso();
    }
    this._saveIndex(idx);
    return { deleted: id };
  }

  // ---------- playlists ----------

  createPlaylist(name, videoIds = []) {
    const idx = this._loadIndex();
    const ids = this._checkVideoIds(idx, videoIds);
    const pl = this._createPlaylistIn(idx, name);
    this._addItems(pl, ids);
    this._saveIndex(idx);
    return this._playlistSummary(pl);
  }

  renamePlaylist(playlistId, name) {
    const idx = this._loadIndex();
    const pl = this._findPlaylist(idx, playlistId);
    const clean = cleanName(name);
    const clash = this._findPlaylistByName(idx, clean);
    if (clash && clash.id !== pl.id) throw new LibraryError("name_taken", `A playlist named "${clean}" already exists.`);
    pl.name = clean;
    pl.updatedAt = nowIso();
    this._saveIndex(idx);
    return this._playlistSummary(pl);
  }

  deletePlaylist(playlistId) {
    const idx = this._loadIndex();
    const pl = this._findPlaylist(idx, playlistId);
    idx.playlists = idx.playlists.filter((p) => p.id !== pl.id);
    this._saveIndex(idx);
    return { deleted: pl.id };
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
    const idx = this._loadIndex();
    const pl = this._findPlaylist(idx, playlistId);
    const ids = this._checkVideoIds(idx, videoIds);
    const res = this._addItems(pl, ids, position);
    this._saveIndex(idx);
    return { playlist: this._playlistSummary(pl), itemIds: pl.itemIds.slice(), ...res };
  }

  removeFromPlaylist(playlistId, videoIds) {
    const idx = this._loadIndex();
    const pl = this._findPlaylist(idx, playlistId);
    if (!Array.isArray(videoIds)) throw new LibraryError("invalid", "videoIds must be an array.");
    for (const id of videoIds) assertId(id, "video id");
    const drop = new Set(videoIds);
    const before = pl.itemIds.length;
    pl.itemIds = pl.itemIds.filter((x) => !drop.has(x));
    if (pl.itemIds.length !== before) pl.updatedAt = nowIso();
    this._saveIndex(idx);
    return { playlist: this._playlistSummary(pl), itemIds: pl.itemIds.slice(), removed: before - pl.itemIds.length };
  }

  /** Sets the full order of a playlist; `itemIds` must be a permutation of the current items. */
  reorderPlaylist(playlistId, itemIds) {
    const idx = this._loadIndex();
    const pl = this._findPlaylist(idx, playlistId);
    if (!Array.isArray(itemIds)) throw new LibraryError("invalid", "itemIds must be an array.");
    for (const id of itemIds) assertId(id, "video id");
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
  }

  // ---------- packs ----------

  /**
   * Builds a pack from a playlist, a selection of videos, or (with neither) the whole library, newest first.
   * The pack is also written under `packs/` so it can be found even when the app cannot download files.
   */
  exportPack({ playlistId = null, videoIds = null, name = null } = {}) {
    const idx = this._reconcile(this._loadIndex());
    let ids;
    let packName;
    if (playlistId) {
      const pl = this._findPlaylist(idx, playlistId);
      ids = pl.itemIds.slice();
      packName = pl.name;
    } else if (Array.isArray(videoIds)) {
      ids = this._checkVideoIds(idx, videoIds);
      packName = "Drawcast videos";
    } else {
      ids = this._allIdsNewestFirst(idx);
      packName = "Drawcast library";
    }
    if (name !== null && name !== undefined && name !== "") packName = cleanName(name);
    const videos = [];
    for (const id of ids) {
      const rec = this._readRecord(id);
      if (!rec) continue;
      const entry = { title: rec.title, script: rec.script, createdAt: rec.createdAt, speed: rec.speed };
      if (rec.narration) entry.narration = rec.narration;
      videos.push(entry);
    }
    const pack = { drawcastPack: PACK_FORMAT, name: packName, exportedAt: nowIso(), videos };
    const text = JSON.stringify(pack, null, 2);
    mkdirSync(this.packsDir, { recursive: true });
    const slug = packName
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "pack";
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
    const fileName = `${slug}-${stamp}-${randomBytes(2).toString("hex")}.drawcast-pack.json`;
    const path = join(this.packsDir, fileName);
    atomicWriteFileSync(path, text);
    return { pack, path, fileName, count: videos.length, bytes: Buffer.byteLength(text, "utf8") };
  }

  /**
   * Imports a pack (object or JSON text). Videos already in the library (same script id) are skipped.
   * With `intoPlaylist` (default), every video in the pack is also filed into a playlist named after the pack.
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

    const ids = [];
    let added = 0;
    let skipped = 0;
    for (const v of entries) {
      const id = videoIdForScript(v.script);
      if (ids.includes(id)) {
        skipped++;
        continue;
      }
      ids.push(id);
      if (this._readRecord(id)) {
        skipped++;
        continue;
      }
      const speed = typeof v.speed === "number" && Number.isFinite(v.speed) && v.speed >= 0.25 && v.speed <= 4 ? v.speed : 1;
      const narration = Array.isArray(v.narration) ? v.narration.filter((n) => n && typeof n === "object").slice(0, 500) : null;
      this.saveVideo({ script: v.script, speed, narration });
      const title = cleanText(v.title, MAX_TITLE_LENGTH);
      if (title && title !== cleanText(v.script.title, MAX_TITLE_LENGTH)) this.renameVideo(id, title);
      added++;
    }

    let playlist = null;
    if (intoPlaylist) {
      const idx = this._loadIndex();
      const name = cleanText(pack.name, MAX_NAME_LENGTH) || "Imported pack";
      const pl = this._findPlaylistByName(idx, name) ?? this._createPlaylistIn(idx, name);
      this._addItems(pl, ids.filter((id) => idx.videos[id]));
      this._saveIndex(idx);
      playlist = this._playlistSummary(pl);
    }
    return { added, skipped, invalid, ids, playlist };
  }

  // ---------- preferences ----------

  getPrefs() {
    return { ...this._loadIndex().prefs };
  }

  setPrefs(patch = {}) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new LibraryError("invalid", "prefs must be an object.");
    const idx = this._loadIndex();
    if ("language" in patch) {
      if (patch.language === null) delete idx.prefs.language;
      else if (SUPPORTED_LANGUAGES.includes(patch.language)) idx.prefs.language = patch.language;
      else throw new LibraryError("invalid", `language must be one of ${SUPPORTED_LANGUAGES.join(", ")} or null.`);
    }
    this._saveIndex(idx);
    return { ...idx.prefs };
  }
}

const libraries = new Map();

/** Returns the library for `dir` (default: `DRAWCAST_LIBRARY_DIR` or `~/.drawcast/antigravity/`). */
export function getLibrary(dir = resolveLibraryDir()) {
  const key = resolve(dir);
  let lib = libraries.get(key);
  if (!lib) {
    lib = new DrawcastLibrary(key);
    libraries.set(key, lib);
  }
  return lib;
}

