// SEO: páginas montadas no servidor (o texto chega pronto, sem depender de JavaScript).
// Google, Bing e os robôs de IA (ChatGPT, Claude, Perplexity) leem o mesmo que o visitante vê.
// As regras de título, série, edição e endereço vêm de js/nucleo.js, a mesma fonte usada pelo site.
import '../js/nucleo.js';

export const N = globalThis.CDHNucleo;
export const DOMINIO = 'https://colecionadordelivros.com.br';
export const HOSTS_CAPA = /^(covers\.openlibrary\.org|archive\.org|[a-z0-9-]+\.us\.archive\.org|books\.google\.com|books\.googleusercontent\.com|http2\.mlstatic\.com|down-[a-z0-9-]+\.img\.susercontent\.com|raw\.githubusercontent\.com)$/;
const DIAS_SEM_CONFERIR = 30;
// hub indexável só com livros suficientes (abaixo disso a página existe, mas fica fora do Google)
export const MINIMO = { autor: 3, editora: 5, serie: 2, genero: 3, edicoes: 2 };

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
export const pct = (o) => (o.precoCapa > o.precoAtual && o.precoCapa > 0 ? Math.round((1 - o.precoAtual / o.precoCapa) * 100) : 0);
export const dataBR = (iso) => { const d = String(iso || '').slice(0, 10).split('-'); return d.length === 3 ? d[2] + '/' + d[1] + '/' + d[0] : ''; };
export const hojeSP = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const ldJSON = (obj) => '<script type="application/ld+json">' + JSON.stringify(obj).replace(/</g, '\\u003c') + '</script>';

/* preço conferido há mais de 48 h não é mostrado (mesmo prazo de js/common.js) */
export const HORAS_VALIDADE = 48;
export function precoVencido(o) {
  const t = Date.parse((o && o.atualizadoEm) || '');
  return !isFinite(t) || Date.now() - t > HORAS_VALIDADE * 36e5;
}
const horaSP = (iso) => { const d = new Date(Date.parse(iso) - 3 * 36e5); return d.getUTCHours() + 'h' + String(d.getUTCMinutes()).padStart(2, '0'); };
/* "conferido hoje às 13h44" no horário de Brasília (o navegador troca por "há X min" e atualiza sozinho) */
export function quandoTexto(iso) {
  if (!iso || !isFinite(Date.parse(iso))) return '';
  const dia = new Date(Date.parse(iso) - 3 * 36e5).toISOString().slice(0, 10), hoje = hojeSP();
  const ontem = new Date(Date.now() - 27 * 36e5).toISOString().slice(0, 10);
  return 'conferido ' + (dia === hoje ? 'hoje às ' : dia === ontem ? 'ontem às ' : 'em ' + dataBR(iso) + ' às ') + horaSP(iso);
}
const quandoSpan = (o) => '<span class="quando" data-quando-curto="' + esc(o.atualizadoEm || '') + '">' + esc(quandoTexto(o.atualizadoEm).replace(/^conferido /, '')) + '</span>';
const botaoLoja = (o, curto) => precoVencido(o) ? 'Ver preço atual na ' + esc(o.loja || 'loja') + ' ↗'
  : o.preVenda ? 'Reservar por ' + brl(o.precoAtual) + ' na ' + esc(o.loja || 'loja') + ' ↗'
  : curto ? 'Ver na ' + esc(o.loja || 'loja') + ' ↗' : 'Comprar por ' + brl(o.precoAtual) + ' na ' + esc(o.loja || 'loja') + ' ↗';
const avisoLoja = (o) => '<p class="aviso-loja">Preço na ' + esc(o.loja || 'loja') + ' conferido <span data-quando-curto="' + esc(o.atualizadoEm || '') + '">' + esc(quandoTexto(o.atualizadoEm).replace(/^conferido /, '')) + '</span>. Preços e disponibilidade poderão sofrer alterações.</p>';

export function ehPublica(o) {
  if (!o || o.expirado || o.exemplo || !(o.precoAtual > 0)) return false;
  if (o.monitorar || !o.atualizadoEm) return true;
  const t = Date.parse(o.atualizadoEm);
  return !isFinite(t) || Date.now() - t <= DIAS_SEM_CONFERIR * 864e5;
}

/* link da loja com a tag de afiliado (igual ao linkFinal do site, para o clique ser contado igual) */
export function linkFinal(o, cfg) {
  let u = o.link && !/\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(o.link) ? o.link : '';
  if (!u) {
    const termo = encodeURIComponent(o.isbn || o.titulo);
    if (o.loja === 'Mercado Livre') u = 'https://lista.mercadolivre.com.br/' + encodeURIComponent(String(o.isbn || o.titulo).replace(/\s+/g, '-'));
    else if (o.loja === 'Shopee') u = 'https://shopee.com.br/search?keyword=' + termo;
    else if (o.asin) u = 'https://www.amazon.com.br/dp/' + encodeURIComponent(o.asin);
    else u = 'https://www.amazon.com.br/s?k=' + termo;
  }
  try {
    const url = new URL(u);
    if (o.loja === 'Amazon' && cfg.tagAmazon && /amazon\.com\.br$/i.test(url.hostname)) { url.searchParams.set('tag', cfg.tagAmazon); return url.toString(); }
    if (o.loja === 'Mercado Livre' && cfg.mlMattTool && /mercadolivre\.com\.br$/i.test(url.hostname)) {
      url.searchParams.set('matt_tool', cfg.mlMattTool);
      if (cfg.mlMattWord) url.searchParams.set('matt_word', cfg.mlMattWord);
      return url.toString();
    }
  } catch (e) { /* mantém u */ }
  return u;
}

