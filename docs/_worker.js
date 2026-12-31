// Flowway Pages Worker: Support API proxy + Aurora Billing + H1Cloud VPN + Admin Panel
const PRICES = new Map([[1, '149.00'], [6, '749.00'], [12, '1299.00']]);
const ADMIN_HTML = `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Flowway · Управление</title><link rel="stylesheet" href="/desk.css"><script src="/desk.js" defer></script>
<body><main class="wide">
<header><a class="brand" aria-label="На главную Flowway" href="/"><svg viewBox="0 0 48 30" width="42" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M31 12C29 1 14 1 12 11C-1 12 3 33 17 24Q25 16 32 16H44M37 9L44 16L37 23"/></svg> flowway</a><span id="mode">Панель автора</span></header>
<form novalidate id="login" class="small glass"><h1>Управление</h1><label>Код администратора<input id="password" type="password" required autocomplete="off"></label><button>Войти</button></form>
<section id="board" hidden>
<div class="line"><h1>Подписки</h1><button class="ghost" id="reload">Обновить</button><button class="ghost" id="logout">Выйти</button></div>
<div id="stats" class="line"></div>
<form novalidate class="glass" id="issue"><h2>Выдать или продлить</h2>
<label>Код установки<input required id="device" placeholder="32 символа" pattern="[a-fA-F0-9]{32}"></label>
<div class="line"><input type="number" inputmode="numeric" id="qty" min="1" max="9999" required value="1" aria-label="Срок"><div class="units" role="group" aria-label="Единицы срока"><label><input type="radio" name="unit" value="m" checked>Месяцы</label><label><input type="radio" name="unit" value="d">Дни</label><label><input type="radio" name="unit" value="h">Часы</label><label><input type="radio" name="unit" value="min">Минуты</label></div><button>Выдать ключ</button></div></form>
<section class="glass" id="promoBox"><h2>Промокоды</h2>
<form novalidate id="promoForm">
<div class="line"><input required id="pCode" placeholder="Код, напр. OPEN3" pattern="[A-Za-z0-9_-]{3,24}" style="text-transform:uppercase"><select id="pKind" aria-label="Тип"><option value="gift">Подписка (подарок)</option><option value="discount">Скидка (%)</option></select></div>
<div class="line"><input required id="pVal" placeholder="Срок (напр. 3d, 1m) или %" value="3d"><input type="number" inputmode="numeric" id="pMax" min="0" max="100000" value="100" placeholder="Лимит (0 = ∞)" aria-label="Лимит активаций"><button>Создать</button></div>
</form><div id="promoRows"></div></section>
<section class="glass"><div class="line" style="margin-bottom:10px;flex-wrap:wrap"><input id="search" placeholder="Найти по коду установки или связке" aria-label="Поиск" style="flex:1;min-width:200px"><div id="filters" class="line" style="gap:6px;flex-wrap:wrap"><button type="button" class="ghost" data-flt="all" aria-pressed="true">Все</button><button type="button" class="ghost" data-flt="active" aria-pressed="false">Активные</button><button type="button" class="ghost" data-flt="paused" aria-pressed="false">На паузе</button><button type="button" class="ghost" data-flt="dirty" aria-pressed="false">Ошибки VPN</button><button type="button" class="ghost" data-flt="paired" aria-pressed="false">Парные</button></div></div><div id="bulkBar" hidden style="margin-bottom:10px"></div><div id="rows"></div></section>
<details class="glass"><summary>Последние действия</summary><div id="journal"></div></details></section>
<dialog class="glass"><div id="content"></div><form method="dialog"><button class="ghost">Закрыть</button></form></dialog><div id="notice" role="status" hidden></div></main></body></html>`;

const te = new TextEncoder(), td = new TextDecoder();
const validDevice = (s) => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
const validRestoreSecret = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const validIpLit = (s) => typeof s === 'string' && /^[0-9a-fA-F:.]{3,45}$/.test(s);
const clientIp = (request, test = false) => {
  const cf = (request.headers.get('cf-connecting-ip') || '').split(',')[0].trim();
  if (cf) return cf;
  return test ? ((request.headers.get('x-forwarded-for') || 'local').split(',')[0].trim() || 'local') : 'local';
};
async function resolveClientIp(request, env, test = false) {
  const secret = String(env?.MIRROR_SECRET || '').trim();
  if (secret.length >= 16) {
    const key = request.headers.get('x-mirror-key') || '';
    const realIp = (request.headers.get('x-real-client-ip') || '').split(',')[0].trim();
    if (key && validIpLit(realIp) && (await safeEqual(key, secret))) {
      return realIp;
    }
  }
  return clientIp(request, test);
}

// Sliding-window KV rate limiter (uses X-Real-Client-IP ONLY when authenticated by MIRROR_SECRET)
async function rateLimit(kv, request, bucket, limit, windowSec, test = false, env = null) {
  try {
    const ip = env ? await resolveClientIp(request, env, test) : clientIp(request, test);
    const slot = Math.floor(Date.now() / (windowSec * 1000));
    const key = `rl:${bucket}:${ip}:${slot}`;
    const cur = Number(await kv.get(key) || 0);
    if (cur >= limit) return false;
    await kv.put(key, String(cur + 1), { expirationTtl: Math.max(60, windowSec * 2) });
    return true;
  } catch {
    return true;
  }
}

function b64uEnc(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function b64uDec(str) {
  let s = str.replaceAll('-', '+').replaceAll('_', '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function toHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}
function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
async function sha256Hex(input) {
  const bytes = typeof input === 'string' ? te.encode(input) : input;
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}
async function safeEqual(a, b) {
  const ha = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(String(a))));
  const hb = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(String(b))));
  let d = 0;
  for (let i = 0; i < ha.length; i++) d |= ha[i] ^ hb[i];
  return d === 0;
}

function expiration(term, start = Date.now()) {
  const m = /^([1-9][0-9]{0,5})(m|d|h|min)$/.exec(term);
  if (!m) throw Error('Invalid term');
  const n = Number(m[1]), unit = m[2], date = new Date(start);
  if (unit === 'm') {
    const day = date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth() + n, 1);
    date.setUTCDate(Math.min(day, new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()));
    return date.getTime();
  }
  return start + n * { min: 60000, h: 3600000, d: 86400000 }[unit];
}

let cachedKeySrc = null, cachedKeys = null;
async function loadKeys(env) {
  const raw = (env.FW_KEY || '').trim();
  if (!raw) return null;
  if (cachedKeySrc === raw && cachedKeys) return cachedKeys;
  let priv;
  if (raw.startsWith('{')) {
    priv = await crypto.subtle.importKey('jwk', JSON.parse(raw), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  } else {
    const b64 = raw.replace(/-----BEGIN [^-]+-----/g, '').replace(/-----END [^-]+-----/g, '').replace(/\s+/g, '');
    const bin = atob(b64);
    const der = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
    priv = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  }
  const jwk = await crypto.subtle.exportKey('jwk', priv);
  const pub = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
  cachedKeySrc = raw;
  cachedKeys = { priv, pub };
  return cachedKeys;
}

async function issueToken(keys, device, exp) {
  if (!validDevice(device) || !Number.isSafeInteger(exp) || exp <= Date.now()) throw Error('Invalid device or exp');
  const payload = new Uint8Array(32);
  payload.set(fromHex(device), 0);
  new DataView(payload.buffer).setBigUint64(16, BigInt(exp), false);
  crypto.getRandomValues(payload.subarray(24, 32));
  const signed = new Uint8Array(35);
  signed.set([102, 119, 45], 0); // "fw-"
  signed.set(payload, 3);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.priv, signed));
  const full = new Uint8Array(96);
  full.set(payload, 0);
  full.set(sig, 32);
  return 'fw-' + b64uEnc(full);
}

async function verifyToken(keys, token) {
  if (typeof token !== 'string' || !/^fw-[A-Za-z0-9_-]{128}$/.test(token)) return null;
  const raw = b64uDec(token.slice(3));
  if (raw.length !== 96) return null;
  const signed = new Uint8Array(35);
  signed.set([102, 119, 45], 0);
  signed.set(raw.subarray(0, 32), 3);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.pub, raw.subarray(32), signed);
  if (!ok) return null;
  const device = toHex(raw.subarray(0, 16));
  const exp = Number(new DataView(raw.buffer, raw.byteOffset, 32).getBigUint64(16, false));
  const serial = toHex(raw.subarray(24, 32));
  return { device, exp, serial };
}

function tokenSerial(token) {
  if (typeof token !== 'string' || !/^fw-[A-Za-z0-9_-]{128}$/.test(token)) return null;
  const raw = b64uDec(token.slice(3));
  return raw.length === 96 ? toHex(raw.subarray(24, 32)) : null;
}

// ---- KV store helpers ----
async function kvGet(kv, key, fallback = null) {
  const v = await kv.get(key, 'json');
  return v ?? fallback;
}
async function kvPut(kv, key, val) {
  await kv.put(key, JSON.stringify(val));
}
async function getDevice(kv, device) {
  return (await kvGet(kv, 'dev:' + device)) || {
    device, exp: 0, token: null, paused: false,
    manual_exp: 0, h1_uuid: null, h1_exp: 0, h1_dirty: false, h1_attempts: 0,
    tokens: [], seen_manual: []
  };
}
async function saveDevice(kv, rec) {
  await kvPut(kv, 'dev:' + rec.device, rec);
  const idx = await kvGet(kv, 'meta:devices', []);
  if (!idx.includes(rec.device)) {
    idx.unshift(rec.device);
    await kvPut(kv, 'meta:devices', idx.slice(0, 5000));
  }
}
async function logAction(kv, kind, device) {
  const list = await kvGet(kv, 'meta:actions', []);
  list.unshift({ at: Date.now(), kind, device });
  await kvPut(kv, 'meta:actions', list.slice(0, 30));
}
async function bumpStats(kv, months, amount) {
  if (!(months > 0)) return;
  const st = await kvGet(kv, 'meta:stats', { sales: 0, total: 0 });
  st.sales += 1;
  st.total = Math.round((st.total + Number(amount || 0)) * 100) / 100;
  await kvPut(kv, 'meta:stats', st);
}

