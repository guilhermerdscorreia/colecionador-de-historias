#!/usr/bin/env node
/*
 * Validação do catálogo antes de publicar.
 *
 *   node automacao/validar.mjs              confere só os arquivos (rápido, sem internet)
 *   node automacao/validar.mjs --rede       também baixa as capas (pelo /capa do site) e testa as páginas do sitemap
 *
 * Sai com código 1 quando há ERRO (bloqueia a publicação); AVISO só informa.
 * Não acessa páginas da Amazon nem do Mercado Livre (o destino dos links é conferido à mão).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://colecionadordelivros.com.br';
const REDE = process.argv.includes('--rede');
const ofertas = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data/ofertas.json'), 'utf8'));
const config = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data/config.json'), 'utf8'));

const achados = [];
const erro = (o, regra, msg) => achados.push({ nivel: 'ERRO', id: o ? o.id : '-', titulo: o ? o.titulo : '-', regra, msg });
const aviso = (o, regra, msg) => achados.push({ nivel: 'AVISO', id: o ? o.id : '-', titulo: o ? o.titulo : '-', regra, msg });

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const chave = (s) => semAcento(s).replace(/[^a-z0-9]/g, '');
const pct = (o) => (o.precoCapa > o.precoAtual && o.precoCapa > 0 ? Math.round((1 - o.precoAtual / o.precoCapa) * 100) : 0);
const digitos = (s) => String(s || '').replace(/[^0-9Xx]/g, '').toUpperCase();
function isbn13ok(s) {
  if (!/^97[89]\d{10}$/.test(s)) return false;
  const soma = [...s.slice(0, 12)].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
  return (10 - (soma % 10)) % 10 === Number(s[12]);
}
function isbn10de13(s) {
  if (!/^978\d{10}$/.test(s)) return '';
  const b = s.slice(3, 12);
  const k = (11 - ([...b].reduce((a, c, i) => a + (10 - i) * Number(c), 0) % 11)) % 11;
  return b + (k === 10 ? 'X' : String(k));
}
function asinIsbnOk(a) {
  if (!/^\d{9}[\dX]$/.test(a)) return true;   // ASIN que não é ISBN (B0...): sem dígito verificador
  const k = (11 - ([...a.slice(0, 9)].reduce((s, c, i) => s + (10 - i) * Number(c), 0) % 11)) % 11;
  return a[9] === (k === 10 ? 'X' : String(k));
}
const MOJIBAKE = /Ã[\u0080-\u00BF¡-ÿ]|Â[\u00A0-\u00BF]|â€|\uFFFD/;
const OBRIGATORIOS = ['id', 'titulo', 'autor', 'editora', 'genero', 'loja', 'precoAtual', 'atualizadoEm'];
const agora = Date.now();

/* ---------- 1. campos ---------- */
for (const o of ofertas) {
  for (const k of OBRIGATORIOS) {
    const v = o[k];
    if (v === undefined || v === null || (typeof v === 'string' && (!v.trim() || /^(undefined|null|nan)$/i.test(v.trim())))) erro(o, 'campo-vazio', k + ' vazio');
  }
  if (!o.isbn && !/box|cole[cç][aã]o/i.test(o.titulo + ' ' + (o.genero || ''))) aviso(o, 'sem-isbn', 'sem ISBN');
  for (const [k, v] of Object.entries(o)) {
    if (typeof v !== 'string') continue;
    if (MOJIBAKE.test(v)) erro(o, 'codificacao', k + ': "' + v.slice(0, 60) + '"');
    if (v !== v.trim() || / {2,}/.test(v)) aviso(o, 'espacos', k + ' com espaço sobrando');
  }
  if (o.titulo && o.titulo === o.titulo.toUpperCase() && /[A-Z]{4}/.test(o.titulo)) aviso(o, 'caixa-alta', 'título todo em maiúsculas');
  if (o.titulo && /\s[-–]\s/.test(o.titulo) && o.autor && semAcento(o.titulo).includes(semAcento(o.autor.split(',')[0]))) aviso(o, 'titulo-com-autor', 'título contém o nome do autor');
  const pal = String(o.titulo || '').replace(/Da Vinci/g, '').split(/\s+/);
  const menores = pal.filter((p, i) => i > 0 && !/[:.!?]$/.test(pal[i - 1]) && /^(Da|De|Do|Das|Dos|E|Em|No|Na|Nos|Nas|Para|Com)$/.test(p));
  if (menores.length) aviso(o, 'maiusculas', 'palavras curtas em maiúscula no meio do título: ' + menores.join(', '));
}