/* capa servida pelo próprio site (cópia no Cloudflare); nas listas, a versão leve do Mercado Livre */
export function capaSrc(o, origin, leve) {
  if (!o.capaUrl) return '';
  try {
    const h = new URL(o.capaUrl, origin);
    if (h.hostname === new URL(origin).hostname) return h.href;
    if (!HOSTS_CAPA.test(h.hostname)) return '';
    let u = o.capaUrl;
    const ml = u.match(/^(https?:\/\/http2\.mlstatic\.com\/)D_(?:NQ_)?(?:NP_)?(?:2X_)?(\d+-ML[A-Z]\d+_\d+)-[A-Z]\.(webp|jpe?g|png)$/);
    if (ml) u = leve ? ml[1] + 'D_NQ_NP_' + ml[2] + '-O.webp' : ml[1] + 'D_NQ_NP_2X_' + ml[2] + '-F.webp';
    return origin + '/capa?u=' + encodeURIComponent(u);
  } catch (e) { return ''; }
}

function nomeEditora(nomes) {
  const limpo = (n) => String(n).replace(/\s*(ltda\.?|eireli|s\/a|s\.a\.)\s*$/i, '').replace(/\s+e\s+(distribuidora|produtora).*$/i, '').trim();
  const conta = new Map();
  for (const n of nomes.map(limpo).filter(Boolean)) conta.set(n, (conta.get(n) || 0) + 1);
  return [...conta.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).map((x) => x[0])[0] || '';
}

