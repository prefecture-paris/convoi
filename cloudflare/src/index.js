// Serveur Convoi : relie les voitures (MQTT 3.1.1 minimal sur WebSocket) et transmet les rapports de bug a Discord.
// Les messages du convoi arrivent deja chiffres par les telephones : rien n'est lisible ni enregistre ici.
// L'adresse du salon Discord n'est PAS ici : elle est dans le secret WEBHOOK.
import { DurableObject } from 'cloudflare:workers';

const MAX = 300000, PER_TOPIC = 80, WINDOW = 10 * 60 * 1000, PER_IP = 3, TOTAL = 40;
const TOPIC = /^convoi\/[A-Za-z0-9_-]{1,100}$/;
const utf = new TextDecoder();
const text = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').replace(/`{3}/g, "'''").trim().slice(0, max) : '';

/** Decoupe une trame en paquets MQTT [entete, corps, paquet entier] ; null si elle est abimee. */
function packets(u) {
  const l = [];
  for (let p = 0; p < u.length;) {
    let n = 0, shift = 0, q = p + 1, x;
    do { if (q >= u.length || shift > 21) return null; x = u[q++]; n |= (x & 127) << shift; shift += 7; } while (x & 128);
    if (q + n > u.length) return null;
    l.push([u[p], u.subarray(q, q + n), u.subarray(p, q + n)]);
    p = q + n;
  }
  return l;
}
const str = (b, p) => p + 2 > b.length || p + 2 + (b[p] << 8 | b[p + 1]) > b.length ? null : utf.decode(b.subarray(p + 2, p + 2 + (b[p] << 8 | b[p + 1])));

const CARS = ['🚗', '🚙', '🚐', '🏎️', '🏍️', '🚚', '🚜', '🚌', '🐢', '🦊', '🦄', '👽'], NEAR = 30, LIFE = 120000;
const km = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.la - a.la) * r / 2), y = Math.sin((b.lo - a.lo) * r / 2); return 12742 * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(a.la * r) * Math.cos(b.la * r) * y * y))); };

/** Aide apres un choc : rayon large, le telephone affine lui-meme a 15 km ; oubli apres 30 min sans nouvelles, 2 h au plus. */
const AID_KM = 45, AID_LIFE = 1800000, AID_MAX = 7200000, AID_OVER = 300000;
const cell = (la, lo) => { const a = (Math.floor(la * 100) + .5) / 100, w = .01 / Math.max(.05, Math.cos(a * Math.PI / 180)); return [Math.round(a * 1000) / 1000, Math.round((Math.floor(lo / w) + .5) * w * 1000) / 1000]; };

export class Salon extends DurableObject {
  rate = new Map();
  /** Conducteurs visibles par choix : en memoire seulement, 2 minutes au plus, position deja arrondie a 1 km par le telephone. */
  seen = new Map();
  asks = new Map();

  /** Appels a l'aide apres un choc : gardes sur le disque (le salon peut s'endormir), effaces apres 30 min sans nouvelles. */
  calls = null;

  async load() {
    if (!this.calls) this.calls = new Map([...await this.ctx.storage.list({ prefix: 'aide:' })].map(([k, v]) => [k.slice(5), v]));
    const now = Date.now();
    for (const [k, v] of this.calls) if (now - (v.ok || v.at) > (v.ok ? AID_OVER : AID_LIFE) || now - v.born > AID_MAX) { this.calls.delete(k); await this.ctx.storage.delete('aide:' + k); }
  }
  async alarm() { await this.load(); if (this.calls.size) await this.ctx.storage.setAlarm(Date.now() + AID_LIFE); }
  save(id, v) { this.calls.set(id, v); return this.ctx.storage.put('aide:' + id, v); }

