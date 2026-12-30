// Worker do Colecionador de Livros.
// Serve o site (arquivos estáticos de _site) e cuida de: /api/* (pedidos, cliques e estatísticas; contador "ao vivo",
// hoje desligado no site), /capa (cópia em cache das capas) e /livro.html (prévia de cada livro para redes sociais).
import { DurableObject } from 'cloudflare:workers';
import { N, HOSTS_CAPA, carregar, ehPublica, precoVencido, brl as brlSeo, linkFinal, urlLivro, paginaLivroDados, paginaHub, explorarHTML, ldSite, reescrever, sitemapXML, roboDe, cardHTML, pct } from './seo.js';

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

// Estatísticas: cliques em "Ver oferta" (por oferta e por dia) e histórico de preços.
// O histórico é gravado pelo agendamento (cron) do Worker, lendo o data/ofertas.json publicado.
// Nenhum dado pessoal é gravado.
const LIMITE_CLIQUES_HORA = 60;
const ehRobo = (ua) => !ua || !!roboDe(ua) || /(?<!cu)bot\b|crawl|spider|headless|lighthouse|pagespeed|preview|phantom|puppeteer|playwright/i.test(ua);
const EVENTOS = new Set(['ver_livro', 'ver_grade', 'barra_fixa_vista', 'clique_detalhe', 'troca_edicao', 'aviso_telegram', 'ver_inicio']);
const ORIGENS = new Set(['google', 'bing', 'duckduckgo', 'yahoo', 'ecosia', 'chatgpt', 'perplexity', 'gemini', 'copilot', 'claude', 'instagram', 'facebook', 'whatsapp', 'telegram', 'twitter', 'youtube', 'pinterest', 'tiktok', 'outro-site', 'direto']);
function hojeSP() { return new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); }
export class Estatisticas extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS cliques (id TEXT NOT NULL, dia TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (id, dia))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS precos (id TEXT NOT NULL, dia TEXT NOT NULL, preco REAL NOT NULL, PRIMARY KEY (id, dia))');
    // medição (sem dado pessoal): de onde vêm as visitas e os cliques, e quais robôs leram o site
    this.sql.exec('CREATE TABLE IF NOT EXISTS entradas (dia TEXT NOT NULL, origem TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia, origem))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS cliques_origem (dia TEXT NOT NULL, origem TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia, origem))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS robos (dia TEXT NOT NULL, robo TEXT NOT NULL, tipo TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia, robo, tipo))');
    // arquivo: todo livro que já foi publicado continua com página (mesmo depois que a oferta sai)
    this.sql.exec('CREATE TABLE IF NOT EXISTS livros (id TEXT PRIMARY KEY, slug TEXT NOT NULL, dados TEXT NOT NULL, visto TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS slugs (slug TEXT PRIMARY KEY, id TEXT NOT NULL, visto TEXT NOT NULL)');
    // visitante novo × que voltou (só um sim/não guardado no navegador dele; nada pessoal aqui)
    this.sql.exec('CREATE TABLE IF NOT EXISTS eventos (dia TEXT NOT NULL, nome TEXT NOT NULL, lugar TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia, nome, lugar))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS retornos (dia TEXT NOT NULL, tipo TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia, tipo))');
    // avisos pelo Telegram: quem pediu (id do chat no Telegram), qual livro e o preço de referência (0 = avisar quando voltar)
    this.sql.exec('CREATE TABLE IF NOT EXISTS avisos (chat TEXT NOT NULL, id TEXT NOT NULL, ref REAL NOT NULL, criado TEXT NOT NULL, PRIMARY KEY (chat, id))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS avisos_enviados (dia TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia))');
    this.porIp = new Map();
    this.porIpEntrada = new Map();
    this.porIpEvento = new Map();
  }
  contarEvento(nome, lugar) {
    this.sql.exec('INSERT INTO eventos (dia, nome, lugar, n) VALUES (?, ?, ?, 1) ON CONFLICT(dia, nome, lugar) DO UPDATE SET n = n + 1', hojeSP(), nome, lugar);
  }
  /* avisos que devem sair agora: preço caiu pelo menos 3% (e R$ 1) desde o último aviso, ou o livro voltou a ter oferta */
  avisosParaDisparar(ofertas) {
    const porId = new Map(ofertas.filter((o) => ehPublica(o) && !precoVencido(o)).map((o) => [String(o.id), o]));
    const sair = [];
    for (const a of this.sql.exec('SELECT chat, id, ref FROM avisos').toArray()) {
      const o = porId.get(a.id);
      if (!o) continue;
      const p = Number(o.precoAtual);
      const voltou = !(a.ref > 0);
      if (voltou || (p <= a.ref * 0.97 && a.ref - p >= 1)) {
        sair.push({ chat: a.chat, id: a.id, de: a.ref, por: p, voltou });
        this.sql.exec('UPDATE avisos SET ref = ? WHERE chat = ? AND id = ?', p, a.chat, a.id);
      }
      if (sair.length >= 300) break;
    }
    // livro que saiu das ofertas: o aviso passa a ser "quando voltar"
    for (const a of this.sql.exec('SELECT chat, id FROM avisos WHERE ref > 0').toArray()) if (!porId.has(a.id)) this.sql.exec('UPDATE avisos SET ref = 0 WHERE chat = ? AND id = ?', a.chat, a.id);
    if (sair.length) this.sql.exec('INSERT INTO avisos_enviados (dia, n) VALUES (?, ?) ON CONFLICT(dia) DO UPDATE SET n = n + excluded.n', hojeSP(), sair.length);
    return sair;
  }
  registrarPrecos(ofertas) {
    const dia = hojeSP();
    let n = 0;
    for (const o of ofertas) {
      const id = String(o && o.id || '').slice(0, 80), p = Number(o && o.precoAtual);
      // preço vencido (sem conferência há mais de 48 h) não entra no histórico: ninguém viu esse preço hoje
      if (!id || !(p > 0) || o.expirado || o.exemplo || precoVencido(o)) continue;
      // guarda o menor preço visto no dia
      this.sql.exec('INSERT INTO precos (id, dia, preco) VALUES (?, ?, ?) ON CONFLICT(id, dia) DO UPDATE SET preco = MIN(preco, excluded.preco)', id, dia, p);
      n++;
    }
    for (const o of ofertas) {
      const id = String(o && o.id || '').slice(0, 80);
      if (!id || !o.titulo || o.exemplo) continue;
      const slug = N.slugLivro(o);
      const dados = JSON.stringify({ id, titulo: o.titulo, autor: o.autor || '', editora: o.editora || '', edicao: o.edicao || '', genero: o.genero || '',
        isbn: o.isbn || '', asin: o.asin || '', loja: o.loja || '', link: o.link || '', capaUrl: o.capaUrl || '', precoAtual: o.precoAtual || 0, precoCapa: o.precoCapa || 0, atualizadoEm: o.atualizadoEm || '' });
      this.sql.exec('INSERT INTO livros (id, slug, dados, visto) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET slug = excluded.slug, dados = excluded.dados, visto = excluded.visto', id, slug, dados, dia);
      this.sql.exec('INSERT INTO slugs (slug, id, visto) VALUES (?, ?, ?) ON CONFLICT(slug) DO UPDATE SET id = excluded.id, visto = excluded.visto', slug, id, dia);
    }
    this.sql.exec("DELETE FROM entradas WHERE dia < date('now', '-400 days')");
    this.sql.exec("DELETE FROM cliques_origem WHERE dia < date('now', '-400 days')");
    this.sql.exec("DELETE FROM eventos WHERE dia < date('now', '-400 days')");
    this.sql.exec("DELETE FROM robos WHERE dia < date('now', '-120 days')");
    this.sql.exec("DELETE FROM precos WHERE dia < date('now', '-400 days')");
    this.sql.exec("DELETE FROM cliques WHERE dia < date('now', '-120 days')");
    return n;
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/interno/precos') {
      const ofertas = await request.json();
      const lista = Array.isArray(ofertas) ? ofertas : [];
      const gravados = this.registrarPrecos(lista);
      return Response.json({ gravados, disparar: this.avisosParaDisparar(lista) });
    }
    if (url.pathname === '/interno/aviso') {
      let c = {}; try { c = await request.json(); } catch (e) {}
      const chat = String(c.chat || '').slice(0, 30), id = String(c.id || '').slice(0, 80);
      if (c.acao === 'listar') return Response.json(this.sql.exec('SELECT id, ref FROM avisos WHERE chat = ? ORDER BY criado', chat).toArray());
      if (c.acao === 'parar') { this.sql.exec('DELETE FROM avisos WHERE chat = ?' + (id ? ' AND id = ?' : ''), ...(id ? [chat, id] : [chat])); return Response.json({ ok: true }); }
      if (!chat || !id) return Response.json({ ok: false }, { status: 400 });
      const n = this.sql.exec('SELECT COUNT(*) AS n FROM avisos WHERE chat = ?', chat).toArray()[0].n;
      if (n >= 50) return Response.json({ ok: false, erro: 'limite' });
      this.sql.exec('INSERT INTO avisos (chat, id, ref, criado) VALUES (?, ?, ?, ?) ON CONFLICT(chat, id) DO UPDATE SET ref = excluded.ref', chat, id, Number(c.ref) || 0, new Date().toISOString());
      return Response.json({ ok: true });
    }
    if (url.pathname === '/interno/robo') {
      let c = {}; try { c = await request.json(); } catch (e) {}
      const robo = String(c.robo || '').slice(0, 30), tipo = String(c.tipo || '').slice(0, 20);
      if (robo && tipo) this.sql.exec('INSERT INTO robos (dia, robo, tipo, n) VALUES (?, ?, ?, 1) ON CONFLICT(dia, robo, tipo) DO UPDATE SET n = n + 1', hojeSP(), robo, tipo);
      return Response.json({ ok: true });
    }
    if (url.pathname === '/interno/livro') {
      let id = url.searchParams.get('id') || '';
      const slug = url.searchParams.get('slug') || '';
      if (!id && slug) { const r = this.sql.exec('SELECT id FROM slugs WHERE slug = ?', slug).toArray()[0]; id = r ? r.id : ''; }
      const l = id ? this.sql.exec('SELECT slug, dados, visto FROM livros WHERE id = ?', id).toArray()[0] : null;
      const historico = id ? this.sql.exec('SELECT dia, preco FROM precos WHERE id = ? ORDER BY dia', id).toArray() : [];
      return Response.json({ id, slug: l ? l.slug : '', visto: l ? l.visto : '', dados: l ? JSON.parse(l.dados) : null, historico });
    }
    if (url.pathname === '/interno/arquivo') {
      return Response.json(this.sql.exec("SELECT id, slug, visto FROM livros WHERE visto >= date('now', '-180 days')").toArray());
    }
    // robôs que executam a página (Applebot, Googlebot, navegadores automáticos) não entram na contagem de pessoas
    if (request.method === 'POST' && /^\/api\/(evento|entrada|clique)$/.test(url.pathname) && ehRobo(request.headers.get('user-agent'))) return Response.json({ ok: true, ignorado: true });
    if (url.pathname === '/api/evento' && request.method === 'POST') {
      let c = {}; try { c = await request.json(); } catch (e) {}
      const nome = String(c.nome || ''), lugar = String(c.lugar || '-').toLowerCase().slice(0, 40) || '-';
      if (!EVENTOS.has(nome) || !/^[a-z0-9_-]{1,40}$/.test(lugar)) return Response.json({ ok: false }, { status: 400 });
      const ip = request.headers.get('cf-connecting-ip') || 'x', agora = Date.now();
      const lista = (this.porIpEvento.get(ip) || []).filter((t) => t > agora - 3600000);
      if (lista.length >= 120) return Response.json({ ok: false }, { status: 429 });
      lista.push(agora); this.porIpEvento.set(ip, lista);
      if (this.porIpEvento.size > 5000) this.porIpEvento.clear();
      this.contarEvento(nome, lugar);
      return Response.json({ ok: true });
    }
    if (url.pathname === '/api/entrada' && request.method === 'POST') {
      let c = {}; try { c = await request.json(); } catch (e) {}
      const origem = String(c.origem || '');
      if (!ORIGENS.has(origem)) return Response.json({ ok: false }, { status: 400 });
      const ip = request.headers.get('cf-connecting-ip') || 'x', agora = Date.now();
      const lista = (this.porIpEntrada.get(ip) || []).filter((t) => t > agora - 3600000);
      if (lista.length >= 30) return Response.json({ ok: false }, { status: 429 });
      lista.push(agora); this.porIpEntrada.set(ip, lista);
      if (this.porIpEntrada.size > 5000) this.porIpEntrada.clear();
      this.sql.exec('INSERT INTO entradas (dia, origem, n) VALUES (?, ?, 1) ON CONFLICT(dia, origem) DO UPDATE SET n = n + 1', hojeSP(), origem);
      this.sql.exec('INSERT INTO retornos (dia, tipo, n) VALUES (?, ?, 1) ON CONFLICT(dia, tipo) DO UPDATE SET n = n + 1', hojeSP(), c.volta ? 'retorno' : 'nova');
      return Response.json({ ok: true });
    }
    if (request.method === 'POST') {
      let corpo = {};
      try { corpo = await request.json(); } catch (e) { /* corpo inválido */ }
      const id = String(corpo.id || '').slice(0, 80);
      if (!/^[\w.-]{1,80}$/.test(id)) return Response.json({ ok: false }, { status: 400 });
      const ip = request.headers.get('cf-connecting-ip') || 'x', agora = Date.now();
      const lista = (this.porIp.get(ip) || []).filter((t) => t > agora - 3600000);
      if (lista.length >= LIMITE_CLIQUES_HORA) return Response.json({ ok: false }, { status: 429 });
      lista.push(agora); this.porIp.set(ip, lista);
      if (this.porIp.size > 5000) this.porIp.clear();
      this.sql.exec('INSERT INTO cliques (id, dia, n) VALUES (?, ?, 1) ON CONFLICT(id, dia) DO UPDATE SET n = n + 1', id, hojeSP());
      if (ORIGENS.has(String(corpo.origem || ''))) this.sql.exec('INSERT INTO cliques_origem (dia, origem, n) VALUES (?, ?, 1) ON CONFLICT(dia, origem) DO UPDATE SET n = n + 1', hojeSP(), String(corpo.origem));
      // de onde saiu o clique (card, oferta do dia, página do livro, barra fixa...), com qual selo e com que idade de preço
      const limpo = (v) => { const t = String(v || '').toLowerCase().slice(0, 40); return /^[a-z0-9_-]{1,40}$/.test(t) ? t : ''; };
      if (limpo(corpo.lugar)) this.contarEvento('clique_saida', limpo(corpo.lugar));
      if (limpo(corpo.selo)) this.contarEvento('clique_selo', limpo(corpo.selo));
      if (limpo(corpo.frescor)) this.contarEvento('clique_frescor', limpo(corpo.frescor));
      return Response.json({ ok: true });
    }
    // GET: resumo para o painel (cliques em 7 e 30 dias; menor preço em 30 dias e dias de histórico)
    const dias = (n) => new Date(Date.now() - 3 * 3600000 - n * 86400000).toISOString().slice(0, 10);
    const out = { cliques2: {}, cliques7: {}, cliques30: {}, precos: {} };
    for (const r of this.sql.exec('SELECT id, SUM(n) AS t FROM cliques WHERE dia >= ? GROUP BY id', dias(1)).toArray()) out.cliques2[r.id] = r.t;
    for (const r of this.sql.exec('SELECT id, SUM(n) AS t FROM cliques WHERE dia >= ? GROUP BY id', dias(6)).toArray()) out.cliques7[r.id] = r.t;
    for (const r of this.sql.exec('SELECT id, SUM(n) AS t FROM cliques WHERE dia >= ? GROUP BY id', dias(29)).toArray()) out.cliques30[r.id] = r.t;
    for (const r of this.sql.exec('SELECT id, MIN(preco) AS min30, MAX(preco) AS max30, COUNT(*) AS dias, MIN(dia) AS desde FROM precos WHERE dia >= ? GROUP BY id', dias(29)).toArray()) {
      out.precos[r.id] = { min30: r.min30, max30: r.max30, dias: r.dias, desde: r.desde };
    }
    // medição: últimos 7 e 30 dias
    const somar = (sql, d) => { const o = {}; for (const r of this.sql.exec(sql, d).toArray()) o[r.k] = r.t; return o; };
    out.entradas7 = somar('SELECT origem AS k, SUM(n) AS t FROM entradas WHERE dia >= ? GROUP BY origem', dias(6));
    out.entradas30 = somar('SELECT origem AS k, SUM(n) AS t FROM entradas WHERE dia >= ? GROUP BY origem', dias(29));
    out.cliquesOrigem7 = somar('SELECT origem AS k, SUM(n) AS t FROM cliques_origem WHERE dia >= ? GROUP BY origem', dias(6));
    out.cliquesOrigem30 = somar('SELECT origem AS k, SUM(n) AS t FROM cliques_origem WHERE dia >= ? GROUP BY origem', dias(29));
    out.cliques1 = {};
    for (const r of this.sql.exec('SELECT id, n FROM cliques WHERE dia = ?', hojeSP()).toArray()) out.cliques1[r.id] = r.n;
    out.eventos7 = {}; out.eventos30 = {};
    for (const [k, d] of [['eventos7', dias(6)], ['eventos30', dias(29)]]) {
      for (const r of this.sql.exec('SELECT nome, lugar, SUM(n) AS t FROM eventos WHERE dia >= ? GROUP BY nome, lugar', d).toArray()) (out[k][r.nome] = out[k][r.nome] || {})[r.lugar] = r.t;
    }
    out.retorno7 = somar('SELECT tipo AS k, SUM(n) AS t FROM retornos WHERE dia >= ? GROUP BY tipo', dias(6));
    out.retorno30 = somar('SELECT tipo AS k, SUM(n) AS t FROM retornos WHERE dia >= ? GROUP BY tipo', dias(29));
    out.avisos = { ativos: this.sql.exec('SELECT COUNT(*) AS n FROM avisos').toArray()[0].n, pessoas: this.sql.exec('SELECT COUNT(DISTINCT chat) AS n FROM avisos').toArray()[0].n,
      enviados7: (this.sql.exec('SELECT SUM(n) AS t FROM avisos_enviados WHERE dia >= ?', dias(6)).toArray()[0] || {}).t || 0 };
    out.robos7 = {};
    for (const r of this.sql.exec('SELECT robo, tipo, SUM(n) AS t FROM robos WHERE dia >= ? GROUP BY robo, tipo', dias(6)).toArray()) {
      (out.robos7[r.robo] = out.robos7[r.robo] || {})[r.tipo] = r.t;
    }
    if (url.searchParams.get('id')) {
      out.historico = this.sql.exec('SELECT dia, preco FROM precos WHERE id = ? ORDER BY dia', url.searchParams.get('id')).toArray();
    }
    return Response.json(out);
  }
}