// ---- H1Cloud H1/VLESS API ----
function secureUrl(s) {
  const u = new URL(String(s || '').trim());
  if (u.protocol !== 'https:' || u.username || u.password || u.hash) throw Error('Expected HTTPS');
  return u;
}
function parseH1ExpSec(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'string' && /T/.test(v)) {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? Math.round(ms / 1000) : 0;
  }
  const n = Number(v);
  return Number.isFinite(n) ? (n > 1e12 ? Math.round(n / 1000) : n) : 0;
}
function parseVlessProfiles(text) {
  let content = text.trim();
  if (!content.includes('://') && /^[a-z0-9+/_=\s-]+$/i.test(content)) {
    content = td.decode(b64uDec(content.replace(/\s+/g, '')));
  }
  const rawLinks = [];
  for (const line of content.split(/[\r\n]+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    for (const part of trimmed.split(/(?=\bvless:\/\/)/i)) {
      const link = part.trim();
      if (link.startsWith('vless://')) rawLinks.push(link);
    }
  }
  const servers = [];
  for (const link of new Set(rawLinks)) {
    if (!link.startsWith('vless://') || link.length > 4096) continue;
    try {
      const u = new URL(link), q = u.searchParams;
      const type = q.get('type') || 'tcp';
      if (['xhttp', 'splithttp'].includes(type) && (q.get('extra') || q.get('flow') || !['', 'auto', 'packet-up', 'stream-up', 'stream-one'].includes(q.get('mode') || ''))) continue;
      if (!['tcp', 'ws', 'grpc', 'xhttp', 'splithttp'].includes(type) || !u.username || !u.hostname || u.password ||
        !['tls', 'reality'].includes(q.get('security')) ||
        (q.get('security') === 'reality' && !q.get('pbk')) ||
        !['', 'none'].includes(q.get('encryption') || '') ||
        !['', 'xtls-rprx-vision'].includes(q.get('flow') || '') ||
        !['', '0', 'false'].includes(q.get('allowInsecure') || '')) continue;
      let rawName = u.hash.slice(1);
      try { rawName = decodeURIComponent(rawName); } catch {}
      const name = rawName.trim() || u.hostname;
      servers.push({ name: name.slice(0, 60), link: u.href });
      if (servers.length === 30) break;
    } catch { continue; }
  }
  return { servers, reason: servers.length ? '' : 'unsupported' };
}

function h1Enabled(env, test) {
  return !test && env.FW_H1 === '1' && !!String(env.H1_PANEL_URL || '').trim() && !!String(env.H1_PANEL_TOKEN || '').trim();
}
async function h1Api(env, path, method = 'GET', body, fetcher = fetch) {
  const base = secureUrl(env.H1_PANEL_URL);
  const root = base.href.replace(/\/+$/, '').replace(/\/api(?:\/(?:create|clients|inbounds))?$/i, '') + '/api';
  const tok = String(env.H1_PANEL_TOKEN || '').trim().replace(/^["']|["']$/g, '').replace(/^(?:Bearer|X-API-Key:?)\s+/i, '').trim();
  const res = await fetcher(root + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(9000),
    headers: {
      Authorization: 'Bearer ' + tok,
      'X-API-Key': tok,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 404 && ['GET','DELETE'].includes(method)) return null;
  if (method === 'DELETE' && res.status === 204) return null;
  if (res.status >= 300 && res.status < 400) {
    throw Error('H1 redirect ' + res.status + ' -> ' + (res.headers.get('location') || '').slice(0, 100));
  }
  if (!res.ok) {
    const txt = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120);
    throw Error('H1 HTTP ' + res.status + (txt ? ': ' + txt : ''));
  }
  const data = await res.json();
  if (data.ok !== true) {
    const msg = data.error || data.message || '';
    throw Error('H1 rejected' + (msg ? ': ' + String(msg).slice(0, 120) : ''));
  }
  return data.client ?? (data.uuid ? data : null);
}
async function h1ClientName(uuid) {
  return 'fw' + (await sha256Hex(uuid)).slice(0, 20);
}
async function h1Sync(env, kv, rec, fetcher = fetch) {
  if (!h1Enabled(env, env.FW_MODE !== 'live')) return rec;
  const originalUuid = rec.h1_uuid;
  if (!rec.h1_uuid) rec.h1_uuid = crypto.randomUUID();
  const targetExp = rec.paused ? 0 : Math.max(rec.exp || 0, env.H1_MANUAL_KEYS === '1' ? (rec.manual_exp || 0) : 0);
  rec.h1_exp = targetExp;
  const device_limit = Math.max(Number(env.H1_DEVICE_LIMIT || 1), 1 + (Array.isArray(rec.linked) ? rec.linked.length : 0));
  const ids = (env.H1_INBOUND_IDS || '').split(',').map((i) => i.trim()).filter(Boolean);
  const name = await h1ClientName(rec.h1_uuid);
  const path = '/clients/' + name;
  try {
    let client = await h1Api(env, path, 'GET', undefined, fetcher);
    if (client && client.uuid !== rec.h1_uuid) throw Error('H1 ownership mismatch');
    const expires_at = Math.ceil(targetExp / 1000);
    if (targetExp <= Date.now()) {
      if (client) {
        await h1Api(env, path, 'DELETE', undefined, fetcher);
        if (await h1Api(env, path, 'GET', undefined, fetcher)) throw Error('H1 deletion not confirmed');
      }
    } else {
      const settings = { expires_at, device_limit, ...(ids.length ? { manual: true, inbound_ids: ids } : {}) };
      if (!client) await h1Api(env, '/create', 'POST', { name, uuid: rec.h1_uuid, ...settings }, fetcher);
      else await h1Api(env, path, 'PATCH', settings, fetcher);
      client = await h1Api(env, path, 'GET', undefined, fetcher);
      const cExp = parseH1ExpSec(client?.expires_at);
      const expOk = Number.isFinite(cExp) && Math.abs(cExp - expires_at) <= 60;
      const limOk = client?.device_limit === undefined || Number(client.device_limit) === device_limit;
      if (client?.uuid !== rec.h1_uuid || !expOk || !limOk) {
        throw Error('H1 settings mismatch');
      }
    }
    rec.h1_dirty = false;
    rec.h1_attempts = 0;
    rec.h1_err = '';
  } catch (e) {
    rec.h1_dirty = true;
    rec.h1_attempts = (rec.h1_attempts || 0) + 1;
    rec.h1_err = String(e?.message || e).replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 180);
    console.error('H1 sync error:', rec.h1_err);
  }
  const latest = await getDevice(kv, rec.device);
  if (latest.h1_uuid !== originalUuid || latest.token !== rec.token || latest.exp !== rec.exp ||
      latest.paused !== rec.paused || latest.manual_exp !== rec.manual_exp ||
      JSON.stringify(latest.linked) !== JSON.stringify(rec.linked)) {
    return {...latest, h1_dirty:true, h1_err:'Статус подписки изменился. Повторите синхронизацию.'};
  }
  for (const key of ['h1_uuid','h1_exp','h1_dirty','h1_attempts','h1_err']) latest[key]=rec[key];
  await saveDevice(kv, latest);
  return latest;
}
async function saveListStatus(kv,rec){
  const latest=await getDevice(kv,rec.device);
  if(latest.h1_uuid===rec.h1_uuid && latest.token===rec.token && latest.h1_list_err!==rec.h1_list_err){
    latest.h1_list_err=rec.h1_list_err;
    await saveDevice(kv,latest);
  }
}
function parseTraffic(header, client) {
  let used = null, upload = 0, download = 0, total = 0;
  if (typeof header === 'string' && header.trim()) {
    const num = (k) => {
      const m = new RegExp('(?:^|[;\\s])' + k + '=(\\d+)', 'i').exec(header);
      return m ? Number(m[1]) : null;
    };
    const u = num('upload'), d = num('download'), t = num('total');
    if (u !== null || d !== null || t !== null) {
      upload = u || 0; download = d || 0; total = t || 0;
      used = upload + download;
    }
  }
  if (used === null && client && typeof client === 'object') {
    const direct = client.used_bytes ?? client.traffic_used ?? client.used_traffic;
    if (Number.isFinite(Number(direct))) {
      used = Number(direct);
    } else if (Number.isFinite(Number(client.up ?? client.upload)) || Number.isFinite(Number(client.down ?? client.download))) {
      upload = Number(client.up ?? client.upload ?? 0) || 0;
      download = Number(client.down ?? client.download ?? 0) || 0;
      used = upload + download;
    }
    const lim = client.traffic_limit ?? client.total_bytes ?? client.total;
    if (Number.isFinite(Number(lim))) total = Number(lim);
  }
  return used !== null ? { used, upload, download, total } : null;
}

function isSafeSubUrl(raw, baseUrl, env) {
  const u = new URL(String(raw || '').trim(), baseUrl.origin);
  if (u.protocol !== 'https:' || u.username || u.password || u.hash) throw Error('Expected HTTPS subscription');
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
    throw Error('Blocked subscription host');
  }
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|198\.1[89]\.|2[2-5]\d\.)/.test(h) ||
      /^(::1|::|::ffff:|fc|fd|fe80:|ff)/i.test(h)) {
    throw Error('Blocked private subscription IP');
  }
  const extra = (env.H1_SUB_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (extra.length) {
    const allowedHosts = new Set([baseUrl.hostname.toLowerCase(), ...extra.map((x) => secureUrl(x).hostname.toLowerCase())]);
    if (!allowedHosts.has(h)) throw Error('Unexpected subscription host');
  }
  return u;
}
async function fetchSubText(rawUrl, baseUrl, env, device, fetcher = fetch) {
  const tryFetch = async (ua) => {
    let cur = isSafeSubUrl(rawUrl, baseUrl, env);
    for (let hop = 0; hop < 3; hop++) {
      const response = await fetcher(cur.href, {
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: {
          'User-Agent': ua,
          Accept: 'text/plain, */*',
          ...(device ? { 'x-hwid': device, 'x-device-os': 'Windows', 'x-ver-os': '11', 'x-device-model': 'Flowway' } : {})
        }
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const loc = response.headers.get('location');
        if (!loc) throw Error('H1 subscription redirect missing location');
        cur = isSafeSubUrl(loc, cur, env);
        continue;
      }
      if (!response.ok) {
        const snippet = (await response.text().catch(() => '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
        const err = Error('H1 subscription HTTP ' + response.status + (snippet ? ': ' + snippet : ''));
        err.status = response.status;
        throw err;
      }
      const text = await response.text();
      if (text.length > 524288) throw Error('Subscription too large');
      return { text, userinfo: response.headers.get('subscription-userinfo') };
    }
    throw Error('H1 subscription too many redirects');
  };
  try {
    return await tryFetch('v2rayN/6.0');
  } catch (e) {
    if (e?.status === 403) return await tryFetch('Flowway/1.14');
    throw e;
  }
}
function extractDirectVless(c) {
  const parts = [];
  const add = (v) => {
    if (typeof v === 'string' && v.includes('vless://')) parts.push(v);
    else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === 'object') {
      add(v.link); add(v.url); add(v.uri); add(v.vless);
    }
  };
  add(c?.links); add(c?.vless_links); add(c?.configs); add(c?.profiles); add(c?.link); add(c?.vless_url);
  return parts.join('\n');
}

async function h1List(env, kv, rec, fetcher = fetch, force = false, hwidOverride = null) {
  if (rec.h1_dirty || !rec.h1_uuid) rec = await h1Sync(env, kv, rec, fetcher);
  const targetExp = rec.paused ? 0 : Math.max(rec.exp || 0, env.H1_MANUAL_KEYS === '1' ? (rec.manual_exp || 0) : 0);
  if (targetExp <= Date.now()) return { servers: [] };
  if (rec.h1_dirty) return { servers: [], reason: 'pending' };
  const hwid = hwidOverride || rec.device;
  const cacheKey = 'sub:' + hwid;
  const cached = await kvGet(kv, cacheKey);
  if (!force && cached && cached.uuid === rec.h1_uuid && Array.isArray(cached.servers) && cached.servers.length && (Date.now() - (cached.at || 0)) < 600000) {
    return { servers: cached.servers, reason: '', ...(cached.traffic ? { traffic: cached.traffic } : {}) };
  }
  const name = await h1ClientName(rec.h1_uuid);
  try {
    let c = await h1Api(env, '/clients/' + name, 'GET', undefined, fetcher);
    if (!c || (c.uuid === rec.h1_uuid && !(parseH1ExpSec(c.expires_at)*1000>Date.now()))) {
      rec=await h1Sync(env,kv,rec,fetcher);
      if(rec.h1_dirty||rec.paused||rec.h1_exp<=Date.now())return {servers:[],reason:'pending'};
      c=await h1Api(env,'/clients/'+name,'GET',undefined,fetcher);
    }
    if (c?.uuid !== rec.h1_uuid || !(parseH1ExpSec(c.expires_at) * 1000 > Date.now())) return { servers: [], reason: 'pending' };
    const base = secureUrl(env.H1_PANEL_URL);
    const subRaw = c.subscription_url || c.sub_url || c.subscription || c.sub_link || c.sub;
    let parsed = { servers: [], reason: 'unsupported' };
    let traffic = null;
    if (subRaw) {
      try {
        const sub = await fetchSubText(subRaw, base, env, hwid, fetcher);
        parsed = parseVlessProfiles(sub.text);
        traffic = parseTraffic(sub.userinfo, c);
      } catch (subErr) {
        const direct = extractDirectVless(c);
        if (direct) {
          parsed = parseVlessProfiles(direct);
          traffic = parseTraffic(null, c);
        } else {
          throw subErr;
        }
      }
    }
    if (!parsed.servers.length) {
      const direct = extractDirectVless(c);
      if (direct) {
        parsed = parseVlessProfiles(direct);
        traffic ??= parseTraffic(null, c);
      } else if (!subRaw) {
        throw Error('No subscription_url in H1 client (keys: ' + Object.keys(c || {}).slice(0, 12).join(',') + ')');
      }
    }
    if (parsed.servers.length) {
      await kvPut(kv, cacheKey, { uuid: rec.h1_uuid, at: Date.now(), servers: parsed.servers, traffic });
    }
    if (rec.h1_list_err) {
      rec.h1_list_err = '';
      await saveListStatus(kv, rec);
    }
    return { ...parsed, ...(traffic ? { traffic } : {}) };
  } catch (e) {
    rec.h1_list_err = String(e?.message || e).replace(/https?:\/\/[^\s]+/gi, '[url]').replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 180);
    console.error('H1 list error:', rec.h1_list_err);
    await saveListStatus(kv, rec);
    if (!force && cached && cached.uuid === rec.h1_uuid && Array.isArray(cached.servers) && cached.servers.length) {
      return { servers: cached.servers, reason: '', ...(cached.traffic ? { traffic: cached.traffic } : {}) };
    }
    throw e;
  }
}

// ---- RollyPay API & HMAC ----
function normMoney(v) {
  const s = String(v ?? '').trim();
  if (!/^\d+(?:\.\d{1,12})?$/.test(s)) return null;
  const [i, f = ''] = s.split('.');
  const frac = f.replace(/0+$/, '');
  return i.replace(/^0+(?=\d)/, '') + (frac ? '.' + frac : '');
}
function sameAmount(a, b) {
  const na = normMoney(a), nb = normMoney(b);
  return na !== null && na === nb;
}
function validRpPayment(p, order, test) {
  if (!p || typeof p !== 'object') return false;
  const pid = p.payment_id ?? p.id;
  const cur = String(p.payment_currency || p.currency || '').toUpperCase();
  if (pid !== order.payment) return false;
  if (p.order_id !== undefined && p.order_id !== null && p.order_id !== order.id) return false;
  if (!sameAmount(p.amount, order.amount)) return false;
  if (cur !== 'RUB') return false;
  if (p.test !== undefined && Boolean(p.test) !== test) return false;
  if (p.is_test !== undefined && Boolean(p.is_test) !== test) return false;
  if (p.environment === 'sandbox' && !test) return false;
  if (p.environment === 'production' && test) return false;
  return true;
}

async function rpApi(env, test, path = '', body, fetcher = fetch) {
  const res = await fetcher('https://rollypay.io/api/v1/payments' + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(12000),
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      'X-API-Key': env.RP_KEY,
      'X-Nonce': crypto.randomUUID(),
      ...(test ? { 'X-Test-Mode': 'true' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw Error('RollyPay HTTP ' + res.status + (bodyText ? ': ' + bodyText.slice(0, 200) : ''));
  }
  return res.json();
}
async function validRpSignature(env, req, raw) {
  const ts = req.headers.get('x-timestamp') || '';
  const sig = req.headers.get('x-signature') || '';
  if (!env.RP_SECRET || !/^[0-9]{10}$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300 || !/^[0-9a-f]{64}$/i.test(sig)) return false;
  const k = await crypto.subtle.importKey('raw', te.encode(env.RP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', k, fromHex(sig), te.encode(ts + '.' + raw));
}
async function settleOrder(env, kv, order, test, fetcher = fetch) {
  const fresh = await kvGet(kv, 'ord:' + order.id);
  if (fresh && (fresh.state === 'paid' || fresh.state === 'refunded')) return fresh;
  const current = fresh || order;
  const rec = await getDevice(kv, current.device);
  const prevExp = rec.exp || 0;
  const prevToken = rec.token || null;
  const exp = expiration(current.months + 'm', Math.max(Date.now(), prevExp, env.H1_MANUAL_KEYS === '1' ? (rec.manual_exp || 0) : 0));
  let token = null;
  if (!test) {
    const keys = await loadKeys(env);
    if (!keys) throw Error('FW_KEY missing');
    token = await issueToken(keys, current.device, exp);
    rec.exp = exp;
    rec.token = token;
    rec.tokens = [...new Set([...(rec.tokens || []), token])].slice(-20);
    if (current.restore_hash && !rec.restore_hash) rec.restore_hash = current.restore_hash;
    await saveDevice(kv, rec);
    for (const childId of (rec.linked || [])) {
      const ch = await getDevice(kv, childId);
      if (ch.parent === rec.device && exp > (ch.exp || 0)) {
        ch.exp = exp;
        await saveDevice(kv, ch);
      }
    }
    await bumpStats(kv, current.months, current.amount);
  }
  current.prev_exp = prevExp;
  current.prev_token = prevToken;
  current.state = 'paid';
  current.token = token;
  current.exp = exp;
  await kvPut(kv, 'ord:' + current.id, current);
  if (current.promo) {
    const pr = await kvGet(kv, 'promo:' + current.promo);
    if (pr) {
      pr.uses = (pr.uses || 0) + 1;
      await kvPut(kv, 'promo:' + current.promo, pr);
      await kv.put('puse:' + current.promo + ':' + current.device, '1');
    }
  }
  if (h1Enabled(env, test)) await h1Sync(env, kv, rec, fetcher);
  return current;
}

async function activePurchase(kv,order){
  if(!order||order.test||order.state!=='paid'||!order.token||!validDevice(order.device))return null;
  const rec=await getDevice(kv,order.device);
  if(rec.paused||rec.parent||!(rec.exp>Date.now())||!rec.token)return null;
  if(rec.token!==order.token&&!rec.tokens?.includes(order.token))return null;
  if(await kv.get('rev:'+await sha256Hex(order.token))||await kv.get('blk:'+tokenSerial(order.token)))return null;
  return rec;
}
async function activeDeviceToken(env, kv, token) {
  if (typeof token !== 'string' || !/^fw-[A-Za-z0-9_-]{128}$/.test(token)) return null;
  const keys = await loadKeys(env);
  if (!keys) return null;
  const parsed = await verifyToken(keys, token);
  if (!parsed || !validDevice(parsed.device)) return null;
  const [rev, blk, rec] = await Promise.all([
    kv.get('rev:' + await sha256Hex(token)),
    kv.get('blk:' + parsed.serial),
    getDevice(kv, parsed.device)
  ]);
  if (rev || blk || rec.paused) return null;
  const owns = rec.token === token || (rec.tokens || []).includes(token);
  if (!owns) return null;
  const primary = rec.parent ? await getDevice(kv, rec.parent) : rec;
  if (rec.parent && !(primary.linked || []).includes(rec.device)) return null;
  if (primary.paused) return null;
  const effExp = Math.max(primary.exp || 0, env.H1_MANUAL_KEYS === '1' ? (primary.manual_exp || 0) : 0);
  if (!(effExp > Date.now())) return null;
  if (primary.revokedAt && !(primary.exp > 0) && !(env.H1_MANUAL_KEYS === '1' && primary.manual_exp > Date.now())) return null;
  return primary;
}
// ---- Main Handler ----
export async function handleRequest(request, env, ctx, fetcher = fetch) {
  const url = new URL(request.url);
  const { pathname } = url;

  // 1. Existing Support Mini App API relay
  if (pathname.startsWith('/support/api/')) {
    const routes = { '/support/api/status': 'GET', '/support/api/ticket': 'POST', '/support/api/close': 'POST' };
    if (routes[pathname] !== request.method) return new Response(null, { status: 404 });
    const auth = request.headers.get('X-Telegram-Init-Data');
    const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' };
    if (!auth) return Response.json({ ok: false, error: 'Откройте через Telegram' }, { status: 401, headers });
    try {
      const r = await env.SUPPORT.fetch(new Request('https://flowway-support.charsydbi-2a7.workers.dev' + pathname.slice(8), {
        method: request.method, redirect: 'manual',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': auth },
        body: request.method === 'POST' ? request.body : undefined
      }));
      return new Response(r.body, { status: r.status, headers });
    } catch (e) {
      return Response.json({ ok: false, code: env.SUPPORT ? e.name : 'binding', error: 'Напишите сообщение в чат бота' }, { status: 502, headers });
    }
  }

  // 1b. Live latest GitHub release version (edge-cached 10m)
  if (request.method === 'GET' && pathname === '/release.json') {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600' };
    try {
      const r = await fetcher('https://api.github.com/repos/fri3nddev2143/flowway/releases/latest', {
        headers: { 'User-Agent': 'Flowway-Site', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(6000)
      });
      if (r.ok) {
        const j = await r.json();
        const tag = String(j.tag_name || '').trim();
        const ver = tag.replace(/^v/i, '');
        const setup = (j.assets || []).find((a) => String(a.name).toLowerCase() === 'flowwaysetup.exe');
        const apk = (j.assets || []).find(a=>/^Flowway-\d+\.\d+\.\d+\.apk$/.test(a.name));
        const androidVersion=apk?.name.slice(8,-4)||null;
        if (ver) {
          return new Response(JSON.stringify({
            version: ver, androidVersion,
            tag,
            download: setup?.browser_download_url || 'https://github.com/fri3nddev2143/flowway/releases/latest/download/FlowwaySetup.exe',
            android: apk?.browser_download_url || null
          }), { status: 200, headers });
        }
      }
      const p = await fetcher('https://github.com/fri3nddev2143/flowway/releases/latest', {
        redirect: 'manual',
        headers: { 'User-Agent': 'Flowway-Site' },
        signal: AbortSignal.timeout(6000)
      });
      const loc = p.headers.get('location') || '';
      const m = /\/releases\/tag\/([^/?#]+)/.exec(loc);
      if (m) {
        const tag = decodeURIComponent(m[1]);
        const ver = tag.replace(/^v/i, '');
        return new Response(JSON.stringify({
          version: ver,
          tag,
          download: 'https://github.com/fri3nddev2143/flowway/releases/latest/download/FlowwaySetup.exe',
          android: null
        }), { status: 200, headers });
      }
    } catch {}
    return new Response(JSON.stringify({ version: null }), { status: 200, headers });
  }

  // 2. Admin UI HTML (only when FW_ADMIN >= 24 chars is set)
  const adminSecret = env.FW_ADMIN && env.FW_ADMIN.length >= 24 ? env.FW_ADMIN : null;
  if (request.method === 'GET' && pathname === '/admin') {
    if (!adminSecret) return new Response(null, { status: 404 });
    return new Response(ADMIN_HTML, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'X-Robots-Tag': 'noindex, nofollow',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"
      }
    });
  }

  if (pathname.startsWith('/subscription/')) {
    const headers={'Cache-Control':'private, no-store','Content-Type':'text/plain; charset=utf-8','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'};
    const reply=(status,text='')=>new Response(text,{status,headers});
    const kv=env.BILLING_KV;
    if(request.method!=='GET'||!kv||env.FW_MODE!=='live'||!h1Enabled(env,false)||!/^\/subscription\/[a-f0-9]{64}$/.test(pathname))return reply(404);
    try{
      if(!await rateLimit(kv,request,'ios-feed',30,60,false,env))return reply(429);
      const val=await kv.get('ios:'+await sha256Hex(pathname.slice(14)));
      let rec=null;
      if(typeof val==='string'&&val.startsWith('tok:')){
        rec=await activeDeviceToken(env,kv,val.slice(4));
      }else if(val){
        const order=await kvGet(kv,'ord:'+val);
        rec=await activePurchase(kv,order);
      }
      if(!rec)return reply(403);
      const result=await h1List(env,kv,rec,fetcher);
      const links=result.servers.map(s=>s.link).filter(s=>/^vless:\/\/[^\r\n]+$/.test(s));
      if(!links.length)return reply(503);
      const bytes=new TextEncoder().encode(links.join('\n'));
      let binary='';
      for(const b of bytes)binary+=String.fromCharCode(b);
      return reply(200,btoa(binary));
    }catch{return reply(503)}
  }
  // Pass everything else to static assets
  const apiPaths = ['/iphone','/promo', '/pair', '/restore', '/order', '/status', '/callback', '/redeem', '/vpn', '/access'];
  const isDesk = pathname.startsWith('/desk/');
  if (!apiPaths.includes(pathname) && !isDesk) {
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not Found', { status: 404 });
  }

  const origin = request.headers.get('origin') || '';
  const cors = (origin === 'http://tauri.localhost' || origin === 'https://tauri.localhost')
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST' }
    : {};
  const send = (status, data = {}) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', ...cors }
  });

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', ...cors } });
  if (request.method !== 'POST') return send(405);

  const kv = env.BILLING_KV;
  if (!kv) return send(503, { error: 'KV not bound' });
  const test = env.FW_MODE !== 'live';

  let raw = '';
  try {
    raw = await request.text();
    if (raw.length > 16384) return send(413);
  } catch { return send(400); }

  if (pathname === '/callback' && !(await validRpSignature(env, request, raw))) return send(403);

  let data;
  try { data = JSON.parse(raw); } catch { return send(400); }
  if (!data || typeof data !== 'object') return send(400);

  try {
    if(pathname==='/iphone'){
      if(test||!h1Enabled(env,test))return send(503);
      if(!await rateLimit(kv,request,'ios',10,60,test,env))return send(429);
      if(typeof data.token==='string'&&/^fw-[A-Za-z0-9_-]{128}$/.test(data.token)){
        const rec=await activeDeviceToken(env,kv,data.token);
        if(!rec)return send(403,{error:'Нужна действующая активная подписка Аврора'});
        const key=await sha256Hex('flowway-ios-tok-v1:'+data.token);
        const lookup='ios:'+await sha256Hex(key);
        if(!await kv.get(lookup))await kv.put(lookup,'tok:'+data.token);
        return send(200,{url:'https://flowway.pages.dev/subscription/'+key});
      }
      if(typeof data.secret!=='string'||!/^[a-f0-9]{64}$/.test(data.secret))return send(403,{error:'Введите код заказа (64 символа) или ключ подписки fw-…'});
      const id=await kv.get('sec:'+await sha256Hex(data.secret));
      const order=id&&await kvGet(kv,'ord:'+id);
      const rec=await activePurchase(kv,order);
      if(!rec)return send(403,{error:'Нужна действующая оплаченная подписка Аврора'});
      const key=await sha256Hex('flowway-ios-v1:'+data.secret);
      const lookup='ios:'+await sha256Hex(key);
      if(!await kv.get(lookup))await kv.put(lookup,id);
      return send(200,{url:'https://flowway.pages.dev/subscription/'+key});
    }
    // ---- /access ----
    if (pathname === '/access') {
      if (!(await rateLimit(kv, request, 'access', 45, 60, test, env))) return send(429);
      const { device, token } = data;
      if (!validDevice(device) || typeof token !== 'string' || !/^fw-[\w-]{128}$/.test(token)) return send(400);
      const ser = tokenSerial(token);
      const [rev, blk, rec] = await Promise.all([
        kv.get('rev:' + await sha256Hex(token)),
        ser ? kv.get('blk:' + ser) : null,
        getDevice(kv, device)
      ]);
      const parent = rec.parent ? await getDevice(kv, rec.parent) : null;
      const parentRevoked = !!(parent?.revokedAt && !(parent.exp > 0));
      const parentUnlinked = !!(rec.parent && parent && !(parent.linked || []).includes(device));
      const revoked = !!(rev || blk || parentRevoked || parentUnlinked);
      const owns = rec.token === token || (rec.tokens || []).includes(token);
      const effExp = parent
        ? Math.max(parent.exp || 0, env.H1_MANUAL_KEYS === '1' ? (parent.manual_exp || 0) : 0)
        : Math.max(rec.exp || 0, env.H1_MANUAL_KEYS === '1' ? (rec.manual_exp || 0) : 0);
      const exp = owns && !revoked ? effExp : 0;
      const paused = !!(rec.paused || parent?.paused);
      const active = !revoked && !paused && owns && exp > Date.now();
      let freshToken;
      let dirtyRec = false;
      if (active && !rec.restore_hash && validRestoreSecret(data.restoreSecret)) {
        rec.restore_hash = await sha256Hex(data.restoreSecret);
        dirtyRec = true;
      }
      // Auto-sync renewed/extended subscription token to paired PC & Android clients
      if (active && !test) {
        const keys = await loadKeys(env);
        const parsed = keys ? await verifyToken(keys, token) : null;
        if (keys && parsed && parsed.device === device && exp > parsed.exp + 1000) {
          freshToken = await issueToken(keys, device, exp);
          rec.exp = exp;
          rec.token = freshToken;
          rec.tokens = [...new Set([...(rec.tokens || []), freshToken])].slice(-20);
          dirtyRec = true;
        }
      }
      if (dirtyRec) await saveDevice(kv, rec);
      return send(200, { revoked, active, paused, exp, ...(freshToken ? { token: freshToken } : {}) });
    }

    // ---- /restore (Restore active subscription after app uninstall on same Android/PC device) ----
    if (pathname === '/restore') {
      if (!(await rateLimit(kv, request, 'restore', 10, 60, test, env))) return send(429, { error: 'Слишком много попыток, подождите минуту' });
      const { device } = data;
      if (test || !validDevice(device)) return send(400, { error: 'Некорректный код устройства' });
      const keys = await loadKeys(env);
      if (!keys) return send(503, { error: 'Ключ подписи не настроен' });
      const rec = await getDevice(kv, device);
      const parent = rec.parent ? await getDevice(kv, rec.parent) : null;
      const paused = !!(rec.paused || parent?.paused);
      const effExp = Math.max(rec.exp || 0, parent?.exp || 0, env.H1_MANUAL_KEYS === '1' ? (rec.manual_exp || parent?.manual_exp || 0) : 0);
      if (paused || !(effExp > Date.now())) {
        return send(404, { error: 'Активная подписка для этого устройства не найдена' });
      }
      if (rec.restore_hash) {
        if (!validRestoreSecret(data.restoreSecret) || !(await safeEqual(await sha256Hex(data.restoreSecret), rec.restore_hash))) {
          return send(403, { error: 'Код устройства защищён. Вставьте ключ с ПК или код заказа из «Мои покупки».' });
        }
      } else if (validRestoreSecret(data.restoreSecret)) {
        rec.restore_hash = await sha256Hex(data.restoreSecret);
        await saveDevice(kv, rec);
      }
      let tok = rec.token;
      const validExisting = tok ? await verifyToken(keys, tok) : null;
      if (!validExisting || validExisting.device !== device || validExisting.exp < effExp) {
        tok = await issueToken(keys, device, effExp);
        rec.token = tok;
        rec.exp = effExp;
        rec.tokens = [...new Set([...(rec.tokens || []), tok])].slice(-20);
        await saveDevice(kv, rec);
      }
      return send(200, { active: true, token: tok, exp: effExp });
    }

    // ---- /desk/* (Admin API) ----
    if (isDesk) {
      if ((request.headers.get('content-type') || '').split(';')[0].trim() !== 'application/json' || request.headers.get('sec-fetch-site') === 'cross-site') return send(403);
      const ip = clientIp(request, test);
      const slot5m = Math.floor(Date.now() / 300000);
      const failKey = `rl:admin_fail:${ip}:${slot5m}`;
      const globalFailKey = `rl:admin_global:${slot5m}`;
      const [ipFails, globalFails] = await Promise.all([kv.get(failKey), kv.get(globalFailKey)]);
      if (Number(ipFails || 0) >= 8 || Number(globalFails || 0) >= 25) return send(429, { error: 'Too many attempts' });
      const auth = request.headers.get('authorization') || '';
      if (!adminSecret || !(await safeEqual(auth, 'Bearer ' + adminSecret))) {
        await rateLimit(kv, request, 'admin_fail', 8, 300, test);
        await kv.put(globalFailKey, String(Number(globalFails || 0) + 1), { expirationTtl: 600 }).catch(() => {});
        return send(401);
      }
      const h1On = h1Enabled(env, test);
      if (pathname === '/desk/list') {
        const ids = await kvGet(kv, 'meta:devices', []);
        const slice = ids.slice(0, 300);
        const rows = [];
        for (let i = 0; i < slice.length; i += 25) {
          const chunk = await Promise.all(slice.slice(i, i + 25).map((id) => kvGet(kv, 'dev:' + id)));
          for (const r of chunk) {
            if (!r || (!(r.exp > 0) && !r.h1_dirty)) continue;
            rows.push({
              device: r.device, exp: r.exp, paused: !!r.paused,
              parent: r.parent || null,
              linked: Array.isArray(r.linked) ? r.linked : [],
              h1: !!r.h1_uuid,
              sync: h1On ? { dirty: r.h1_dirty ? 1 : 0, attempts: r.h1_attempts || 0, err: r.h1_err || '', list_err: r.h1_list_err || '' } : null
            });
          }
        }
        rows.sort((a, b) => b.exp - a.exp);
        const [stats, actions, pCodes, nyBonus] = await Promise.all([
          kvGet(kv, 'meta:stats', { sales: 0, total: 0 }),
          kvGet(kv, 'meta:actions', []),
          kvGet(kv, 'meta:promos', []),
          kvGet(kv, 'bonus:ny2027_7d', null)
        ]);
        const promos = (await Promise.all(pCodes.slice(0, 100).map((c) => kvGet(kv, 'promo:' + c)))).filter(Boolean);
        return send(200, { rows, stats, demo: false, h1: h1On, actions: actions.slice(0, 20), promos, bonusDone: !!nyBonus });
      }
      if (pathname === '/desk/bonus') {
        const term = String(data.term || '7d').trim();
        const bonusId = String(data.bonusId || 'ny2027_7d').trim();
        if (!/^[1-9]\d{0,2}(d|m|h)$/.test(term) || !/^[A-Za-z0-9_-]{3,40}$/.test(bonusId)) return send(400);
        const prior = await kvGet(kv, 'bonus:' + bonusId);
        if (prior) return send(409, { error: 'Этот бонус уже был начислен', prior });
        const keys = await loadKeys(env);
        if (!keys) return send(503, { error: 'FW_KEY missing' });
        const ids = await kvGet(kv, 'meta:devices', []);
        const now = Date.now();
        let credited = 0, pairedUpdated = 0, synced = 0, dirty = 0, skipped = 0;
        const primaries = [];
        for (let i = 0; i < ids.length; i += 25) {
          const chunk = await Promise.all(ids.slice(i, i + 25).map((id) => kvGet(kv, 'dev:' + id)));
          for (const r of chunk) {
            if (!r || r.parent || r.revokedAt || r.paused) { skipped++; continue; }
            const effExp = Math.max(r.exp || 0, env.H1_MANUAL_KEYS === '1' ? (r.manual_exp || 0) : 0);
            if (!(effExp > now)) { skipped++; continue; }
            primaries.push(r);
          }
        }
        for (const r of primaries) {
          const base = Math.max(now, r.exp || 0, r.manual_exp || 0);
          const newExp = expiration(term, base);
          const token = await issueToken(keys, r.device, newExp);
          r.exp = newExp;
          r.token = token;
          r.tokens = [...new Set([...(r.tokens || []), token])].slice(-20);
          if (h1On && r.h1_uuid) r.h1_dirty = true;
          await saveDevice(kv, r);
          credited++;
          for (const childId of (r.linked || [])) {
            const ch = await getDevice(kv, childId);
            if (ch && ch.parent === r.device && newExp > (ch.exp || 0)) {
              ch.exp = newExp;
              await saveDevice(kv, ch);
              pairedUpdated++;
            }
          }
          if (h1On && r.h1_uuid) {
            const res = await h1Sync(env, kv, r, fetcher);
            if (res.h1_dirty) dirty++; else synced++;
          }
        }
        const summary = { at: now, term, bonusId, credited, pairedUpdated, synced, dirty, skipped };
        await kvPut(kv, 'bonus:' + bonusId, summary);
        await logAction(kv, 'bonus', `${bonusId}:+${term}:${credited}`);
        return send(200, summary);
      }
      if (pathname === '/desk/sync_dirty') {
        if (!h1On) return send(409);
        const ids = await kvGet(kv, 'meta:devices', []);
        let fixed = 0, failed = 0;
        for (const id of ids.slice(0, 200)) {
          const r = await kvGet(kv, 'dev:' + id);
          if (!r || !r.h1_dirty) continue;
          const synced = await h1Sync(env, kv, r, fetcher);
          if (synced.h1_dirty) failed++; else fixed++;
          if (fixed + failed >= 20) break;
        }
        await logAction(kv, 'sync', `dirty:${fixed}/${fixed + failed}`);
        return send(200, { fixed, failed });
      }
      if (pathname === '/desk/promo') {
        const action = data.action || 'create';
        const code = String(data.code || '').trim().toUpperCase();
        if (!/^[A-Z0-9_-]{3,24}$/.test(code)) return send(400);
        const list = await kvGet(kv, 'meta:promos', []);
        if (action === 'delete') {
          await kv.delete('promo:' + code);
          await kvPut(kv, 'meta:promos', list.filter((c) => c !== code));
          await logAction(kv, 'promo_del', code);
          return send(200, { ok: true });
        }
        const kind = data.kind === 'discount' ? 'discount' : 'gift';
        const maxUses = Number(data.maxUses || 0);
        if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 100000) return send(400);
        const item = { code, kind, maxUses, uses: 0, created: Date.now() };
        if (kind === 'gift') {
          const term = String(data.term || '').trim();
          if (!/^[1-9]\d{0,3}(m|d|h|min)$/.test(term)) return send(400);
          item.term = term;
        } else {
          const percent = Number(data.percent);
          if (!Number.isInteger(percent) || percent < 5 || percent > 90) return send(400);
          item.percent = percent;
        }
        const existing = await kvGet(kv, 'promo:' + code);
        if (existing) item.uses = existing.uses || 0;
        await kvPut(kv, 'promo:' + code, item);
        if (!list.includes(code)) { list.unshift(code); await kvPut(kv, 'meta:promos', list.slice(0, 100)); }
        await logAction(kv, 'promo_new', code);
        return send(200, item);
      }
      const { device } = data;
      if (!validDevice(device)) return send(400);
      const kind = pathname.slice(6);
      if (!['issue', 'pause', 'resume', 'revoke', 'recover', 'sync', 'unlink', 'iphone'].includes(kind)) return send(404);
      let rec = await getDevice(kv, device);
      if (kind !== 'issue' && kind !== 'unlink' && !(kind==='sync' && rec.h1_dirty && rec.h1_uuid) && !(rec.exp > Date.now())) return send(409);
      let result = {};
      if (kind === 'unlink') {
        if (!rec.parent) return send(409, { error: 'Устройство не является привязанным' });
        const parent = await getDevice(kv, rec.parent);
        for (const t of [...new Set([...(rec.tokens || []), rec.token].filter(Boolean))]) {
          const s = tokenSerial(t);
          if (s) await kv.put('blk:' + s, '1');
          await kv.put('rev:' + await sha256Hex(t), '1');
        }
        if (rec.h1_uuid === parent.h1_uuid) { rec.h1_uuid = null; rec.h1_dirty = false; }
        parent.linked = (parent.linked || []).filter((id) => id !== device);
        parent.h1_dirty = !!parent.h1_uuid;
        rec.parent = null;
        rec.revokedAt = Date.now();
        rec.exp = 0; rec.manual_exp = 0; rec.token = null; rec.tokens = []; rec.paused = false;
        await saveDevice(kv, rec);
        await saveDevice(kv, parent);
        await kv.delete('sub:' + device);
        if (h1On && parent.h1_uuid && (await h1Sync(env, kv, parent, fetcher)).h1_dirty) result.pending = true;
        await logAction(kv, 'unlink', device);
        return send(200, { ok: true, ...result });
      }
      if (kind === 'iphone') {
        if (!h1On) return send(409, { error: 'Панель VPN не подключена' });
        const primary = rec.parent ? await getDevice(kv, rec.parent) : rec;
        const effExp = Math.max(primary.exp || 0, env.H1_MANUAL_KEYS === '1' ? (primary.manual_exp || 0) : 0);
        if (rec.paused || primary.paused || !(effExp > Date.now())) return send(409, { error: 'Подписка не активна или на паузе' });
        const keys = await loadKeys(env);
        if (!keys) return send(503, { error: 'FW_KEY missing' });
        let tok = rec.token;
        const parsedTok = tok ? await verifyToken(keys, tok) : null;
        if (!parsedTok || parsedTok.device !== device || parsedTok.exp < effExp) {
          tok = await issueToken(keys, device, effExp);
          rec.token = tok;
          rec.exp = effExp;
          rec.tokens = [...new Set([...(rec.tokens || []), tok])].slice(-20);
          await saveDevice(kv, rec);
        }
        const key = await sha256Hex('flowway-ios-tok-v1:' + tok);
        const lookup = 'ios:' + await sha256Hex(key);
        if (!(await kv.get(lookup))) await kv.put(lookup, 'tok:' + tok);
        await logAction(kv, 'iphone', device);
        return send(200, { url: 'https://flowway.pages.dev/subscription/' + key, exp: effExp });
      }
      if (kind === 'sync') {
        if (!h1On) return send(409);
        rec = await h1Sync(env, kv, rec, fetcher);
        result = { ok: !rec.h1_dirty, err: rec.h1_err || '', attempts: rec.h1_attempts || 0 };
        if (!rec.h1_dirty && !rec.paused && rec.exp > Date.now()) {
          try {
            const lst = await h1List(env, kv, rec, fetcher, true);
            result.servers = lst.servers.length;
            if (lst.reason) result.reason = lst.reason;
          } catch (e) {
            result.ok = false;
            result.err = rec.h1_list_err || String(e?.message || e).slice(0, 180);
          }
        }
        await logAction(kv, 'sync', device);
        return send(200, result);
      }
      if (kind === 'issue') {
        if (typeof data.term !== 'string' || typeof data.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(data.nonce) || !/^[1-9]\d{0,3}(m|d|h|min)$/.test(data.term)) return send(400);
        const prior = await kvGet(kv, 'grant:' + data.nonce);
        if (prior) return prior.device === device && prior.token ? send(200, prior) : send(409);
        const keys = await loadKeys(env);
        if (!keys) return send(503, { error: 'FW_KEY missing' });
        const exp = expiration(data.term, Math.max(Date.now(), rec.exp || 0, rec.manual_exp || 0));
        if (exp > expiration('120m')) return send(400);
        const token = await issueToken(keys, device, exp);
        rec.exp = exp;
        rec.token = token;
        rec.tokens = [...new Set([...(rec.tokens || []), token])].slice(-20);
        for (const childId of (rec.linked || [])) {
          const ch = await getDevice(kv, childId);
          if (ch.parent === device && exp > (ch.exp || 0)) {
            ch.exp = exp;
            await saveDevice(kv, ch);
          }
        }
        result = { token, exp };
        await kvPut(kv, 'grant:' + data.nonce, { device, token, exp });
      }
      if (kind === 'recover') {
        const primary = rec.parent ? await getDevice(kv, rec.parent) : rec;
        const effExp = Math.max(primary.exp || 0, rec.exp || 0, env.H1_MANUAL_KEYS === '1' ? (primary.manual_exp || 0) : 0);
        let tok = rec.token;
        const keys = await loadKeys(env);
        const parsedTok = (keys && tok) ? await verifyToken(keys, tok) : null;
        if (keys && effExp > Date.now() && (!parsedTok || parsedTok.device !== device || parsedTok.exp < effExp)) {
          tok = await issueToken(keys, device, effExp);
          rec.token = tok;
          rec.exp = effExp;
          rec.tokens = [...new Set([...(rec.tokens || []), tok])].slice(-20);
        }
        result = { exp: effExp, token: tok };
      }
      if (kind === 'pause') {
        rec.paused = true;
        await kv.delete('sub:' + device);
        for (const childId of (rec.linked || [])) await kv.delete('sub:' + childId);
      }
      if (kind === 'resume') rec.paused = false;
      if (kind === 'revoke') {
        for (const t of [...new Set([...(rec.tokens || []), rec.token].filter(Boolean))]) {
          const s = tokenSerial(t);
          if (s) await kv.put('blk:' + s, '1');
          await kv.put('rev:' + await sha256Hex(t), '1');
        }
        for (const s of (rec.seen_manual || [])) await kv.put('blk:' + s, '1');
        rec.revokedAt=Date.now();
        rec.h1_dirty=!!rec.h1_uuid;
        rec.exp = 0; rec.manual_exp = 0; rec.token = null; rec.tokens = []; rec.seen_manual = []; rec.paused = false;
        await kv.delete('sub:' + device);
        for (const childId of (rec.linked || [])) {
          const ch = await getDevice(kv, childId);
          if(ch.parent!==device) continue;
          for (const t of [...new Set([...(ch.tokens || []), ch.token].filter(Boolean))]) {
            const s = tokenSerial(t);
            if (s) await kv.put('blk:' + s, '1');
            await kv.put('rev:' + await sha256Hex(t), '1');
          }
          ch.parent=null; ch.revokedAt=Date.now(); ch.manual_exp=0;
          if(ch.h1_uuid===rec.h1_uuid)ch.h1_uuid=null;
          ch.h1_dirty=!!ch.h1_uuid;
          ch.exp = 0; ch.token = null; ch.tokens = []; ch.paused = false;
          await saveDevice(kv, ch);
          await kv.delete('sub:' + childId);
          if(h1On&&ch.h1_dirty&&(await h1Sync(env,kv,ch,fetcher)).h1_dirty)result.pending=true;
        }
        rec.linked = [];
        if(rec.parent){
          const parent=await getDevice(kv,rec.parent);
          if(rec.h1_uuid===parent.h1_uuid){rec.h1_uuid=null;rec.h1_dirty=false;}
          parent.linked=(parent.linked||[]).filter(id=>id!==device);
          parent.h1_dirty=true;
          rec.parent=null;
          await saveDevice(kv,parent);
          if(h1On&&(await h1Sync(env,kv,parent,fetcher)).h1_dirty)result.pending=true;
        }
      }
      await saveDevice(kv, rec);
      if (kind !== 'recover' && h1On && (kind!=='revoke'||rec.h1_uuid)) {
        const synced=await h1Sync(env,kv,rec,fetcher);
        if(synced.h1_dirty) result.pending=true;
      }
      if(kind==='revoke'&&!h1On&&rec.h1_dirty)result.pending=true;
      await logAction(kv, kind, device);
      return send(200, result);
    }

    // ---- /callback (RollyPay Webhook) ----
    if (pathname === '/callback') {
      if (Boolean(data.test ?? data.is_test) !== test) return send(403);
      if (!['payment.paid', 'payment.refunded', 'refund_request.completed', 'payment.chargeback', 'payment.canceled', 'payment.expired'].includes(data.event_type)) return send(200);
      const order = await kvGet(kv, 'ord:' + data.order_id);
      if (!order || !order.payment) return send(503);
      if (order.payment !== data.payment_id || !sameAmount(data.amount, order.amount) || String(data.currency || data.payment_currency || '').toUpperCase() !== 'RUB') return send(403);

      if (['payment.refunded', 'refund_request.completed', 'payment.chargeback'].includes(data.event_type)) {
        if (order.state === 'refunded') return send(200);
        const wasPaid = order.state === 'paid';
        const refundedToken = order.token;
        if (refundedToken) {
          const s = tokenSerial(refundedToken);
          if (s) await kv.put('blk:' + s, '1');
          await kv.put('rev:' + await sha256Hex(refundedToken), '1');
        }
        order.state = 'refunded';
        order.revoked = refundedToken ? await sha256Hex(refundedToken) : order.revoked || null;
        order.token = null;
        await kvPut(kv, 'ord:' + order.id, order);
        if (wasPaid) {
          const rec = await getDevice(kv, order.device);
          const nextExp = order.prev_exp || 0;
          rec.exp = nextExp;
          rec.token = order.prev_token || null;
          rec.tokens = (rec.tokens || []).filter((t) => t !== refundedToken);
          if (nextExp <= Date.now()) {
            rec.revokedAt = Date.now();
            rec.manual_exp = 0;
            rec.paused = false;
          }
          rec.h1_dirty = !!rec.h1_uuid;
          await kv.delete('sub:' + order.device);
          const keysForSync = nextExp > Date.now() ? await loadKeys(env) : null;
          for (const childId of (rec.linked || [])) {
            const ch = await getDevice(kv, childId);
            if (ch.parent !== order.device) continue;
            await kv.delete('sub:' + childId);
            if (nextExp <= Date.now()) {
              for (const t of [...new Set([...(ch.tokens || []), ch.token].filter(Boolean))]) {
                const s = tokenSerial(t);
                if (s) await kv.put('blk:' + s, '1');
                await kv.put('rev:' + await sha256Hex(t), '1');
              }
              ch.parent = null;
              ch.revokedAt = Date.now();
              ch.exp = 0;
              ch.manual_exp = 0;
              ch.token = null;
              ch.tokens = [];
              ch.paused = false;
              await saveDevice(kv, ch);
            } else {
              // Revoke child tokens that carried the refunded extended expiry
              const kept = [];
              for (const t of [...new Set([...(ch.tokens || []), ch.token].filter(Boolean))]) {
                const p = keysForSync ? await verifyToken(keysForSync, t) : null;
                if (p && p.exp > nextExp + 1000) {
                  const s = tokenSerial(t);
                  if (s) await kv.put('blk:' + s, '1');
                  await kv.put('rev:' + await sha256Hex(t), '1');
                } else {
                  kept.push(t);
                }
              }
              ch.exp = nextExp;
              ch.tokens = kept;
              ch.token = kept.at(-1) || (keysForSync ? await issueToken(keysForSync, childId, nextExp) : null);
              if (ch.token && !ch.tokens.includes(ch.token)) ch.tokens.push(ch.token);
              await saveDevice(kv, ch);
            }
          }
          if (nextExp <= Date.now()) rec.linked = [];
          await saveDevice(kv, rec);
          if (h1Enabled(env, test)) await h1Sync(env, kv, rec, fetcher);
        }
        return send(200);
      }

      if (data.event_type !== 'payment.paid') {
        if (order.state === 'pending') {
          order.state = 'closed';
          await kvPut(kv, 'ord:' + order.id, order);
        }
        return send(200);
      }

      if (data.status !== 'paid') return send(403);
      if (order.state === 'paid' || order.state === 'refunded') return send(200);

      const p = await rpApi(env, test, '/' + encodeURIComponent(order.payment), undefined, fetcher);
      if (p.status !== 'paid' || !validRpPayment(p, order, test)) {
        console.error('Callback RP mismatch', {
          order: order.id,
          status: p?.status,
          cur: p?.payment_currency || p?.currency,
          amountOk: sameAmount(p?.amount, order.amount),
          env: p?.environment,
          testFlag: p?.test ?? p?.is_test
        });
        return send(409);
      }
      if (!test && !(await loadKeys(env))) return send(503);
      await settleOrder(env, kv, order, test, fetcher);
      return send(200);
    }

    // ---- /promo (Redeem gift promo or preview discount promo) ----
    if (pathname === '/promo') {
      if (!(await rateLimit(kv, request, 'promo', 15, 60, test, env))) return send(429, { error: 'Слишком много запросов, подождите минуту' });
      const code = String(data.code || '').trim().toUpperCase();
      const { device, months } = data;
      if (!/^[A-Z0-9_-]{3,24}$/.test(code) || !validDevice(device)) return send(400, { error: 'Проверьте промокод и код установки' });
      const pr = await kvGet(kv, 'promo:' + code);
      if (!pr) return send(404, { error: 'Промокод не найден' });
      if (pr.maxUses > 0 && (pr.uses || 0) >= pr.maxUses) return send(409, { error: 'Лимит активаций промокода исчерпан' });
      if (await kv.get('puse:' + code + ':' + device)) return send(409, { error: 'Этот промокод уже использован на вашем устройстве' });

      if (pr.kind === 'discount') {
        const m = PRICES.has(months) ? months : 1;
        const orig = Number(PRICES.get(m));
        const finalNum = Math.max(10, Math.round(orig * (100 - pr.percent)) / 100);
        return send(200, { kind: 'discount', code, percent: pr.percent, original: PRICES.get(m), final: finalNum.toFixed(2) });
      }

      if (test) return send(403, { error: 'Промокоды на подписку заработают после включения боевого режима' });
      const keys = await loadKeys(env);
      if (!keys) return send(503, { error: 'Ключ подписи не настроен' });
      const rec = await getDevice(kv, device);
      const primary = rec.parent ? await getDevice(kv, rec.parent) : rec;
      if (await kv.get('puse:' + code + ':' + primary.device)) return send(409, { error: 'Этот промокод уже использован на этой подписке' });
      if (rec.paused || primary.paused) return send(403, { error: 'Доступ приостановлен' });
      const baseExp = Math.max(Date.now(), primary.exp || 0, rec.exp || 0, env.H1_MANUAL_KEYS === '1' ? Math.max(primary.manual_exp || 0, rec.manual_exp || 0) : 0);
      const exp = expiration(pr.term, baseExp);
      const token = await issueToken(keys, device, exp);
      rec.exp = exp;
      rec.token = token;
      rec.tokens = [...new Set([...(rec.tokens || []), token])].slice(-20);
      if (!rec.restore_hash && validRestoreSecret(data.restoreSecret)) rec.restore_hash = await sha256Hex(data.restoreSecret);
      await saveDevice(kv, rec);
      if (primary.device !== rec.device) {
        primary.exp = exp;
        await saveDevice(kv, primary);
      }
      for (const childId of (primary.linked || [])) {
        if (childId === device) continue;
        const ch = await getDevice(kv, childId);
        if (ch.parent === primary.device && exp > (ch.exp || 0)) {
          ch.exp = exp;
          await saveDevice(kv, ch);
        }
      }
      pr.uses = (pr.uses || 0) + 1;
      await kvPut(kv, 'promo:' + code, pr);
      await kv.put('puse:' + code + ':' + device, '1');
      if (primary.device !== device) await kv.put('puse:' + code + ':' + primary.device, '1');
      await logAction(kv, 'promo_use', device);
      if (h1Enabled(env, test)) await h1Sync(env, kv, primary, fetcher);
      return send(200, { kind: 'gift', code, term: pr.term, token, exp });
    }

    // ---- /redeem (Manual key exchange) ----
    if (pathname === '/redeem') {
      if (!(await rateLimit(kv, request, 'redeem', 10, 60, test, env))) return send(429, { error: 'Слишком много попыток, подождите минуту' });
      const { token, device } = data;
      if (test || typeof token !== 'string' || token.length > 2000 || !/^fw-m[\w-]+\.[\w-]+$/.test(token) || !validDevice(device)) return send(403);
      const keys = await loadKeys(env);
      if (!keys) return send(503);
      const [body, sig] = token.split('.');
      const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.pub, b64uDec(sig), te.encode(body));
      if (!ok) return send(403);
      const m = JSON.parse(td.decode(b64uDec(body.slice(4))));
      if (m.plan !== 'aurora' || m.device !== device) return send(403);
      if (await kv.get('blk:' + m.serial)) return send(403);
      const used = await kvGet(kv, 'red:' + m.serial);
      if (used && used.device === device) return send(200, { token: used.token });
      if (used || m.exp <= Date.now()) return send(403);
      const rec = await getDevice(kv, device);
      const exp = expiration(m.term, Math.max(m.issued, rec.exp || 0, env.H1_MANUAL_KEYS === '1' ? (rec.manual_exp || 0) : 0));
      const result = await issueToken(keys, device, exp);
      await kvPut(kv, 'red:' + m.serial, { device, exp, token: result });
      rec.exp = exp;
      rec.token = result;
      rec.tokens = [...new Set([...(rec.tokens || []), result])].slice(-20);
      if (!rec.restore_hash && validRestoreSecret(data.restoreSecret)) rec.restore_hash = await sha256Hex(data.restoreSecret);
      if (env.H1_MANUAL_KEYS === '1') rec.manual_exp = Math.max(rec.manual_exp || 0, exp);
      await saveDevice(kv, rec);
      if (h1Enabled(env, test) && env.H1_MANUAL_KEYS === '1') await h1Sync(env, kv, rec, fetcher);
      return send(200, { token: result });
    }

    // ---- /pair (Link second device e.g. Android phone to an active PC Aurora subscription) ----
    if (pathname === '/pair') {
      if (!(await rateLimit(kv, request, 'pair', 12, 60, test, env))) return send(429, { error: 'Слишком много попыток, подождите минуту' });
      const { device } = data;
      const source = String(data.source || data.token || data.secret || '').trim();
      if (test || !validDevice(device) || !source) return send(400, { error: 'Проверьте ключ Авроры или код заказа' });
      const keys = await loadKeys(env);
      if (!keys) return send(503, { error: 'Ключ подписи не настроен' });
      let sourceDevice = null;
      if (/^fw-[A-Za-z0-9_-]{128}$/.test(source)) {
        const parsed = await verifyToken(keys, source);
        if (!parsed || parsed.exp <= Date.now()) return send(403, { error: 'Ключ недействителен или срок истёк' });
        const [rev, blk] = await Promise.all([
          kv.get('rev:' + await sha256Hex(source)),
          kv.get('blk:' + parsed.serial)
        ]);
        if (rev || blk) return send(403, { error: 'Ключ отозван' });
        sourceDevice = parsed.device;
      } else if (/^[a-f0-9]{64}$/i.test(source)) {
        const oid = await kv.get('sec:' + await sha256Hex(source.toLowerCase()));
        const ord = oid ? await kvGet(kv, 'ord:' + oid) : null;
        if (!ord || ord.state !== 'paid') return send(404, { error: 'Оплаченный заказ не найден' });
        sourceDevice = ord.device;
      } else {
        return send(400, { error: 'Вставьте ключ Авроры (fw-…) или код заказа (64 символа)' });
      }
      let primaryRec = await getDevice(kv, sourceDevice);
      if (primaryRec.parent) primaryRec = await getDevice(kv, primaryRec.parent);
      const effExp = Math.max(primaryRec.exp || 0, env.H1_MANUAL_KEYS === '1' ? (primaryRec.manual_exp || 0) : 0);
      if (primaryRec.paused || !(effExp > Date.now())) {
        return send(403, { error: 'Подписка не активна или приостановлена' });
      }
      if (device === primaryRec.device) {
        let tok = primaryRec.token;
        const parsedOwn = tok ? await verifyToken(keys, tok) : null;
        if (!parsedOwn || parsedOwn.device !== device || parsedOwn.exp < effExp) {
          tok = await issueToken(keys, device, effExp);
          primaryRec.token = tok;
          primaryRec.exp = effExp;
          primaryRec.tokens = [...new Set([...(primaryRec.tokens || []), tok])].slice(-20);
          await saveDevice(kv, primaryRec);
        }
        return send(200, { token: tok, exp: effExp, paired: false });
      }
      const linked = Array.isArray(primaryRec.linked) ? [...primaryRec.linked] : [];
      const maxLinked = Math.max(1, Number(env.FW_MAX_LINKED || 1));
      if (!linked.includes(device)) {
        if (linked.length >= maxLinked) {
          return send(409, { error: 'К этой подписке уже привязано второе устройство' });
        }
        linked.push(device);
        primaryRec.linked = linked;
        primaryRec.h1_dirty = true;
        await saveDevice(kv, primaryRec);
      }
      const childRec = await getDevice(kv, device);
      if (childRec.parent && childRec.parent !== primaryRec.device) {
        const oldParent = await getDevice(kv, childRec.parent);
        oldParent.linked = (oldParent.linked || []).filter((id) => id !== device);
        oldParent.h1_dirty = !!oldParent.h1_uuid;
        await saveDevice(kv, oldParent);
      }
      const token = await issueToken(keys, device, effExp);
      childRec.parent = primaryRec.device;
      childRec.exp = effExp;
      childRec.token = token;
      childRec.tokens = [...new Set([...(childRec.tokens || []), token])].slice(-20);
      childRec.paused = false;
      if (!childRec.restore_hash && validRestoreSecret(data.restoreSecret)) childRec.restore_hash = await sha256Hex(data.restoreSecret);
      await saveDevice(kv, childRec);
      if (h1Enabled(env, test)) await h1Sync(env, kv, primaryRec, fetcher);
      await logAction(kv, 'pair', device);
      return send(200, { token, exp: effExp, paired: true });
    }

    // ---- /vpn (Per-device H1Cloud VLESS profiles) ----
    if (pathname === '/vpn') {
      if (!(await rateLimit(kv, request, 'vpn', 30, 60, test, env))) return send(429, { error: 'Слишком много запросов, подождите минуту' });
      const { device, token } = data;
      if (test || !validDevice(device) || typeof token !== 'string' || !/^fw-[A-Za-z0-9_-]{128}$/.test(token)) return send(403);
      const keys = await loadKeys(env);
      if (!keys) return send(503);
      const parsed = await verifyToken(keys, token);
      if (!parsed || parsed.device !== device || parsed.exp <= Date.now()) return send(403);
      const [rev, blk, rec] = await Promise.all([
        kv.get('rev:' + await sha256Hex(token)),
        kv.get('blk:' + parsed.serial),
        getDevice(kv, device)
      ]);
      if (rev || blk || rec.paused) return send(403);
      if (!h1Enabled(env, test)) return send(200, { servers: [] });
      if (rec.parent) {
        const parent = await getDevice(kv, rec.parent);
        const pExp = Math.max(parent.exp || 0, env.H1_MANUAL_KEYS === '1' ? (parent.manual_exp || 0) : 0);
        if (!parent.linked?.includes(device) || parent.paused || !(pExp > Date.now())) return send(403);
        return send(200, await h1List(env, kv, parent, fetcher, false, device));
      }
      const known = rec.token === token || (rec.tokens || []).includes(token);
      if (!known) {
        if (env.H1_MANUAL_KEYS !== '1') return send(200, { servers: [], reason: 'unassigned' });
        rec.seen_manual = [...new Set([...(rec.seen_manual || []), parsed.serial])].slice(-20);
        if (parsed.exp > (rec.manual_exp || 0)) {
          rec.manual_exp = parsed.exp;
          rec.exp = Math.max(rec.exp || 0, parsed.exp);
          rec.h1_dirty = true;
          await saveDevice(kv, rec);
        }
      }
      return send(200, await h1List(env, kv, rec, fetcher));
    }

    // ---- /order and /status ----
    const { secret, months, device } = data;
    if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) return send(400);
    const sHash = await sha256Hex(secret);
    let orderId = await kv.get('sec:' + sHash);
    let order = orderId ? await kvGet(kv, 'ord:' + orderId) : null;

    if (pathname === '/order') {
      if (!(await rateLimit(kv, request, 'order', 12, 60, test, env))) return send(429, { error: 'Слишком много заказов, подождите минуту' });
      let amount = PRICES.get(months);
      if (!amount || !validDevice(device)) return send(400);
      if (!env.RP_KEY || !env.RP_SECRET) return send(503, { error: 'RollyPay not configured' });
      let appliedPromo = null;
      if (data.promo) {
        const code = String(data.promo).trim().toUpperCase();
        if (!/^[A-Z0-9_-]{3,24}$/.test(code)) return send(400);
        const pr = await kvGet(kv, 'promo:' + code);
        if (!pr || pr.kind !== 'discount' || (pr.maxUses > 0 && (pr.uses || 0) >= pr.maxUses) || await kv.get('puse:' + code + ':' + device)) {
          return send(409, { error: 'Промокод недействителен' });
        }
        amount = Math.max(10, Math.round(Number(amount) * (100 - pr.percent)) / 100).toFixed(2);
        appliedPromo = code;
      }
      if (!order) {
        const id = crypto.randomUUID();
        const payload = {
          amount, payment_currency: 'RUB', order_id: id, test,
          description: 'Flowway Aurora ' + months + ' мес.' + (appliedPromo ? ' (' + appliedPromo + ')' : ''),
          ...(origin === url.origin ? {
            success_redirect_url: url.origin + '/checkout#purchases',
            fail_redirect_url: url.origin + '/checkout'
          } : {}),
          ...(env.RP_METHOD ? { payment_method: env.RP_METHOD } : {})
        };
        const p = await rpApi(env, test, '', payload, fetcher);
        if ((test && p.test !== true && p.environment !== 'sandbox') ||
          (!test && (p.test === true || p.environment === 'sandbox')) ||
          p.order_id !== id || !p.payment_id || new URL(p.pay_url).origin !== 'https://pay.rollypay.io') {
          return send(502, test ? { detail: 'mismatch', keys: Object.keys(p || {}), env: p?.environment, testFlag: p?.test, payOrigin: p?.pay_url ? new URL(p.pay_url).origin : null } : {});
        }
        const restoreHash = validRestoreSecret(data.restoreSecret) ? await sha256Hex(data.restoreSecret) : null;
        order = { id, device, months, amount, promo: appliedPromo, payment: p.payment_id, url: p.pay_url, state: 'pending', token: null, exp: 0, ...(restoreHash ? { restore_hash: restoreHash } : {}) };
        await kvPut(kv, 'ord:' + id, order);
        await kv.put('sec:' + sHash, id);
      }
      if (order.device !== device || order.months !== months) return send(409);
    } else if (pathname !== '/status') {
      return send(404);
    } else if (!(await rateLimit(kv, request, 'status', 45, 60, test, env))) {
      return send(429, { error: 'Слишком много проверок статуса, подождите минуту' });
    }

    if (!order) return send(404);
    if (!order.payment) return send(503);
    if (pathname === '/status' && order.state === 'pending' && env.RP_KEY) {
      try {
        const p = await rpApi(env, test, '/' + encodeURIComponent(order.payment), undefined, fetcher);
        if (p.status === 'paid' && validRpPayment(p, order, test)) {
          order = await settleOrder(env, kv, order, test, fetcher);
        } else if (['canceled', 'expired'].includes(p.status) && validRpPayment(p, order, test)) {
          order.state = 'closed';
          await kvPut(kv, 'ord:' + order.id, order);
        }
      } catch (e) {
        console.error('Status RP check:', e?.message || e);
      }
    }
    let outState = order.state;
    let outExp = order.exp;
    let outToken = order.token;
    if (pathname === '/status' && order.state === 'paid' && !test) {
      const rec = await getDevice(kv, order.device);
      if (!(rec.exp > 0) && !rec.token) {
        outState = 'revoked';
        outExp = 0;
        outToken = null;
      } else if (rec.exp > (outExp || 0) && rec.token) {
        outExp = rec.exp;
        outToken = rec.token;
      }
    }
    return send(200, {
      state: outState, exp: outExp, device: order.device, months: order.months,
      amount: order.amount, demo: false, url: order.url, token: outToken,
      test, vpn: h1Enabled(env, test)
    });
  } catch (e) {
    console.error('Billing error:', e?.message || e);
    return send(502, test ? { detail: String(e?.message || e).slice(0, 260) } : {});
  }
}

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  }
};