  /** k : "sos" (je demande), "ear" (j'ecoute autour), "got" (affiche), "go" (j'y vais). La position exacte n'est donnee qu'a celui qui y va. */
  async aid(b, ip) {
    if (this.many(ip)) return 429;
    if (typeof b.id !== 'string' || !/^[0-9a-f]{32}$/.test(b.id)) return 400;
    await this.load();
    const now = Date.now(), mine = this.calls.get(b.id);
    if (b.k === 'sos' && b.off) { if (mine && !mine.ok) await this.save(b.id, { ...mine, ok: now, la: 0, lo: 0, cell: mine.cell }); return {}; }
    if (!(Math.abs(b.la) <= 90 && Math.abs(b.lo) <= 180)) return 400;
    if (b.k === 'sos') {
      if (mine && mine.ok) return { off: 1 };
      if (!mine) {
        if ([...this.calls.values()].filter(v => v.ip === ip && now - v.born < 3600000).length >= 5) return 429;
        if (this.calls.size >= 500) return 503;
        if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(now + AID_LIFE);
      }
      const v = mine || { i: crypto.randomUUID().slice(0, 13), born: now, ip, told: [], go: [], g: typeof b.g === 'string' ? b.g.slice(0, 16) : '', e: CARS.includes(b.e) ? b.e : '🚗' };
      v.la = Math.round(b.la * 1e5) / 1e5; v.lo = Math.round(b.lo * 1e5) / 1e5; v.cell = cell(v.la, v.lo); v.at = now;
      await this.save(b.id, v);
      return { told: v.told.length, go: v.go.length };
    }
    const near = v => km({ la: b.la, lo: b.lo }, { la: v.cell[0], lo: v.cell[1] }) <= AID_KM;
    if (b.k === 'go' || b.k === 'got') { // got : l'appel est affiche chez moi
      const f = [...this.calls].find(([, v]) => v.i === b.to && !v.ok && near(v));
      if (!f) return 404;
      const [id, v] = f;
      const l = b.k === 'go' ? v.go : v.told;
      if (!l.includes(b.id) && l.length < 200) { l.push(b.id); await this.save(id, v); }
      if (b.k === 'got') return {};
      return { la: v.la, lo: v.lo };
    }
    if (b.k !== 'ear') return 400;
    const l = [];
    for (const [id, v] of this.calls) {
      if (id === b.id || !near(v) || b.g && v.g === b.g) continue; // pas moi, ni mon convoi, deja prevenu
      l.push(v.ok ? { i: v.i, ok: 1 } : { i: v.i, la: v.cell[0], lo: v.cell[1], e: v.e, s: Math.round((now - v.born) / 1000) });
    }
    return { l: l.slice(0, 20) };
  }

  many(ip) {
    const now = Date.now();
    for (const [k, v] of this.asks) if (now - v.t > 60000) this.asks.delete(k);
    const q = this.asks.get(ip) || { t: now, n: 0 };
    this.asks.set(ip, q);
    return ++q.n > 60;
  }

  around(b, ip) {
    const now = Date.now();
    for (const [k, v] of this.seen) if (now - v.at > LIFE) this.seen.delete(k);
    if (this.many(ip)) return 429;
    if (!b || typeof b.id !== 'string' || !/^[0-9a-f]{32}$/.test(b.id)) return 400;
    if (b.off) { this.seen.delete(b.id); return {}; }
    if (!(Math.abs(b.la) <= 90 && Math.abs(b.lo) <= 180)) return 400;
    let me = this.seen.get(b.id);
    if (!me) {
      if (this.seen.size >= 20000) return 503;
      this.seen.set(b.id, me = { a: crypto.randomUUID().slice(0, 13), hi: [], sent: new Set() }); // l'identifiant recu n'est jamais montre aux autres
    }
    me.la = Math.round(b.la * 1000) / 1000; me.lo = Math.round(b.lo * 1000) / 1000; me.at = now;
    me.e = CARS.includes(b.e) ? b.e : '🚗';
    me.g = typeof b.g === 'string' ? b.g.slice(0, 16) : '';
    const l = [];
    for (const o of this.seen.values()) {
      if (o === me || me.g && o.g === me.g) continue; // pas moi, ni mon convoi
      const d = km(me, o);
      if (d > NEAR) continue;
      l.push([d, { i: o.a, la: o.la, lo: o.lo, e: o.e }]);
      if (b.hi === o.a && !me.sent.has(o.a) && me.sent.size < 10 && o.hi.length < 5) { me.sent.add(o.a); o.hi.push(me.e); }
    }
    const hi = me.hi; me.hi = [];
    return { l: l.sort((x, y) => x[0] - y[0]).slice(0, 60).map(x => x[1]), hi };
  }

  /** Carte du monde : effectifs par zone d'environ 25 km. En dessous de 5, le nombre exact n'est pas donne (0). */
  world() {
    const now = Date.now(), z = new Map(), few = n => n < 5 ? 0 : n;
    let all = 0;
    for (const o of this.seen.values()) {
      if (now - o.at > LIFE) continue;
      const la = (Math.floor(o.la * 4) + .5) / 4, w = .25 / Math.max(.05, Math.cos(la * Math.PI / 180)), lo = Math.max(-180, Math.min(180, (Math.floor(o.lo / w) + .5) * w));
      const k = la.toFixed(3) + ',' + lo.toFixed(3);
      z.set(k, (z.get(k) || 0) + 1); all++;
    }
    return { any: all > 0, n: few(all), z: [...z].map(([k, n]) => [...k.split(',').map(Number), few(n)]) };
  }

