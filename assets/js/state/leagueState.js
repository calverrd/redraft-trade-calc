// LeagueState: the one league object every view reads (CLAUDE.md section 2).
// - validate(state, schema): checks a state against schema.json with a small built-in validator (the subset of JSON
//   Schema draft-07 that schema.json uses). tests/state/check_phase1.mjs runs Ajv on the same states and fails if the
//   two ever disagree.
// - unresolvedIds(state): every player id used in rosters, IR, keepers, matchups and draft picks that has no entry in
//   state.players (the Phase 1 gate wants this empty).
// - save / load: localStorage persistence. save() refuses any state that carries a credential-looking key, so ESPN
//   cookies can't be written by mistake (CLAUDE.md section 0).

export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'rtc_league_state';
// A stored state older than this is re-synced on load. Hand-set (CLAUDE.md section 0): 6 hours keeps in-season
// rosters current on a phone without re-syncing on every visit; it's a convenience setting, not a model number.
export const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

const CREDENTIAL_KEY = /espn_s2|swid|cookie|password|token/i;

function typeOk(v, t) {
  switch (t) {
    case 'object': return v !== null && typeof v === 'object' && !Array.isArray(v);
    case 'array': return Array.isArray(v);
    case 'string': return typeof v === 'string';
    case 'integer': return Number.isInteger(v);
    case 'number': return typeof v === 'number' && Number.isFinite(v);
    case 'boolean': return typeof v === 'boolean';
    case 'null': return v === null;
    default: return false;
  }
}

function deref(node, root) {
  if (node && node.$ref) {
    const path = node.$ref.replace(/^#\//, '').split('/');
    let n = root; for (const p of path) n = n[p];
    return deref(n, root);
  }
  return node;
}

function walk(v, node, root, path, errs) {
  node = deref(node, root);
  if (!node || errs.length > 200) return;
  if (node.type) {
    const types = Array.isArray(node.type) ? node.type : [node.type];
    if (!types.some(t => typeOk(v, t))) { errs.push(`${path || '(root)'}: expected ${types.join('|')}, got ${v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v}`); return; }
  }
  if (node.enum && !node.enum.some(e => e === v)) errs.push(`${path}: ${JSON.stringify(v)} not one of ${node.enum.join(', ')}`);
  if (typeof v === 'string' && node.minLength != null && v.length < node.minLength) errs.push(`${path}: shorter than ${node.minLength}`);
  if (typeof v === 'number') {
    if (node.minimum != null && v < node.minimum) errs.push(`${path}: ${v} below ${node.minimum}`);
    if (node.maximum != null && v > node.maximum) errs.push(`${path}: ${v} above ${node.maximum}`);
  }
  if (Array.isArray(v)) {
    if (node.minItems != null && v.length < node.minItems) errs.push(`${path}: fewer than ${node.minItems} items`);
    if (node.items) v.forEach((x, i) => walk(x, node.items, root, `${path}[${i}]`, errs));
  } else if (v !== null && typeof v === 'object') {
    for (const k of node.required || []) if (!(k in v)) errs.push(`${path}.${k}: missing`);
    const props = node.properties || {};
    for (const [k, x] of Object.entries(v)) {
      if (k in props) walk(x, props[k], root, `${path}.${k}`, errs);
      else if (node.additionalProperties === false) errs.push(`${path}.${k}: not allowed`);
      else if (node.additionalProperties && typeof node.additionalProperties === 'object') walk(x, node.additionalProperties, root, `${path}.${k}`, errs);
    }
  }
}

/** Returns a list of error strings; empty means the state matches the schema. */
export function validate(state, schema) {
  const errs = [];
  walk(state, schema, schema, '', errs);
  return errs;
}

/** Every player id the state uses, with where it was used. */
export function usedPlayerIds(state) {
  const out = [];
  for (const t of state.teams || []) {
    (t.roster || []).forEach(id => out.push([id, `team ${t.teamId} roster`]));
    (t.ir || []).forEach(id => out.push([id, `team ${t.teamId} IR`]));
    (t.keepers || []).forEach(k => out.push([k.playerId, `team ${t.teamId} keepers`]));
  }
  for (const m of state.matchups || []) (m.starters || []).forEach(id => out.push([id, `week ${m.week} team ${m.teamId} starters`]));
  for (const [t, line] of Object.entries(state.lineups?.teams || {})) for (const x of line) if (x.playerId) out.push([x.playerId, `team ${t} lineup`]);
  for (const p of state.draft?.picks || []) out.push([p.playerId, `draft pick ${p.pickNo}`]);
  return out;
}

/** Player ids that have no entry in state.players, each with the first place it was used. */
export function unresolvedIds(state) {
  const seen = new Map();
  for (const [id, where] of usedPlayerIds(state)) if (!(state.players && state.players[id]) && !seen.has(id)) seen.set(id, where);
  return [...seen].map(([id, where]) => ({ id, where }));
}

/** Throws if any key anywhere in the object looks like a credential. */
export function assertNoCredentials(obj, path = '') {
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (CREDENTIAL_KEY.test(k)) throw new Error(`refusing to store a credential-looking field: ${path}${k}`);
      assertNoCredentials(v, `${path}${k}.`);
    }
  }
}

// What the Stats and Weekly tabs keep of the league for their full pages (views/stats.js keepForFullPage). It goes with the league, and when another one is
// synced in its place (Dec 23, Gemini: "Forget this league" left it, and a bookmarked page went on showing it).
const dropPageCopies = storage => { for (const k of ['rtc_stats_page', 'rtc_report_page']) storage.removeItem(k); };

export function save(state, storage = globalThis.localStorage) {
  assertNoCredentials(state);
  if (load(storage)?.state.leagueId !== state.leagueId) dropPageCopies(storage);
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

/** The stored state, or null if there is none, it is from another schema version, or it doesn't parse.
 *  stale is true when it's older than STALE_AFTER_MS (the caller re-syncs). */
export function load(storage = globalThis.localStorage, now = Date.now()) {
  let s;
  try { s = JSON.parse(storage.getItem(STORAGE_KEY) || 'null'); } catch { s = null; }
  if (!s || s.schemaVersion !== SCHEMA_VERSION) return null;
  const age = now - Date.parse(s.syncedAt);
  return { state: s, stale: !(age >= 0 && age < STALE_AFTER_MS) };
}

// Forgetting a league also drops the picks marked by hand on its Draft tab (views/draft.js HAND_KEY). Syncing another league keeps them: they carry their draft's id, and two drafts can run at once.
export function clear(storage = globalThis.localStorage) { storage.removeItem(STORAGE_KEY); storage.removeItem('rtc_draft_hand_v1'); dropPageCopies(storage); }