// Capas: guarda no Cloudflare uma cópia das imagens das fontes permitidas (carrega rápido e sem depender da fonte).
// só imagens comuns: SVG pode levar código e rodaria com o endereço do site
const TIPOS_CAPA = /^image\/(jpeg|jpg|png|webp|gif|avif)\b/i;
const SEGURANCA_CAPA = { 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" };
const UM_MES = 30 * 24 * 3600;
async function servirCapa(request, ctx, env) {
  const url = new URL(request.url);
  let alvo;
  try { alvo = new URL(url.searchParams.get('u') || ''); } catch (e) { return new Response('capa inválida', { status: 400 }); }
  // capa guardada no próprio site (img/capas/): entrega o arquivo com CORS, para o gerador de arte do painel conseguir usar
  if (/^(www\.)?colecionadordelivros\.com\.br$/.test(alvo.hostname) || alvo.hostname === url.hostname) {
    if (!/^\/img\/[a-z0-9\/._-]+\.(jpe?g|png|webp)$/i.test(alvo.pathname)) return new Response('fonte não permitida', { status: 400 });
    const a = await env.ASSETS.fetch(new Request(url.origin + alvo.pathname));
    if (!a.ok) return new Response('capa indisponível', { status: 404 });
    return new Response(a.body, { headers: { ...SEGURANCA_CAPA, 'content-type': a.headers.get('content-type') || 'image/jpeg', 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' } });
  }
  if (!/^https?:$/.test(alvo.protocol) || !HOSTS_CAPA.test(alvo.hostname)) return new Response('fonte não permitida', { status: 400 });
  // do GitHub, só as capas do próprio repositório do site
  if (alvo.hostname === 'raw.githubusercontent.com' && !/^\/guilhermerdscorreia\/colecionador-de-historias\//.test(alvo.pathname)) return new Response('fonte não permitida', { status: 400 });
  alvo.protocol = 'https:';
  const cache = caches.default;
  const chave = new Request(url.toString(), { method: 'GET' });
  const guardada = await cache.match(chave);
  if (guardada) return guardada;
  const r = await fetch(alvo.toString(), { redirect: 'follow', cf: { cacheTtl: UM_MES, cacheEverything: true } });
  const tipo = r.headers.get('content-type') || '';
  if (!r.ok || !TIPOS_CAPA.test(tipo)) return new Response('capa indisponível', { status: 404, headers: { 'cache-control': 'public, max-age=3600' } });
  const resp = new Response(r.body, { headers: {
    ...SEGURANCA_CAPA,
    'content-type': tipo,
    'cache-control': 'public, max-age=' + UM_MES + ', immutable',
    'access-control-allow-origin': '*'
  } });
  ctx.waitUntil(cache.put(chave, resp.clone()));
  return resp;
}

// Página de cada livro: o conteúdo é montado no navegador, mas WhatsApp, Telegram e Google leem o HTML antes disso.
// Aqui o Worker já entrega título, descrição e capa daquele livro nas tags de prévia (og:*), sem mudar o resto da página.
const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');

/* ---------- páginas montadas no servidor (SEO) ---------- */
const stats = (env) => env.ESTATISTICAS.get(env.ESTATISTICAS.idFromName('site'));
async function interno(env, caminho) {
  try { const r = await stats(env).fetch(new Request('https://interno' + caminho)); return r.ok ? await r.json() : null; } catch (e) { return null; }
}
async function pagina404(env, origin) {
  const r = await env.ASSETS.fetch(new Request(origin + '/nao-existe-' + Date.now()));
  const h = new Headers(r.headers); h.set('x-robots-tag', 'noindex'); h.set('cache-control', 'public, max-age=300');
  return new Response(r.body, { status: 404, headers: h });
}
const redirecionar = (destino) => new Response(null, { status: 301, headers: { location: destino, 'cache-control': 'public, max-age=3600' } });

// /livro?id=... (endereço antigo, links já compartilhados) -> /livro/<nome>
async function livroPorId(request, env) {
  const url = new URL(request.url), id = url.searchParams.get('id') || '';
  if (!id) return redirecionar(url.origin + '/');
  const ix = await carregar(env, url.origin);
  const o = ix.porId.get(id);
  if (o) return redirecionar(url.origin + urlLivro(ix, o));
  const a = await interno(env, '/interno/livro?id=' + encodeURIComponent(id));
  if (a && a.slug) return redirecionar(url.origin + '/livro/' + a.slug);
  return pagina404(env, url.origin);
}

async function livroPorSlug(request, env, slug) {
  const url = new URL(request.url), origin = url.origin;
  const ix = await carregar(env, origin);
  let o = ix.porSlug.get(slug), arquivado = false, hist = [];
  if (o && ehPublica(o)) {
    const d = await interno(env, '/interno/livro?id=' + encodeURIComponent(o.id));
    hist = (d && d.historico) || [];
  } else {
    // endereço antigo (título corrigido depois) ou livro que saiu das ofertas: a página continua no ar
    const a = await interno(env, '/interno/livro?' + (o ? 'id=' + encodeURIComponent(o.id) : 'slug=' + encodeURIComponent(slug)));
    const id = o ? o.id : (a && a.id);
    if (!id) return pagina404(env, origin);
    const atual = ix.porId.get(id);
    if (atual && ehPublica(atual)) {
      const certo = urlLivro(ix, atual);
      if (certo !== '/livro/' + slug) return redirecionar(origin + certo);
      o = atual;
    } else {
      o = atual || (a && a.dados);
      if (!o) return pagina404(env, origin);
      arquivado = true;
    }
    hist = (a && a.historico) || [];
  }
  const p = paginaLivroDados(ix, o, hist, origin, arquivado);
  const base = await env.ASSETS.fetch(new Request(origin + '/livro'));
  return reescrever(base, {
    titulo: p.titulo, desc: p.desc, canonical: p.canonical, capa: arquivado ? '' : p.capa, lds: p.lds,
    main: 'main#conteudo', corpo: p.corpo, mainAttr: arquivado ? { 'data-arquivo': '1' } : { 'data-ssr': '1' },
    extraHead: '<meta name="cdh-id" content="' + String(o.id).replace(/[^\w.-]/g, '') + '">\n<meta name="cdh-teste" content="titulo-' + p.grupo + '">\n'
  });
}

async function paginaDeHub(request, env, tipo, slug) {
  const url = new URL(request.url), origin = url.origin;
  const ix = await carregar(env, origin);
  const g = ix.hubs[tipo] && ix.hubs[tipo].get(slug);
  if (!g) return pagina404(env, origin);
  const p = paginaHub(ix, tipo, g, origin);
  const base = await env.ASSETS.fetch(new Request(origin + '/hub'));
  return reescrever(base, { titulo: p.titulo, desc: p.desc, canonical: p.canonical, lds: p.lds, main: 'main#conteudo', corpo: p.corpo, noindex: !p.indexar });
}

async function paginaInicio(request, env) {
  const url = new URL(request.url), origin = url.origin;
  const resp = await env.ASSETS.fetch(request);
  if (resp.status !== 200 || !(resp.headers.get('content-type') || '').includes('text/html')) return resp;
  const ix = await carregar(env, origin);
  // a grade "Todas as ofertas" já vem com os livros (o JavaScript do site redesenha por cima, com filtros)
  const melhores = ix.pub.slice().sort((a, b) => pct(b) - pct(a)).slice(0, 60);
  return reescrever(resp, { lds: ldSite(ix.cfg), grade: ['#grade', melhores.map((o) => cardHTML(ix, o, origin)).join('')], antes: ['#site-footer', explorarHTML(ix)] });
}

async function sitemap(request, env) {
  const url = new URL(request.url);
  const ix = await carregar(env, url.origin);
  const r = await interno(env, '/interno/arquivo');
  const arquivo = Array.isArray(r) ? r : [];
  return new Response(sitemapXML(ix, arquivo), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}

/* ---------- avisos pelo Telegram (bot do site) ---------- */
const escTg = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function telegram(env, metodo, corpo) {
  try {
    const r = await fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/' + metodo, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    return await r.json();
  } catch (e) { return null; }
}
// segredo do webhook derivado do token (o mesmo cálculo é feito ao registrar o webhook); ninguém precisa copiar outro segredo
async function segredoWebhook(env) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cdh-webhook:' + env.TELEGRAM_BOT_TOKEN));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}
async function webhookTelegram(request, env) {
  if (!env.TELEGRAM_BOT_TOKEN) return new Response('sem token', { status: 503 });
  if (request.headers.get('x-telegram-bot-api-secret-token') !== await segredoWebhook(env)) return new Response('proibido', { status: 403 });
  let up = {}; try { up = await request.json(); } catch (e) {}
  const m = up.message || {};
  const chat = m.chat && m.chat.type === 'private' ? String(m.chat.id) : '';
  const texto = String(m.text || '').trim();
  if (!chat || !texto) return new Response('ok');
  const origin = new URL(request.url).origin;
  const ix = await carregar(env, origin);
  const responder = (t) => telegram(env, 'sendMessage', { chat_id: chat, parse_mode: 'HTML', text: t, disable_web_page_preview: true });
  const aviso = (corpo) => stats(env).fetch(new Request('https://interno/interno/aviso', { method: 'POST', body: JSON.stringify(Object.assign({ chat }, corpo)) })).then((r) => r.json()).catch(() => null);
  let mm = texto.match(/^\/start\s+a_([\w.-]{3,64})$/);
  if (mm) {
    const id = mm[1];
    let o = ix.porId.get(id);
    if (!o) { const a = await interno(env, '/interno/livro?id=' + encodeURIComponent(id)); o = a && a.dados; }
    if (!o) { await responder('Não achei esse livro. Abra a página dele no site e toque de novo em "Avisar".'); return new Response('ok'); }
    const ativo = ix.porId.get(id) && ehPublica(ix.porId.get(id));
    const r = await aviso({ id, ref: ativo ? o.precoAtual : 0 });
    if (r && r.erro === 'limite') await responder('Você já tem 50 avisos. Mande /avisos para ver e /parar para limpar.');
    else await responder('🔔 Pronto! ' + (ativo
      ? 'Vou te avisar aqui quando <b>' + escTg(o.titulo) + '</b> baixar de ' + brlSeo(o.precoAtual) + '.'
      : 'Vou te avisar aqui quando <b>' + escTg(o.titulo) + '</b> voltar a ficar em oferta.') +
      '\n\n/avisos mostra tudo o que você acompanha · /parar cancela todos');
    return new Response('ok');
  }
  if (/^\/avisos/.test(texto)) {
    const l = (await aviso({ acao: 'listar' })) || [];
    if (!l.length) await responder('Você não acompanha nenhum livro. Na página de um livro do site, toque em "🔔 Avisar quando baixar".');
    else await responder('Você acompanha ' + l.length + ' livro(s):\n\n' + l.map((a) => { const o = ix.porId.get(a.id); return '• ' + escTg(o ? o.titulo : a.id) + (a.ref > 0 ? ' (aviso abaixo de ' + brlSeo(a.ref) + ')' : ' (aviso quando voltar)'); }).join('\n') + '\n\n/parar cancela todos');
    return new Response('ok');
  }
  if (/^\/parar/.test(texto)) {
    await aviso({ acao: 'parar' });
    await responder('Feito: cancelei todos os seus avisos. Para voltar, toque em "🔔 Avisar" na página de um livro.');
    return new Response('ok');
  }
  await responder('Oi! Eu aviso quando um livro do <b>Colecionador de Livros</b> baixar de preço.\n\nNa página de qualquer livro do site (colecionadordelivros.com.br), toque em "🔔 Avisar quando baixar".\n\n/avisos mostra o que você acompanha · /parar cancela todos');
  return new Response('ok');
}

function tipoPagina(p) {
  if (p === '/' || p === '/index.html') return 'inicio';
  if (p.startsWith('/livro')) return 'livro';
  if (/^\/(autor|editora|serie|genero|edicoes)\//.test(p)) return 'hub';
  if (p === '/sitemap.xml' || p === '/sitemap-paginas.xml') return 'sitemap';
  if (p === '/robots.txt') return 'robots';
  if (p.startsWith('/series')) return 'outra';
  return '';
}

// Painel: pede senha (Basic Auth). A senha fica só no Cloudflare, no segredo ADMIN_SENHA do Worker.
function iguais(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}
function pedirSenha(msg) {
  return new Response(msg || 'Painel protegido. Digite a senha.', { status: 401, headers: {
    'www-authenticate': 'Basic realm="Painel do Colecionador de Livros", charset="UTF-8"',
    'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8'
  } });
}
// limite de tentativas de senha erradas por IP (em memória): dificulta quem tenta adivinhar a senha
const ERROS_SENHA = new Map();
const MAX_ERROS = 10, JANELA_ERROS = 15 * 60 * 1000;
const SEGURANCA_PAINEL = {
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff'
};
async function painel(request, env) {
  const senha = env.ADMIN_SENHA;
  if (!senha) {   // ainda sem senha cadastrada: abre como antes (mas a consulta ao ML só com senha)
    if (new URL(request.url).pathname.startsWith('/admin/api/')) return new Response('Cadastre a senha do painel primeiro.', { status: 403 });
    return env.ASSETS.fetch(request);
  }
  const ip = request.headers.get('cf-connecting-ip') || 'x', agora = Date.now();
  const erros = (ERROS_SENHA.get(ip) || []).filter((t) => t > agora - JANELA_ERROS);
  if (erros.length >= MAX_ERROS) return new Response('Muitas tentativas erradas. Tente de novo em 15 minutos.', { status: 429, headers: { 'retry-after': '900', 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' } });
  const auth = request.headers.get('authorization') || '';
  let ok = false;
  if (auth.startsWith('Basic ')) {
    try {
      const txt = new TextDecoder().decode(Uint8Array.from(atob(auth.slice(6)), (c) => c.charCodeAt(0)));
      ok = iguais(txt.slice(txt.indexOf(':') + 1), senha);
    } catch (e) { ok = false; }
  }
  if (!ok) {
    if (auth) { erros.push(agora); ERROS_SENHA.set(ip, erros); if (ERROS_SENHA.size > 5000) ERROS_SENHA.clear(); }
    return pedirSenha();
  }
  if (new URL(request.url).pathname === '/admin/api/ml-livro') return mlLivro(request, env);
  const r = await env.ASSETS.fetch(request);
  const h = new Headers(r.headers);
  for (const k in SEGURANCA_PAINEL) h.set(k, SEGURANCA_PAINEL[k]);
  h.set('cache-control', 'no-store');
  h.set('x-robots-tag', 'noindex, nofollow');
  return new Response(r.body, { status: r.status, headers: h });
}


// Catálogo do Mercado Livre pelo ISBN (só para o painel, atrás da senha). As chaves ficam nos segredos do Worker.
let ML_TOKEN = { valor: '', ate: 0 };
async function tokenMl(env) {
  if (ML_TOKEN.valor && Date.now() < ML_TOKEN.ate) return ML_TOKEN.valor;
  const r = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.ML_CLIENT_ID, client_secret: env.ML_CLIENT_SECRET })
  });
  if (!r.ok) return '';
  const j = await r.json();
  ML_TOKEN = { valor: j.access_token || '', ate: Date.now() + Math.max(60, (j.expires_in || 21600) - 600) * 1000 };
  return ML_TOKEN.valor;
}
// GET no ML com nova tentativa quando ele pede calma (429) ou falha (5xx)
async function mlGet(u, env, passos) {
  let r = null;
  for (let i = 0; i < 3; i++) {
    const token = await tokenMl(env);
    if (!token) { if (passos) passos.push({ token: false }); return null; }
    r = await fetch(u, { headers: { authorization: 'Bearer ' + token, accept: 'application/json', 'user-agent': 'ColecionadorDeLivros/1.0 (+https://colecionadordelivros.com.br)' } });
    if (passos) passos.push({ busca: u.includes('product_identifier') ? 'isbn' : 'texto', status: r.status });
    if (r.status === 401) { ML_TOKEN = { valor: '', ate: 0 }; continue; }
    if (r.status !== 429 && r.status < 500) return r;
    await new Promise((ok) => setTimeout(ok, 800 * (i + 1)));
  }
  return r;
}
async function produtoMl(env, isbn, passos) {
  const urls = [
    'https://api.mercadolibre.com/products/search?status=active&site_id=MLB&product_identifier=' + isbn,
    'https://api.mercadolibre.com/products/search?status=active&site_id=MLB&q=' + isbn
  ];
  let ocupado = false;
  for (const u of urls) {
    const r = await mlGet(u, env, passos);
    if (!r) return { erro: 'token' };
    if (!r.ok) { if (r.status === 429 || r.status >= 500) ocupado = true; if (passos) passos.push({ corpo: (await r.text()).slice(0, 160) }); continue; }
    const d = await r.json();
    const attr = (p, id) => { const a = (p.attributes || []).find((x) => x.id === id); return a ? (a.value_name || '') : ''; };
    // só aceita o produto cujo ISBN (GTIN) bate com o pedido
    const isbn13 = isbn.length === 13 ? isbn : '';
    const p = (d.results || []).find((x) => {
      const g = attr(x, 'GTIN').replace(/[^0-9Xx,]/g, '');
      return g.split(',').some((v) => v && (v === isbn || (isbn13 && v === isbn13) || v.endsWith(isbn.slice(-9, -1))));
    });
    if (passos) passos.push({ resultados: (d.results || []).length, bateu: !!p });
    if (!p) continue;
    const foto = (p.pictures || [])[0];
    return {
      fonte: 'Mercado Livre', produto: p.id, titulo: p.name || '', autor: attr(p, 'AUTHOR'), editora: attr(p, 'PUBLISHER'),
      isbn: (attr(p, 'GTIN').split(',')[0] || isbn).trim(), capa: foto ? (foto.url || '').replace(/^http:/, 'https:') : '',
      formato: attr(p, 'BOOK_COVER') || attr(p, 'COVER_TYPE') || '', link: 'https://www.mercadolivre.com.br/p/' + p.id
    };
  }
  return { erro: ocupado ? 'ocupado' : 'nao-achou' };
}
async function mlLivro(request, env) {
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  if (!env.ML_CLIENT_ID || !env.ML_CLIENT_SECRET) return json({ erro: 'sem-chaves' }, 503);
  const isbn = (new URL(request.url).searchParams.get('isbn') || '').replace(/[^0-9Xx]/g, '');
  if (isbn.length !== 10 && isbn.length !== 13) return json({ erro: 'isbn' }, 400);
  // resposta guardada por 30 dias: o catálogo quase não muda e assim o ML não é chamado de novo à toa
  const chave = new Request('https://cache.colecionadordelivros.interno/ml-livro/' + isbn);
  const guardado = await caches.default.match(chave);
  if (guardado) return json(await guardado.json());
  const r = await produtoMl(env, isbn);
  if (r.erro === 'token') return json(r, 502);
  if (r.erro === 'ocupado') return json(r, 429);
  if (r.erro) return json(r, 404);
  await caches.default.put(chave, new Response(JSON.stringify(r), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=2592000' } }));
  return json(r);
}
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/admin' || url.pathname === '/admin.html' || url.pathname.startsWith('/admin/')) return painel(request, env);
    if (url.pathname === '/capa') return servirCapa(request, ctx, env);
    // "Minha coleção" saiu do site e /hub é só o molde dos hubs: quem chegar por um link antigo vai para o início
    if (/^\/(colecao|hub)(\.html)?$/.test(url.pathname)) return Response.redirect(url.origin + '/', 301);
    // robôs (Google, Bing, IAs): conta quem leu cada tipo de página, sem guardar nada pessoal
    const tipoPag = tipoPagina(url.pathname);
    const robo = tipoPag ? roboDe(request.headers.get('user-agent')) : '';
    if (robo) ctx.waitUntil(stats(env).fetch(new Request('https://interno/interno/robo', { method: 'POST', body: JSON.stringify({ robo, tipo: tipoPag }) })).catch(() => {}));
    if (url.pathname === '/api/telegram' && request.method === 'POST') return webhookTelegram(request, env);
    try {
      if (url.pathname === '/' || url.pathname === '/index.html') return await paginaInicio(request, env);
      if (url.pathname === '/livro.html' || url.pathname === '/livro') return await livroPorId(request, env);
      let m = url.pathname.match(/^\/livro\/([a-z0-9-]{1,140})\/?$/);
      if (m) return await livroPorSlug(request, env, m[1]);
      m = url.pathname.match(/^\/(autor|editora|serie|genero|edicoes)\/([a-z0-9-]{1,140})\/?$/);
      if (m) return await paginaDeHub(request, env, m[1], m[2]);
      if (url.pathname === '/sitemap.xml' || url.pathname === '/sitemap-paginas.xml') return await sitemap(request, env);
      if ((url.pathname === '/series' || url.pathname === '/series.html') && url.searchParams.get('s')) {
        return redirecionar(url.origin + '/serie/' + N.slugify(url.searchParams.get('s')));
      }
    } catch (e) {
      if (url.searchParams.get('diag') === 'seo') return new Response(String(e && e.stack || e), { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      // qualquer falha aqui: entrega a página normal (o site nunca fica fora do ar por causa do SEO)
      if (url.pathname.startsWith('/livro/') || /^\/(autor|editora|serie|genero|edicoes)\//.test(url.pathname)) return env.ASSETS.fetch(new Request(url.origin + '/'));
      return env.ASSETS.fetch(request);
    }
    if (url.pathname === '/api/ao-vivo') {
      if (request.method !== 'GET' && request.method !== 'POST') return new Response(null, { status: 405 });
      const stub = env.PRESENCA.get(env.PRESENCA.idFromName('site'));
      return stub.fetch(request);
    }
    if (url.pathname === '/api/clique' || url.pathname === '/api/estatisticas' || url.pathname === '/api/entrada' || url.pathname === '/api/evento') {
      if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
      if ((url.pathname === '/api/clique' || url.pathname === '/api/entrada' || url.pathname === '/api/evento') && request.method !== 'POST') return new Response(null, { status: 405, headers: CORS });
      if (url.pathname === '/api/estatisticas' && request.method !== 'GET') return new Response(null, { status: 405, headers: CORS });
      const stub = env.ESTATISTICAS.get(env.ESTATISTICAS.idFromName('site'));
      const r = await stub.fetch(request);
      const h = new Headers(r.headers);
      for (const k in CORS) h.set(k, CORS[k]);
      h.set('cache-control', 'no-store');
      return new Response(r.body, { status: r.status, headers: h });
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
  },

  // a cada 6 horas: guarda o preço atual de cada oferta publicada (histórico de preços)
  async scheduled(evento, env, ctx) {
    const r = await env.ASSETS.fetch(new Request('https://colecionadordelivros.com.br/data/ofertas.json'));
    if (!r.ok) return;
    const ofertas = await r.json();
    const stub = env.ESTATISTICAS.get(env.ESTATISTICAS.idFromName('site'));
    const resp = await stub.fetch(new Request('https://interno/interno/precos', { method: 'POST', body: JSON.stringify(ofertas) }));
    let d = {}; try { d = await resp.json(); } catch (e) {}
    if (env.TELEGRAM_BOT_TOKEN && Array.isArray(d.disparar) && d.disparar.length) {
      const ix = await carregar(env, 'https://colecionadordelivros.com.br');
      for (const a of d.disparar) {
        const o = ix.porId.get(a.id); if (!o) continue;
        const url = 'https://colecionadordelivros.com.br' + urlLivro(ix, o);
        const texto = a.voltou
          ? '🔔 <b>' + escTg(o.titulo) + '</b> voltou a ficar em oferta: <b>' + brlSeo(o.precoAtual) + '</b> na ' + escTg(o.loja) + '.'
          : '🔔 <b>' + escTg(o.titulo) + '</b> baixou: de ' + brlSeo(a.de) + ' para <b>' + brlSeo(o.precoAtual) + '</b> na ' + escTg(o.loja) + '.';
        await telegram(env, 'sendMessage', { chat_id: a.chat, parse_mode: 'HTML', text: texto + '\n\nVer oferta: ' + url + '\n\nPara parar os avisos: /parar', disable_web_page_preview: false });
        await new Promise((ok) => setTimeout(ok, 60));
      }
    }
  }
};
