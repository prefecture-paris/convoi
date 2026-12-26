// Serveur Convoi : relie les voitures (MQTT 3.1.1 minimal sur WebSocket) et transmet les rapports de bug a Discord.
// Les messages arrivent deja chiffres par les telephones : rien n'est lisible ni enregistre ici.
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

export class Salon extends DurableObject {
  rate = new Map();

  async fetch(req) {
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
      embeds: [{ title: 'Nouveau rapport', color: 0xff7a45, description: (say || '(sans message)') + '\n```\n' + info + '\n```', timestamp: new Date().toISOString() }]
    })
  });
  return r.ok ? new Response('ok') : new Response('Discord a refuse', { status: 502 });
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    // Un seul salon pour tout le monde : reste dans la duree offerte par jour, quel que soit le nombre de convois.
    const salon = env.SALON.get(env.SALON.idFromName('tous'));
    if (path === '/bug') return bug(req, env, salon);
    if (path === '/mqtt') return (req.headers.get('Upgrade') || '').toLowerCase() === 'websocket' ? salon.fetch(req) : new Response('WebSocket attendu', { status: 426 });
    return path === '/' ? new Response('Serveur Convoi') : new Response('Introuvable', { status: 404 });
  }
};