/* ---------- 2. preços ---------- */
for (const o of ofertas) {
  const a = o.precoAtual, c = o.precoCapa;
  if (!(typeof a === 'number' && a > 0)) { erro(o, 'preco-invalido', 'precoAtual = ' + a); continue; }
  if (Math.round(a * 100) !== a * 100 && Math.abs(Math.round(a * 100) - a * 100) > 1e-6) erro(o, 'centavos', 'preço com mais de 2 casas: ' + a);
  if (c !== undefined && c !== null && c !== '' && !(typeof c === 'number' && c >= 0)) erro(o, 'preco-capa-invalido', 'precoCapa = ' + c);
  // A loja às vezes cobra mais que o preço de capa. O site já esconde o "de" e o desconto nesse caso, então é só aviso.
  // Muito acima da capa (1,5 vez ou mais) parece erro de digitação: aí reprova.
  if (c > 0 && c < a) (a >= c * 1.5 ? erro : aviso)(o, 'de-menor-que-por', 'preço de capa ' + c + ' menor que o atual ' + a);
  if (c > 0 && c === a) aviso(o, 'sem-desconto', 'preço de capa igual ao atual (sem desconto)');
  if (pct(o) > 85) aviso(o, 'desconto-alto', pct(o) + '% de desconto: conferir o preço de capa');
  if (o.menorPreco && o.menorPreco > a + 0.001) aviso(o, 'menor-preco', 'menorPreco ' + o.menorPreco + ' acima do atual ' + a);
  const t = Date.parse(o.atualizadoEm || '');
  if (!isFinite(t)) erro(o, 'data', 'atualizadoEm inválido');
  else if (t > agora + 5 * 60000) erro(o, 'data-futura', 'atualizadoEm no futuro');
  else if (!o.expirado && agora - t > 48 * 36e5) aviso(o, 'preco-vencido', 'conferido há ' + Math.round((agora - t) / 36e5) + ' h (o site esconde o preço)');
}

/* ---------- 3. ISBN, ASIN e links ---------- */
for (const o of ofertas) {
  const i = digitos(o.isbn);
  if (i && !isbn13ok(i)) erro(o, 'isbn', 'ISBN inválido: ' + o.isbn);
  const asin = String(o.asin || '').trim().toUpperCase();
  if (asin && !/^[A-Z0-9]{10}$/.test(asin)) erro(o, 'asin', 'ASIN com formato inválido: ' + asin);
  else if (asin && !asinIsbnOk(asin)) erro(o, 'asin', 'ASIN com dígito verificador errado: ' + asin);
  if (asin && i && /^\d/.test(asin) && isbn10de13(i) && isbn10de13(i) !== asin) aviso(o, 'asin-isbn', 'ASIN ' + asin + ' não corresponde ao ISBN ' + i + ' (outra edição?)');
  const link = String(o.link || '');
  if (o.loja === 'Amazon') {
    if (!link && !asin) erro(o, 'sem-destino', 'sem link e sem ASIN: o botão vai para uma busca');
    if (link) {
      let u; try { u = new URL(link); } catch (e) { erro(o, 'link', 'link inválido'); continue; }
      if (!/(^|\.)amazon\.com\.br$|(^|\.)amzn\.to$/.test(u.hostname)) erro(o, 'link-loja', 'link da Amazon aponta para ' + u.hostname);
      const m = u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
      if (/amazon\.com\.br$/.test(u.hostname) && !m) aviso(o, 'link-sem-produto', 'link da Amazon sem /dp/ (página de busca?)');
      if (m && asin && m[1].toUpperCase() !== asin) erro(o, 'link-produto-errado', 'link leva ao ASIN ' + m[1] + ', mas o cadastro diz ' + asin);
      const tag = u.searchParams.get('tag');
      if (tag && tag !== config.tagAmazon) erro(o, 'tag', 'tag de afiliado diferente: ' + tag);
      if (/[?&](dib|qid|sr|keywords|crid|sprefix)=/.test(link)) aviso(o, 'link-sujo', 'link com parâmetros de busca; prefira https://www.amazon.com.br/dp/' + (m ? m[1] : asin));
    }
  }
  if (o.loja === 'Mercado Livre' && link && !/^https:\/\/(meli\.la|(www\.)?mercadolivre\.com\.br|produto\.mercadolivre\.com\.br)\//.test(link)) aviso(o, 'link-ml', 'link do Mercado Livre fora do padrão');
}
if (!config.tagAmazon) erro(null, 'config', 'tagAmazon vazia em data/config.json');

/* ---------- 4. duplicatas e padronização ---------- */
const grupos = (f) => { const m = new Map(); for (const o of ofertas) { const k = f(o); if (!k) continue; (m.get(k) || m.set(k, []).get(k)).push(o); } return [...m.values()].filter((l) => l.length > 1); };
for (const l of grupos((o) => o.id)) erro(l[0], 'id-duplicado', l.length + ' ofertas com o mesmo id');
for (const l of grupos((o) => digitos(o.isbn))) erro(l[0], 'isbn-duplicado', 'mesmo ISBN em: ' + l.map((x) => x.id).join(', '));
for (const l of grupos((o) => String(o.asin || '').toUpperCase())) erro(l[0], 'asin-duplicado', 'mesmo ASIN em: ' + l.map((x) => x.id).join(', '));
for (const l of grupos((o) => chave(o.titulo) + '|' + chave(o.edicao) + '|' + chave(o.editora))) aviso(l[0], 'oferta-repetida', 'mesmo título, edição e editora: ' + l.map((x) => x.id).join(', '));
for (const campo of ['autor', 'editora']) {
  const m = new Map();
  for (const o of ofertas) { const v = String(o[campo] || '').trim(); if (!v) continue; const k = chave(v.replace(/\b(editora|ltda|eireli|s\.?a\.?|brasil|distribuidora|produtora)\b\.?/gi, '')); (m.get(k) || m.set(k, new Set()).get(k)).add(v); }
  for (const [, nomes] of m) if (nomes.size > 1) aviso(null, campo + '-variantes', [...nomes].join(' | '));
}
const porGenero = new Map(); for (const o of ofertas) porGenero.set(o.genero, (porGenero.get(o.genero) || 0) + 1);
for (const [g, n] of porGenero) if (n === 1) aviso(null, 'genero-isolado', 'gênero "' + g + '" com uma oferta só (categoria certa?)');

/* ---------- 5. capas ---------- */
const HOSTS = /(^|\.)(mlstatic\.com|openlibrary\.org|books\.google\.com|googleusercontent\.com|githubusercontent\.com|colecionadordelivros\.com\.br)$/;
for (const o of ofertas) {
  if (!o.capaUrl) { aviso(o, 'sem-capa', 'sem capa: aparece a capa gerada'); continue; }
  let u; try { u = new URL(o.capaUrl); } catch (e) { erro(o, 'capa-url', 'endereço da capa inválido'); continue; }
  if (/media-amazon\.com|images-amazon\.com/.test(u.hostname)) erro(o, 'capa-amazon', 'capa vinda da Amazon (não permitido)');
  else if (!HOSTS.test(u.hostname)) erro(o, 'capa-host', 'capa de site não permitido: ' + u.hostname);
  if (o.capaAproximada) aviso(o, 'capa-aproximada', 'capa marcada como aproximada (pode ser de outra edição)');
}

/* dimensões de JPEG, PNG, WebP e GIF lidas do começo do arquivo */
function dimensoes(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b[0] === 0x47 && b[1] === 0x49) return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const t = b.toString('ascii', 12, 16);
    if (t === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (t === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (t === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], tam = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + tam;
    }
  }
  return null;
}

