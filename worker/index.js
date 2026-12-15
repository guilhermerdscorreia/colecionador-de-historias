// Worker do Colecionador de Livros.
// Serve o site (arquivos estáticos de _site) e responde só a /api/ao-vivo: contador de visitantes ativos.
// Cada aba aberta do site manda um "estou aqui" a cada 60 s; conta quem mandou nos últimos 150 s.
// Nada é gravado em disco e nenhum dado pessoal é guardado: só um código aleatório da aba, esquecido em minutos.
import { DurableObject } from 'cloudflare:workers';

const JANELA_MS = 150 * 1000;

export class Presenca extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.vistos = new Map(); // código da aba -> último sinal (ms)
  }

  contar() {
    const limite = Date.now() - JANELA_MS;
    for (const [id, t] of this.vistos) if (t < limite) this.vistos.delete(id);
    return this.vistos.size;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const id = (url.searchParams.get('id') || '').slice(0, 40);
    if (request.method === 'POST' && /^[a-z0-9]{8,40}$/i.test(id)) {
      if (this.vistos.size < 50000 || this.vistos.has(id)) this.vistos.set(id, Date.now());
    }
    return Response.json({ ativos: this.contar() }, { headers: { 'cache-control': 'no-store' } });
  }
}

// Pedidos de livros ("Não achou? Peça um livro"). Guarda só o texto pedido e quantas vezes foi pedido.
// Nada de nome, e-mail ou IP é gravado (o IP só é usado em memória para limitar abusos).
const LIMITE_HORA = 6;
function chaveDe(t) {
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);
}
export class Pedidos extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS pedidos (chave TEXT PRIMARY KEY, texto TEXT NOT NULL, vezes INTEGER NOT NULL, primeiro INTEGER NOT NULL, ultimo INTEGER NOT NULL)');
    this.porIp = new Map(); // ip -> [instantes] (só em memória)
  }
  async fetch(request) {
    if (request.method === 'POST') {
      let corpo = {};
      try { corpo = await request.json(); } catch (e) { /* corpo inválido */ }
      const texto = String(corpo.texto || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      const chave = chaveDe(texto);
      if (chave.length < 3) return Response.json({ ok: false, erro: 'Escreva o título do livro (e o autor, se souber).' }, { status: 400 });
      const ip = request.headers.get('cf-connecting-ip') || 'x';
      const agora = Date.now();
      const lista = (this.porIp.get(ip) || []).filter((t) => t > agora - 3600000);
      if (lista.length >= LIMITE_HORA) return Response.json({ ok: false, erro: 'Muitos pedidos em pouco tempo. Tente de novo mais tarde.' }, { status: 429 });
      lista.push(agora); this.porIp.set(ip, lista);
      if (this.porIp.size > 5000) this.porIp.clear();
      this.sql.exec('INSERT INTO pedidos (chave, texto, vezes, primeiro, ultimo) VALUES (?, ?, 1, ?, ?) ON CONFLICT(chave) DO UPDATE SET vezes = vezes + 1, ultimo = excluded.ultimo', chave, texto, agora, agora);
      this.sql.exec('DELETE FROM pedidos WHERE chave IN (SELECT chave FROM pedidos ORDER BY ultimo DESC LIMIT -1 OFFSET 2000)');
      return Response.json({ ok: true });
    }
    const itens = this.sql.exec('SELECT texto, vezes, primeiro, ultimo FROM pedidos ORDER BY ultimo DESC LIMIT 300').toArray();
    return Response.json({ pedidos: itens });
  }
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ao-vivo') {
      if (request.method !== 'GET' && request.method !== 'POST') return new Response(null, { status: 405 });
      const stub = env.PRESENCA.get(env.PRESENCA.idFromName('site'));
      return stub.fetch(request);
    }
    if (url.pathname === '/api/pedidos') {
      if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
      if (request.method !== 'GET' && request.method !== 'POST') return new Response(null, { status: 405, headers: CORS });
      const stub = env.PEDIDOS.get(env.PEDIDOS.idFromName('site'));
      const r = await stub.fetch(request);
      const h = new Headers(r.headers);
      for (const k in CORS) h.set(k, CORS[k]);
      h.set('cache-control', 'no-store');
      return new Response(r.body, { status: r.status, headers: h });
    }
    return env.ASSETS.fetch(request);
  }
};