  async fetch(req) {
    if (new URL(req.url).pathname === '/monde') return Response.json(this.world());
    if (new URL(req.url).pathname === '/autour') {
      let b = null;
      try { b = JSON.parse((await req.text()).slice(0, 500)); } catch (e) { }
      const r = await (b && b.k ? this.aid(b, req.headers.get('CF-Connecting-IP') || '?') : this.around(b, req.headers.get('CF-Connecting-IP') || '?'));
      return typeof r === 'number' ? new Response(null, { status: r }) : Response.json(r);
    }
    if (new URL(req.url).pathname === '/bug') return new Response(null, { status: await this.allowed(req.headers.get('CF-Connecting-IP') || '?') ? 204 : 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'mqtt' } });
  }

  async allowed(ip) {
    const now = Date.now(), l = ((await this.ctx.storage.get('bugs')) || []).filter(h => now - h[0] < WINDOW);
    if (l.length >= TOTAL || l.filter(h => h[1] === ip).length >= PER_IP) return false;
    l.push([now, ip]);
    await this.ctx.storage.put('bugs', l);
    return true;
  }

  webSocketMessage(ws, data) {
    if (typeof data === 'string' || data.byteLength > MAX || !this.calm(ws)) return ws.close(1008);
    const list = packets(new Uint8Array(data));
    if (!list) return ws.close(1002);
    for (const [head, b, whole] of list) {
      const me = ws.deserializeAttachment(), type = head >> 4;
      if (type === 1) {
        if (me || str(b, 0) !== 'MQTT') return ws.close(1002);
        ws.serializeAttachment({ topics: [] });
        ws.send(new Uint8Array([0x20, 2, 0, 0]));
      } else if (!me) return ws.close(1002);
      else if (type === 8) {
        const t = str(b, 2), ok = t && TOPIC.test(t) && me.topics.length < 4 && this.room(t).length < PER_TOPIC;
        if (ok) { me.topics.push(t); ws.serializeAttachment(me); }
        ws.send(new Uint8Array([0x90, 3, b[0], b[1], ok ? 0 : 0x80]));
      } else if (type === 3) {
        const t = str(b, 0);
        if ((head & 6) || !t || !me.topics.includes(t)) return ws.close(1008); // QoS 0, et seulement dans son convoi
        for (const o of this.room(t)) try { o.send(whole); } catch (e) { }
      } else if (type === 12) ws.send(new Uint8Array([0xd0, 0]));
      else if (type === 14) return ws.close(1000);
    }
  }

  room(t) { return this.ctx.getWebSockets().filter(o => { const a = o.deserializeAttachment(); return a && a.topics.includes(t); }); }

  calm(ws) { // 500 messages par tranche de 10 s et par voiture : large pour la voix, bloque un robot
    const now = Date.now();
    let r = this.rate.get(ws);
    if (!r || now - r.t > 10000) this.rate.set(ws, r = { t: now, n: 0 });
    return ++r.n <= 500;
  }

  webSocketClose(ws) { this.rate.delete(ws); try { ws.close(); } catch (e) { } }
  webSocketError(ws) { this.rate.delete(ws); }
}

async function bug(req, env, salon) {
  if (req.method !== 'POST') return new Response('POST attendu', { status: 405 });
  if (!env.WEBHOOK) return new Response('WEBHOOK manquant', { status: 503 });
  const raw = await req.text();
  if (raw.length > 12000) return new Response('Trop long', { status: 413 });
  let b;
  try { b = JSON.parse(raw); } catch (e) { return new Response('JSON attendu', { status: 400 }); }
  const say = text(b && b.text, 1000), info = text(b && b.info, 2600);
  if (!info.startsWith('Convoi ')) return new Response('Rapport attendu', { status: 400 });
  const ok = await salon.fetch('https://salon/bug', { headers: { 'CF-Connecting-IP': req.headers.get('CF-Connecting-IP') || '?' } });
  if (ok.status === 429) return new Response('Trop de rapports', { status: 429 });
  const r = await fetch(env.WEBHOOK.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'Bugs Convoi',
      allowed_mentions: { parse: [] }, // personne ne peut notifier @everyone par ce biais
      embeds: [{ title: info.startsWith('Convoi site') ? 'Message du site' : 'Nouveau rapport', color: 0xff7a45, description: (say || '(sans message)') + '\n```\n' + info + '\n```', timestamp: new Date().toISOString() }]
    })
  });
  return r.ok ? new Response('ok') : new Response('Discord a refuse', { status: 502 });
}

const SITES = ['https://app-convoi.pages.dev', 'https://prefecture-paris.github.io'];
let globe = null, globeAt = 0;

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    // Un seul salon pour tout le monde : reste dans la duree offerte par jour, quel que soit le nombre de convois.
    const salon = env.SALON.get(env.SALON.idFromName('tous'));
    if (path === '/bug') {
      const r = await bug(req, env, salon), from = req.headers.get('Origin');
      if (!SITES.includes(from)) return r;
      const h = new Headers(r.headers); // le formulaire du site doit savoir si le message est parti
      h.set('Access-Control-Allow-Origin', from); h.set('Vary', 'Origin');
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (path === '/autour') return req.method === 'POST' ? salon.fetch(req) : new Response('POST attendu', { status: 405 });
    if (path === '/monde') { // garde 30 s : la page publique ne charge pas le salon
      if (!globe || Date.now() - globeAt > 30000) { globe = await (await salon.fetch('https://salon/monde')).text(); globeAt = Date.now(); }
      return new Response(globe, { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=30' } });
    }
    if (path === '/mqtt') return (req.headers.get('Upgrade') || '').toLowerCase() === 'websocket' ? salon.fetch(req) : new Response('WebSocket attendu', { status: 426 });
    return path === '/' ? new Response('Serveur Convoi') : new Response('Introuvable', { status: 404 });
  }
};