async function verificarRede() {
  const ativas = ofertas.filter((o) => !o.expirado && o.capaUrl);
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < ativas.length) {
      const o = ativas[i++];
      const url = /colecionadordelivros\.com\.br/.test(o.capaUrl) ? o.capaUrl : SITE + '/capa?u=' + encodeURIComponent(o.capaUrl);
      try {
        const r = await fetch(url);
        if (!r.ok) { erro(o, 'capa-quebrada', 'capa respondeu ' + r.status); continue; }
        const b = Buffer.from(await r.arrayBuffer());
        const d = dimensoes(b);
        if (!d) { aviso(o, 'capa-formato', 'não deu para ler o tamanho da imagem'); continue; }
        const [w, h] = d, prop = w / h;
        if (w < 300) aviso(o, 'capa-pequena', w + '×' + h + ' px (baixa resolução)');
        if (prop > 0.78) aviso(o, 'capa-larga', w + '×' + h + ' px: mais larga que um livro, o recorte corta as laterais (foto com fundo ou mockup?)');
        else if (prop < 0.58) aviso(o, 'capa-estreita', w + '×' + h + ' px: mais estreita que um livro, o recorte corta o topo e o pé');
      } catch (e) { erro(o, 'capa-rede', 'falha ao baixar a capa: ' + e.message); }
    }
  }));
  // páginas do site (sitemap) e links internos
  try {
    const sm = await (await fetch(SITE + '/sitemap-paginas.xml')).text();
    const urls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    let j = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (j < urls.length) {
        const u = urls[j++];
        const r = await fetch(u, { redirect: 'manual' });
        if (r.status !== 200) erro(null, 'pagina', u + ' respondeu ' + r.status);
      }
    }));
  } catch (e) { erro(null, 'sitemap', 'não deu para ler o sitemap: ' + e.message); }
}

if (REDE) await verificarRede();

/* ---------- relatório ---------- */
const ordem = { ERRO: 0, AVISO: 1 };
achados.sort((a, b) => ordem[a.nivel] - ordem[b.nivel] || a.regra.localeCompare(b.regra));
const nErro = achados.filter((x) => x.nivel === 'ERRO').length, nAviso = achados.length - nErro;
for (const x of achados) console.log(`${x.nivel.padEnd(5)} ${x.regra.padEnd(20)} ${x.id.padEnd(16)} ${String(x.titulo).slice(0, 40).padEnd(40)} ${x.msg}`);
console.log(`\n${ofertas.length} ofertas · ${nErro} erro(s) · ${nAviso} aviso(s)${REDE ? '' : ' · rode com --rede para conferir capas e páginas'}`);
process.exit(nErro ? 1 : 0);