/* ---------- dados: ofertas, configuração e textos dos hubs (guardados 60 s por instância) ---------- */
let CACHE = { t: 0, val: null };
export async function carregar(env, origin) {
  if (CACHE.val && Date.now() - CACHE.t < 60000) return CACHE.val;
  const pegar = async (p) => { try { const r = await env.ASSETS.fetch(new Request(origin + p)); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const [ofertas, cfg, textos] = await Promise.all([pegar('/data/ofertas.json'), pegar('/data/config.json'), pegar('/data/hubs.json')]);
  const val = indexar(Array.isArray(ofertas) ? ofertas : [], cfg || {}, textos || {});
  CACHE = { t: Date.now(), val };
  return val;
}

function indexar(todas, cfg, textos) {
  const pub = todas.filter(ehPublica);
  const porSlug = new Map(), slugDe = new Map(), porId = new Map();
  // a mesma edição cadastrada duas vezes cai no mesmo endereço: vale a oferta pública mais barata
  const ordem = todas.slice().sort((a, b) => (ehPublica(b) - ehPublica(a)) || (a.precoAtual - b.precoAtual));
  for (const o of ordem) {
    const s = N.slugLivro(o);
    slugDe.set(o.id, s); porId.set(o.id, o);
    if (!porSlug.has(s)) porSlug.set(s, o);
  }
  const agrupar = (chave) => {
    const m = new Map();
    for (const o of pub) {
      const k = chave(o);
      if (!k || !k.slug) continue;
      const g = m.get(k.slug) || { slug: k.slug, nomes: [], livros: [] };
      g.nomes.push(k.nome); g.livros.push(o); m.set(k.slug, g);
    }
    for (const g of m.values()) {
      g.livros.sort((a, b) => pct(b) - pct(a) || a.precoAtual - b.precoAtual);
      g.nome = g.nomes[0];
    }
    return m;
  };
  const autor = agrupar((o) => { const n = String(o.autor || '').split(',')[0].trim(); return n && { slug: N.slugify(n), nome: n }; });
  const editora = agrupar((o) => o.editora && { slug: N.slugEditora(o.editora), nome: o.editora });
  for (const g of editora.values()) g.nome = nomeEditora(g.nomes);
  const serie = agrupar((o) => { const s = N.serieDe(o); return s && { slug: N.slugify(s), nome: s }; });
  const genero = agrupar((o) => o.genero && { slug: N.slugify(o.genero), nome: o.genero });
  // mesma obra em edições diferentes (ISBN diferente)
  const porObra = agrupar((o) => { const k = N.chaveObra(o); return k && { slug: k, nome: N.tituloPrincipal(o) }; });
  const edicoes = new Map(), obraDe = new Map();
  for (const g of porObra.values()) {
    if (new Set(g.livros.map((x) => x.isbn || x.id)).size < 2) continue;
    const s = N.slugObra(g.livros[0]);
    g.livros.sort((a, b) => a.precoAtual - b.precoAtual);
    edicoes.set(s, { slug: s, nome: g.nome, autor: String(g.livros[0].autor || '').split(',')[0], livros: g.livros });
    for (const x of g.livros) obraDe.set(x.id, s);
  }
  return { todas, pub, cfg, textos, porSlug, slugDe, porId, obraDe, hubs: { autor, editora, serie, genero, edicoes } };
}

export function urlLivro(ix, o) { return '/livro/' + (ix.slugDe.get(o.id) || N.slugLivro(o)); }
export function hubDe(ix, tipo, o) {
  let slug = '';
  if (tipo === 'autor') slug = N.slugify(String(o.autor || '').split(',')[0]);
  if (tipo === 'editora') slug = o.editora ? N.slugEditora(o.editora) : '';
  if (tipo === 'serie') slug = N.slugify(N.serieDe(o));
  if (tipo === 'genero') slug = N.slugify(o.genero || '');
  if (tipo === 'edicoes') slug = ix.obraDe.get(o.id) || '';
  return slug ? ix.hubs[tipo].get(slug) || null : null;
}
export const indexavel = (tipo, g) => !!g && g.livros.length >= MINIMO[tipo];

/* ---------- pedaços de HTML ---------- */
export function cardHTML(ix, o, origin) {
  const href = urlLivro(ix, o), p = pct(o), c = capaSrc(o, origin, true);
  const capa = c
    ? '<img class="capa-img" src="' + esc(c) + '" alt="Capa de ' + esc(o.titulo) + '" loading="lazy" width="200" height="300" onerror="this.style.visibility=\'hidden\'">'
    : '<div class="capa-gen" role="img" aria-label="Capa de ' + esc(o.titulo) + '"><span class="capa-gen-topo">' + esc(o.genero || 'Livro') + '</span>' +
      '<span class="capa-gen-rotulo"><strong class="capa-gen-titulo">' + esc(o.titulo) + '</strong><span class="capa-gen-autor">' + esc(o.autor) + '</span></span></div>';
  const venc = precoVencido(o);
  return '<article class="card' + (venc ? ' card-vencido' : '') + '"><a class="card-capa" href="' + href + '">' + capa + (p > 0 && !venc ? '<span class="fita">-' + p + '%</span>' : '') + '</a>' +
    '<div class="card-corpo">' + (o.edicao ? '<span class="selo-edicao">' + esc(o.edicao) + '</span>' : '') +
    '<h3 class="card-titulo"><a href="' + href + '">' + esc(o.titulo) + '</a></h3>' +
    '<p class="card-autor">' + esc(o.autor) + '</p>' +
    (venc ? '<p class="preco-vencido">Preço a conferir na loja</p>'
      : '<div class="preco-linha"><strong class="preco">' + brl(o.precoAtual) + '</strong>' + (o.precoCapa > o.precoAtual ? '<s class="preco-velho">' + brl(o.precoCapa) + '</s>' : '') + '</div>' +
        '<p class="card-meta">' + esc(o.loja || '') + ' · ' + quandoSpan(o) + '</p>') +
    '<div class="card-acoes"><a class="btn ' + (venc ? 'btn-claro' : 'btn-verde') + '" href="' + esc(linkFinal(o, ix.cfg)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' + botaoLoja(o, true) + '</a></div>' +
    '</div></article>';
}

function migalha(itens) {
  return '<nav class="migalha" aria-label="Você está em">' + itens.map((x) => (x[1] ? '<a href="' + x[1] + '">' + esc(x[0]) + '</a>' : esc(x[0]))).join(' › ') + '</nav>';
}
function ldMigalha(itens) {
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: itens.map((x, i) => Object.assign({ '@type': 'ListItem', position: i + 1, name: x[0] }, x[1] ? { item: DOMINIO + x[1] } : {})) };
}

/* frase de resposta direta: o que a busca quer saber, com número, data e fonte */
export function frasePreco(o, hist) {
  if (precoVencido(o)) return 'O preço deste livro não foi conferido nas últimas 48 horas. Veja o preço de hoje direto na ' + (o.loja || 'loja') + '; assim que conferirmos de novo, ele volta a aparecer aqui.';
  const ed = o.editora ? 'a edição ' + (o.edicao ? o.edicao.toLowerCase() + ' ' : '') + 'da ' + nomeEditora([o.editora]) : 'o livro';
  const p = pct(o);
  let t = (p > 0 ? 'Sim. ' : '') + 'Na conferência de ' + dataBR(o.atualizadoEm || hojeSP()) + ' às ' + horaSP(o.atualizadoEm) + ', ' + ed + ' sai por ' + brl(o.precoAtual) + ' na ' + (o.loja || 'loja') +
    (p > 0 ? ', ' + p + '% abaixo do preço de capa (' + brl(o.precoCapa) + ').' : '.');
  const h = (hist || []).filter((x) => x.preco > 0);
  if (h.length >= 7) {
    const min = Math.min(...h.map((x) => x.preco)), dMin = h.find((x) => x.preco === min).dia;
    t += o.precoAtual <= min + 0.005
      ? ' É o menor preço registrado pelo site desde ' + dataBR(h[0].dia) + '.'
      : ' O menor preço registrado desde ' + dataBR(h[0].dia) + ' foi ' + brl(min) + ', em ' + dataBR(dMin) + '.';
  }
  return t;
}

function linksHubs(ix, o) {
  const l = [];
  const a = hubDe(ix, 'autor', o), s = hubDe(ix, 'serie', o), e = hubDe(ix, 'editora', o), g = hubDe(ix, 'genero', o), ed = hubDe(ix, 'edicoes', o);
  if (ed) l.push('<a href="/edicoes/' + ed.slug + '">Compare as ' + ed.livros.length + ' edições de ' + esc(ed.nome) + '</a>');
  if (a) l.push('<a href="/autor/' + a.slug + '">' + (a.livros.length > 1 ? a.livros.length + ' livros de ' : 'Livros de ') + esc(a.nome) + ' em oferta</a>');
  if (s && s.livros.length > 1) l.push('<a href="/serie/' + s.slug + '">Série ' + esc(s.nome) + ': ' + s.livros.length + ' volumes em oferta</a>');
  if (e && e.livros.length > 1) l.push('<a href="/editora/' + e.slug + '">Ofertas da ' + esc(e.nome) + '</a>');
  if (g) l.push('<a href="/genero/' + g.slug + '">Mais ofertas de ' + esc(g.nome.toLowerCase()) + '</a>');
  return l.length ? '<ul class="ssr-links">' + l.map((x) => '<li>' + x + '</li>').join('') + '</ul>' : '';
}

/* ---------- página de livro ---------- */
export function grupoTeste(id) { let n = 0; for (const c of String(id)) n += c.charCodeAt(0); return n % 2 ? 'b' : 'a'; }

export function paginaLivroDados(ix, o, hist, origin, arquivado) {
  const ed = o.edicao ? ' (' + o.edicao + ')' : '';
  const url = urlLivro(ix, o), urlAbs = DOMINIO + url;
  const grupo = grupoTeste(o.id);
  const ativo = !arquivado;
  const venc = ativo && precoVencido(o);
  // teste de título (hipótese H4): metade dos livros com o título focado em "promoção + preço + histórico"
  const titulo = !ativo
    ? o.titulo + ed + ': preço e histórico · Colecionador de Livros'
    : grupo === 'b' && !venc
      ? o.titulo + ed + ' em promoção: ' + brl(o.precoAtual) + ' e histórico de preço'
      : o.titulo + (o.autor ? ' — ' + o.autor : '') + ' · Colecionador de Livros';
  const desc = venc
    ? (o.edicao ? o.edicao + ' de ' : '') + o.titulo + (o.autor ? ', de ' + o.autor : '') + '. Histórico de preço e outras edições no Colecionador de Livros.'
    : ativo
    ? 'Por ' + brl(o.precoAtual) + (o.precoCapa > o.precoAtual ? ' (preço de capa ' + brl(o.precoCapa) + ', -' + pct(o) + '%)' : '') + ' na ' + (o.loja || 'loja') +
      '. ' + (o.edicao ? o.edicao + ', ' : '') + (o.editora ? nomeEditora([o.editora]) + '. ' : '') + 'Histórico de preço e outras edições no Colecionador de Livros.'
    : 'Sem oferta boa agora. Veja o último preço registrado, o histórico e outras edições de ' + o.titulo + ' no Colecionador de Livros.';
  const capa = capaSrc(o, origin, false);
  const g = hubDe(ix, 'genero', o);
  const trilha = [['Início', '/'], g ? [g.nome, '/genero/' + g.slug] : ['Ofertas', '/#ofertas'], [o.titulo, '']];
  const lds = [ldMigalha(trilha)];
  if (ativo && !venc) {
    const isbn13 = String(o.isbn || '').replace(/[^0-9]/g, '');
    const ld = { '@context': 'https://schema.org', '@type': 'Product', name: o.titulo + ed, description: desc, category: 'Livros' + (o.genero ? ' > ' + o.genero : ''), url: urlAbs };
    if (capa) ld.image = [capa];
    if (o.editora || o.autor) ld.brand = { '@type': 'Brand', name: o.editora || o.autor };
    if (isbn13.length === 13) { ld.gtin13 = isbn13; ld.isbn = isbn13; }
    // o site compara ofertas, não vende: AggregateOffer (trecho de produto), não Offer (que o Google trata como "listagem do comerciante" e pede frete e devolução)
    const preco = Number(o.precoAtual).toFixed(2);
    ld.offers = {
      '@type': 'AggregateOffer', lowPrice: preco, highPrice: preco, offerCount: 1, priceCurrency: 'BRL',
      availability: o.preVenda ? 'https://schema.org/PreOrder' : 'https://schema.org/InStock', url: urlAbs
    };
    lds.unshift(ld);
  }
  const h = (hist || []).filter((x) => x.preco > 0);
  const ficha = '<dl class="ficha">' + (o.autor ? '<dt>Autor</dt><dd>' + esc(o.autor) + '</dd>' : '') + (o.editora ? '<dt>Editora</dt><dd>' + esc(o.editora) + '</dd>' : '') +
    (o.edicao ? '<dt>Edição</dt><dd>' + esc(o.edicao) + '</dd>' : '') + (o.genero ? '<dt>Gênero</dt><dd>' + esc(o.genero) + '</dd>' : '') + (o.isbn ? '<dt>ISBN</dt><dd>' + esc(o.isbn) + '</dd>' : '') + '</dl>';
  const autorHub = hubDe(ix, 'autor', o);
  const autorHTML = o.autor ? (autorHub ? '<a href="/autor/' + autorHub.slug + '">' + esc(o.autor) + '</a>' : esc(o.autor)) : '';
  const bot = String(ix.cfg.telegramBot || '').replace(/^@/, '');
  const avisoBtn = (txt) => bot ? '<a class="btn btn-claro btn-aviso" href="https://t.me/' + esc(bot) + '?start=a_' + esc(o.id) + '" target="_blank" rel="noopener">' + txt + '</a>' : '';
  const capaHTML = capa ? '<img class="capa-img" src="' + esc(capa) + '" alt="Capa de ' + esc(o.titulo) + '" width="400" height="600">' : '';
  let principal;
  if (ativo) {
    const p = pct(o);
    principal = '<section class="livro"><div class="livro-capa">' + capaHTML + '</div><div class="livro-info">' +
      '<div class="livro-cabeca"><span class="livro-genero">' + esc(o.genero) + '</span>' + (o.edicao ? '<span class="selo-edicao">' + esc(o.edicao) + '</span>' : '') +
      '<h1>' + esc(o.titulo) + '</h1>' + (autorHTML ? '<p class="livro-autor">por ' + autorHTML + '</p>' : '') + '</div>' +
      (venc
        ? '<div class="caixa-preco" data-lugar="livro"><p class="preco-vencido">O preço deste livro não foi conferido nas últimas 48 horas.</p>' +
          '<a class="btn btn-verde btn-loja" href="' + esc(linkFinal(o, ix.cfg)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' + botaoLoja(o) + '</a>'
        : '<div class="caixa-preco" data-lugar="livro"><div class="preco-linha"><strong class="preco">' + brl(o.precoAtual) + '</strong>' +
          (o.precoCapa > o.precoAtual ? '<s class="preco-velho">' + brl(o.precoCapa) + '</s>' : '') + (p > 0 ? '<span class="desc" title="sobre o preço de capa">-' + p + '%</span>' : '') + '</div>' +
          avisoLoja(o) +
          '<a class="btn btn-verde btn-loja" href="' + esc(linkFinal(o, ix.cfg)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' + botaoLoja(o) + '</a>') +
      (bot ? '<a class="link-aviso" href="https://t.me/' + esc(bot) + '?start=a_' + esc(o.id) + '" target="_blank" rel="noopener">🔔 Avisar quando baixar (pelo Telegram)</a>' : '') +
      '<p class="nota">Você não paga nada a mais por comprar pelo nosso link.</p></div>' +
      ficha + '</div></section>';
  } else {
    const ult = h.length ? h[h.length - 1] : null;
    principal = '<section class="livro"><div class="livro-capa">' + capaHTML + '</div><div class="livro-info">' +
      '<div class="livro-cabeca"><span class="livro-genero">' + esc(o.genero) + '</span>' + (o.edicao ? '<span class="selo-edicao">' + esc(o.edicao) + '</span>' : '') +
      '<h1>' + esc(o.titulo) + '</h1>' + (autorHTML ? '<p class="livro-autor">por ' + autorHTML + '</p>' : '') + '</div>' +
      '<div class="caixa-preco sem-oferta"><p><strong>Sem oferta boa agora.</strong> ' +
      (ult ? 'O último preço registrado foi ' + brl(ult.preco) + ' na ' + esc(o.loja || 'loja') + ', em ' + dataBR(ult.dia) + '.' : 'Este livro saiu da lista de ofertas.') + '</p>' +
      '<a class="btn btn-claro" href="' + esc(linkFinal(o, ix.cfg)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">Ver o preço de hoje na ' + esc(o.loja || 'loja') + ' ↗</a>' +
      (bot ? avisoBtn('🔔 Avisar quando voltar') + '<p class="nota">O aviso chega pelo Telegram, sem cadastro.</p>' : '<p class="nota">Quer ser avisado quando ele voltar a ficar barato? <a href="/#pedir">Peça o livro</a> e acompanhe os canais do site.</p>') + '</div>' +
      ficha + '</div></section>';
  }
  let extra = '';
  if (ativo) extra += '<h2>' + esc(o.titulo + ed) + ' está em promoção?</h2><p class="resposta">' + esc(frasePreco(o, h)) + '</p>';
  else if (h.length >= 2) {
    const min = Math.min(...h.map((x) => x.preco));
    extra += '<h2>Histórico de preço</h2><p class="resposta">Entre ' + dataBR(h[0].dia) + ' e ' + dataBR(h[h.length - 1].dia) + ', o site registrou ' + h.length +
      ' dias de preço para esta edição. O menor foi ' + brl(min) + '.</p>';
  }
  if (o.comentario) extra += '<h2>Comentário do Colecionador</h2><p>' + esc(o.comentario) + '</p>';
  const links = linksHubs(ix, o);
  if (links) extra += '<h2>Explore</h2>' + links;
  // mais livros quando não há oferta: mesmo autor, depois mesmo gênero
  if (!ativo) {
    const mais = ix.pub.filter((x) => x.id !== o.id && ((autorHub && autorHub.livros.includes(x)) || x.genero === o.genero)).slice(0, 8);
    if (mais.length) extra += '<h2>Ofertas parecidas agora</h2><div class="grade">' + mais.map((x) => cardHTML(ix, x, origin)).join('') + '</div>';
  }
  const corpo = migalha(trilha) + principal + (extra ? '<section class="secao ssr-extra" id="ssr-extra">' + extra + '</section>' : '');
  return { titulo, desc, canonical: urlAbs, capa, lds, corpo, grupo, arquivado: !ativo, url };
}

/* ---------- hubs: autor, editora, série, gênero e comparação de edições ---------- */
const ROTULO = {
  autor: (g) => ['Livros de ' + g.nome + ' em promoção', 'Livros de ' + g.nome],
  editora: (g) => ['Livros da ' + g.nome + ' em promoção', g.nome],
  serie: (g) => ['Série ' + g.nome + ': volumes em promoção', 'Série ' + g.nome],
  genero: (g) => [g.nome + ': livros em promoção', g.nome],
  edicoes: (g) => ['Qual edição de ' + g.nome + ' comprar? Preços comparados', 'Edições de ' + g.nome]
};

export function paginaHub(ix, tipo, g, origin) {
  const [tituloH1, nomeCurto] = ROTULO[tipo](g);
  const url = '/' + tipo + '/' + g.slug, livros = g.livros;
  const precos = livros.map((x) => x.precoAtual), min = Math.min(...precos), max = Math.max(...precos);
  const top = livros.slice().sort((a, b) => pct(b) - pct(a))[0];
  const intro = ix.textos[tipo + '/' + g.slug] || '';
  let resumo;
  if (tipo === 'edicoes') {
    const barata = livros[0], cara = livros[livros.length - 1];
    resumo = 'Hoje há ' + livros.length + ' edições de ' + g.nome + (g.autor ? ', de ' + g.autor + ',' : '') + ' em oferta. A mais barata é a da ' + nomeEditora([barata.editora || 'loja']) +
      (barata.edicao ? ' (' + barata.edicao.toLowerCase() + ')' : '') + ', por ' + brl(barata.precoAtual) + ' na ' + barata.loja +
      '; a mais cara, a da ' + nomeEditora([cara.editora || 'loja']) + (cara.edicao ? ' (' + cara.edicao.toLowerCase() + ')' : '') + ', por ' + brl(cara.precoAtual) +
      '. A diferença é de ' + brl(cara.precoAtual - barata.precoAtual) + '.';
  } else {
    resumo = livros.length === 1
      ? 'Hoje há 1 livro em oferta, por ' + brl(min) + '.'
      : 'Hoje há ' + livros.length + ' livros em oferta, de ' + brl(min) + ' a ' + brl(max) + '. O maior desconto é ' + top.titulo + ', ' + pct(top) + '% abaixo do preço de capa.';
  }
  let corpo = migalha([['Início', '/'], [nomeCurto, '']]) + '<h1>' + esc(tituloH1) + '</h1>' +
    '<p class="lede">' + esc(resumo) + '</p>' + (intro ? '<p class="hub-intro">' + esc(intro) + '</p>' : '');
  if (tipo === 'edicoes') {
    corpo += '<div class="tabela-wrap"><table class="tabela-comp tabela-edicoes"><thead><tr><th>Editora</th><th>Edição</th><th>Preço</th><th>Desconto</th><th></th></tr></thead><tbody>' +
      livros.map((x) => '<tr><td>' + esc(nomeEditora([x.editora || ''])) + '</td><td>' + esc(x.edicao || 'Comum') + '</td><td><strong>' + brl(x.precoAtual) + '</strong></td><td>' +
        (pct(x) > 0 ? '-' + pct(x) + '%' : '—') + '</td><td><a href="' + urlLivro(ix, x) + '">Ver edição</a></td></tr>').join('') +
      '</tbody></table></div><p class="nota">Preços conferidos na loja; o valor final é sempre o mostrado lá no momento da compra.</p>';
  }
  corpo += '<div class="grade">' + livros.map((x) => cardHTML(ix, x, origin)).join('') + '</div>';
  // outros hubs do mesmo tipo, para o leitor (e o Google) continuarem navegando
  const vizinhos = [...ix.hubs[tipo].values()].filter((x) => x !== g && indexavel(tipo, x)).sort((a, b) => b.livros.length - a.livros.length).slice(0, 12);
  if (vizinhos.length) corpo += '<section class="secao"><h2 class="secao-tit">Veja também</h2><ul class="ssr-links chips-links">' +
    vizinhos.map((x) => '<li><a href="/' + tipo + '/' + x.slug + '">' + esc(ROTULO[tipo](x)[1]) + '</a></li>').join('') + '</ul></section>';
  const lds = [
    ldMigalha([['Início', '/'], [nomeCurto, '']]),
    { '@context': 'https://schema.org', '@type': 'CollectionPage', name: tituloH1, url: DOMINIO + url, description: resumo,
      mainEntity: { '@type': 'ItemList', numberOfItems: livros.length, itemListElement: livros.map((x, i) => ({ '@type': 'ListItem', position: i + 1, url: DOMINIO + urlLivro(ix, x), name: x.titulo })) } }
  ];
  const titulo = tituloH1 + (tipo === 'edicoes' ? '' : ' · Colecionador de Livros');
  return { titulo, desc: resumo, canonical: DOMINIO + url, lds, corpo, indexar: indexavel(tipo, g) };
}

/* seção "Explore" da página inicial: links para os hubs (visível para todos) */
export function explorarHTML(ix) {
  // um cartão por tipo: os 4 com mais ofertas à vista e o resto guardado em "ver todos" (os links seguem na página para o Google)
  const GRUPOS = [
    ['genero', 'Gêneros', '📚', 'Comece pelo tipo de livro que você gosta.', 'os', 'gêneros'],
    ['autor', 'Autores', '✍️', 'Todas as ofertas de quem você já lê.', 'os', 'autores'],
    ['serie', 'Séries', '🔢', 'Os volumes em oferta, na ordem de leitura.', 'as', 'séries'],
    ['edicoes', 'Compare edições', '⚖️', 'Capa comum, capa dura e luxo lado a lado.', 'os', 'livros'],
    ['editora', 'Editoras', '🏷️', 'Ofertas da sua editora favorita.', 'as', 'editoras']
  ];
  const item = (tipo, g) => '<li><a href="/' + tipo + '/' + g.slug + '"><span>' + esc(g.nome) + '</span><small>' + g.livros.length + (g.livros.length === 1 ? ' oferta' : ' ofertas') + '</small></a></li>';
  const cartoes = GRUPOS.map(([tipo, nome, ico, frase, artigo, plural]) => {
    const l = [...ix.hubs[tipo].values()].filter((g) => indexavel(tipo, g)).sort((a, b) => b.livros.length - a.livros.length);
    if (!l.length) return '';
    const vis = l.slice(0, 4), resto = l.slice(4);
    return '<div class="explorar-cartao"><h3><span class="ex-ico" aria-hidden="true">' + ico + '</span>' + nome + '</h3><p class="ex-frase">' + frase + '</p>' +
      '<ul class="ex-lista">' + vis.map((g) => item(tipo, g)).join('') + '</ul>' +
      (resto.length ? '<details class="ex-mais"><summary><span class="ex-abrir">Ver ' + (artigo === 'as' ? 'todas as ' : 'todos os ') + l.length + ' ' + plural + '</span><span class="ex-fechar">Mostrar menos</span></summary><ul class="ex-lista">' + resto.map((g) => item(tipo, g)).join('') + '</ul></details>' : '') +
      '</div>';
  }).join('');
  return '<section class="wrap secao explorar" aria-labelledby="explorar-tit"><div class="secao-topo"><div><h2 class="secao-tit" id="explorar-tit">Explore as ofertas</h2>' +
    '<p class="secao-sub">Escolha por onde começar: um gênero, um autor, uma série ou a edição que combina com a sua estante.</p></div></div>' +
    '<div class="explorar-grade">' + cartoes +
    '<nav class="explorar-cartao explorar-atalhos" aria-label="Atalhos"><h3><span class="ex-ico" aria-hidden="true">🔎</span>Não achou o que procurava?</h3>' +
    '<p class="ex-frase">Veja a lista completa, peça um livro ou receba as ofertas no celular.</p>' +
    '<a class="btn btn-verde" href="/#ofertas">Ver todas as ofertas</a>' +
    '<a class="btn btn-claro" href="/#pedir">Pedir um livro</a>' +
    '<a class="btn btn-claro" href="/#canais">Receber no WhatsApp ou Telegram</a></nav></div></section>';
}

export function ldSite(cfg) {
  const perfis = [cfg.instagram, cfg.telegram, cfg.whatsapp].filter(Boolean);
  return [
    { '@context': 'https://schema.org', '@type': 'Organization', name: 'Colecionador de Livros', url: DOMINIO + '/', logo: DOMINIO + '/img/apple-touch-icon.png', sameAs: perfis },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Colecionador de Livros', url: DOMINIO + '/', inLanguage: 'pt-BR' }
  ];
}

/* aplica título, descrição, canonical, prévia e dados estruturados numa página do site */
export function reescrever(resp, info) {
  const meta = (valor) => ({ element(el) { el.setAttribute('content', valor); } });
  let rw = new HTMLRewriter()
    .on('head', { element(el) {
      el.prepend('<base href="/">', { html: true });
      el.append((info.canonical ? '<link rel="canonical" href="' + esc(info.canonical) + '">\n<meta property="og:url" content="' + esc(info.canonical) + '">\n' : '') +
        (info.noindex ? '<meta name="robots" content="noindex, follow">\n' : '') +
        (info.extraHead || '') + (info.lds || []).map(ldJSON).join('\n'), { html: true });
    } })
    .on('link[rel="canonical"]', { element(el) { if (info.canonical) el.remove(); } });
  if (info.titulo) {
    rw = rw.on('title', { element(el) { el.setInnerContent(info.titulo); } })
      .on('meta[property="og:title"]', meta(info.titulo));
  }
  if (info.desc) rw = rw.on('meta[name="description"]', meta(info.desc)).on('meta[property="og:description"]', meta(info.desc));
  if (info.capa) {
    rw = rw.on('meta[property="og:image"]', meta(info.capa)).on('meta[property="og:type"]', meta('product'))
      .on('meta[property="og:image:width"]', { element(el) { el.remove(); } })
      .on('meta[property="og:image:height"]', { element(el) { el.remove(); } })
      .on('meta[name="twitter:card"]', meta('summary'));
  }
  if (info.main) rw = rw.on(info.main, { element(el) { el.setInnerContent(info.corpo, { html: true }); if (info.mainAttr) for (const k in info.mainAttr) el.setAttribute(k, info.mainAttr[k]); } });
  if (info.antes) rw = rw.on(info.antes[0], { element(el) { el.before(info.antes[1], { html: true }); } });
  if (info.grade) rw = rw.on(info.grade[0], { element(el) { el.setInnerContent(info.grade[1], { html: true }); } });
  const nova = rw.transform(resp);
  const h = new Headers(nova.headers);
  h.set('cache-control', 'public, max-age=300');
  h.delete('content-length');
  return new Response(nova.body, { status: info.status || 200, headers: h });
}

/* ---------- sitemap com a data real de cada página ---------- */
export function sitemapXML(ix, arquivo) {
  const urls = [];
  const add = (loc, lastmod) => urls.push('  <url><loc>' + esc(DOMINIO + loc) + '</loc>' + (lastmod ? '<lastmod>' + lastmod + '</lastmod>' : '') + '</url>');
  const dia = (iso) => String(iso || '').slice(0, 10);
  const maisNovo = (l) => l.map((x) => dia(x.atualizadoEm)).filter(Boolean).sort().pop() || '';
  add('/', maisNovo(ix.pub));
  ['/guias', '/series', '/guia-livro-barato', '/guia-onde-comprar', '/guia-qual-edicao', '/sobre', '/como-funciona', '/transparencia'].forEach((u) => add(u, ''));
  const vistos = new Set();
  for (const o of ix.pub) {
    const s = ix.slugDe.get(o.id);
    if (vistos.has(s)) continue;
    vistos.add(s); add('/livro/' + s, dia(o.atualizadoEm));
  }
  // arquivo: só livros que saíram das ofertas (um livro ativo com endereço antigo redireciona e não entra no sitemap)
  for (const a of arquivo || []) if (a.slug && !vistos.has(a.slug) && !(a.id && ix.porId.get(a.id) && ehPublica(ix.porId.get(a.id)))) { vistos.add(a.slug); add('/livro/' + a.slug, a.visto); }
  for (const tipo of Object.keys(ix.hubs)) for (const g of ix.hubs[tipo].values()) if (indexavel(tipo, g)) add('/' + tipo + '/' + g.slug, maisNovo(g.livros));
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.join('\n') + '\n</urlset>\n';
}

/* ---------- robôs: quem leu o site (para medir indexação e IAs) ---------- */
const ROBOS = [
  ['Googlebot', /googlebot|google-inspectiontool|googleother|google-extended|adsbot-google/i],
  ['Bingbot', /bingbot|bingpreview|msnbot/i],
  ['OAI-SearchBot', /oai-searchbot/i], ['ChatGPT-User', /chatgpt-user/i], ['GPTBot', /gptbot/i],
  ['Claude-SearchBot', /claude-searchbot/i], ['Claude-User', /claude-user/i], ['ClaudeBot', /claudebot|anthropic-ai/i],
  ['PerplexityBot', /perplexity/i], ['Applebot', /applebot/i], ['DuckDuckBot', /duckduckbot|duckassistbot/i],
  ['Meta', /meta-externalagent|facebookexternalhit|meta-externalfetcher/i], ['Amazonbot', /amazonbot/i], ['YandexBot', /yandex/i], ['Bytespider', /bytespider/i], ['CCBot', /ccbot/i]
];
export function roboDe(ua) {
  for (const [nome, re] of ROBOS) if (re.test(ua || '')) return nome;
  return '';
}
