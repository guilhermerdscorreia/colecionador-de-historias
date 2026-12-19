/* Busca de dados de livros (ISBN, gênero e capas): usada só pelo painel e pela página "Minha coleção".
   Fica num arquivo separado para não pesar nas outras páginas do site. Depende de js/common.js. */
(function () {
  'use strict';
  var C = window.CDH;
  var semAcento = C.semAcento, quando = C.quando, capaGrande = C.capaGrande;
  var isbn10Para13 = C.isbn10Para13, urlCapaOpenLibrary = C.urlCapaOpenLibrary, LARGURA_MIN_CAPA = C.LARGURA_MIN_CAPA;

  /* ---------- consulta de ISBN (BrasilAPI -> Open Library -> Google Books) ---------- */
  /* Os assuntos que as bases devolvem costumam vir errados para clássicos (ex.: "Aventura, mar" para Tolstói).
     Autor e editora de clássicos são mais confiáveis, então são conferidos antes. */
  var AUTORES_CLASSICOS = [
    'tolsto', 'dostoi', 'dostoe', 'tchekh', 'chekh', 'gogol', 'puchkin', 'pushkin', 'turgu', 'kafka',
    'machado de assis', 'jose de alencar', 'eca de quei', 'aluisio azevedo', 'lima barreto', 'graciliano',
    'clarice lispector', 'guimaraes rosa', 'monteiro lobato', 'castro alves', 'alvares de azevedo',
    'jane austen', 'bronte', 'dickens', 'shakespeare', 'oscar wilde', 'edgar allan poe', 'victor hugo',
    'flaubert', 'balzac', 'stendhal', 'zola', 'dumas', 'verne', 'cervantes', 'dante alighieri', 'homero',
    'goethe', 'camus', 'hermann hesse', 'thomas mann', 'james joyce', 'virginia woolf', 'scott fitzgerald',
    'hemingway', 'steinbeck', 'melville', 'mark twain', 'joseph conrad', 'stevenson', 'mary shelley',
    'bram stoker', 'kipling', 'maquiavel', 'sun tzu', 'platao', 'aristoteles', 'seneca', 'marco aurelio',
    'nietzsche', 'voltaire', 'rousseau', 'proust', 'swift', 'defoe', 'lewis carroll', 'jack london'
  ];
  /* gênero "de prioridade" por autor ou título: vale mais que o selo genérico de Clássicos
     (Platão é filosofia, Drácula é terror, 1984 é ficção científica, mesmo sendo clássicos) */
  var AUTORES_GENERO = [
    [/conan doyle|sherlock|agatha christie|poirot|miss marple|raymond chandler|dashiell hammett|georges simenon|maigret|edgar wallace|wilkie collins|harlan coben|patricia highsmith|raphael montes|freida mcfadden|alex michaelides|gillian flynn|paula hawkins|lucinda riley|riley sager/, 'Suspense'],
    [/stephen king|lovecraft|clive barker|shirley jackson|anne rice|bram stoker|dracula|mary shelley|frankenstein|edgar allan poe|medico e o monstro|dr\. jekyll/, 'Terror'],
    [/tolkien|narnia|george r\. ?r\. ?martin|brandon sanderson|terry pratchett|ursula k|sarah j\. ?maas|stephanie garber|jay kristoff|jennifer l\. ?armentrout|rebecca yarros|leigh bardugo|holly black|v\. ?e\. ?schwab|rick riordan|percy jackson|christopher paolini|patrick rothfuss|robin hobb|andrzej sapkowski|rowling|harry potter/, 'Fantasia'],
    [/isaac asimov|philip k\. ?dick|frank herbert|arthur c\. ?clarke|ray bradbury|h\. ?g\.? ?wells|julio verne|jules verne|aldous huxley|admiravel mundo novo|george orwell|andy weir|suzanne collins|jogos vorazes/, 'Ficção científica'],
    [/platao|aristoteles|maquiavel|nietzsche|seneca|marco aurelio|epicteto|schopenhauer|kant|descartes|espinosa|spinoza|hobbes|john locke|montesquieu|karl marx|hannah arendt|simone de beauvoir|sartre|kierkegaard|confucio|sun tzu|tocqueville|mito da caverna/, 'Política, filosofia e sociedade'],
    [/jane austen|bronte|nicholas sparks|colleen hoover|lynn painter|emily henry|julia quinn/, 'Romance'],
    [/santo agostinho|sao tomas de aquino|tomas de kempis|c\. ?s\. ?lewis.*(cristianismo|cartas de um diabo)/, 'Religião e espiritualidade']
  ];
  var EDITORAS_HQ = /newpop|jbc|panini|pipoca & nanquim|pipoca e nanquim|conrad|devir|mythos|darkside graphic/;
  var EDITORAS_CLASSICOS = ['principis', 'garnier', 'martin claret', 'via leitura', 'antofagica', 'l&pm'];

  /* regras de alta confiança (box no título, autor ou editora de clássicos); devolve também o motivo */
  function generoForte(titulo, autor, editora) {
    var tit = semAcento(titulo);
    if (/\b(box|trilogia|colecao completa)\b/.test(tit)) return { genero: 'Box e coleções', motivo: 'box/coleção no título' };
    var quem = semAcento((autor || '') + ' ' + (titulo || ''));
    /* autores de gênero bem definido: as bases de livros dão categorias diferentes para cada edição do mesmo autor */
    if (EDITORAS_HQ.test(semAcento(editora || '')) || /graphic novel|\bhq\b|\bmanga\b|quadrinhos/.test(tit)) return { genero: 'HQs e mangás', motivo: 'editora/título de HQ ou mangá' };
    for (var g = 0; g < AUTORES_GENERO.length; g++) {
      if (AUTORES_GENERO[g][0].test(quem)) return { genero: AUTORES_GENERO[g][1], motivo: 'autor de ' + AUTORES_GENERO[g][1].toLowerCase() };
    }
    for (var a = 0; a < AUTORES_CLASSICOS.length; a++) {
      if (quem.indexOf(AUTORES_CLASSICOS[a]) !== -1) return { genero: 'Clássicos', motivo: 'autor clássico' };
    }
    var ed = semAcento((editora || '') + ' ' + (autor || ''));   // às vezes a editora vem no lugar do autor
    for (var e = 0; e < EDITORAS_CLASSICOS.length; e++) {
      if (ed.indexOf(EDITORAS_CLASSICOS[e]) !== -1) return { genero: 'Clássicos', motivo: 'editora de clássicos' };
    }
    return null;
  }

  function mapearGenero(categorias, titulo, autor, editora) {
    var forte = generoForte(titulo, autor, editora);
    if (forte && forte.genero !== 'Clássicos') return forte.genero;
    var porCategoria = generoPorCategorias(categorias, titulo);
    // as bases às vezes marcam como quadrinho um livro comum (O Grande Gatsby, O Estrangeiro): só aceita HQ
    // quando o título ou a editora confirmam
    if (porCategoria === 'HQs e mangás' && !/graphic|\bhq\b|manga|quadrinh|comic|volume \d/.test(semAcento(titulo || '')) && !EDITORAS_HQ.test(semAcento(editora || ''))) {
      porCategoria = forte ? forte.genero : 'Literatura e ficção';
    }
    // "Clássicos" é genérico: se a base de livros apontar um gênero específico (terror, infantil, filosofia...), ele vence
    if (forte) return GENEROS_ESPECIFICOS.indexOf(porCategoria) !== -1 ? porCategoria : forte.genero;
    return porCategoria;
  }
  var GENEROS_ESPECIFICOS = ['Terror', 'Ficção científica', 'Fantasia', 'Suspense', 'Infantojuvenil', 'Poesia', 'Política, filosofia e sociedade', 'História', 'Religião e espiritualidade', 'HQs e mangás'];

  function generoPorCategorias(categorias, titulo) {
    var t = semAcento((categorias || []).join(' ') + ' ' + (titulo || ''));
    // a ordem importa: as regras mais específicas vêm antes ("romance" em português também quer dizer "novel")
    var regras = [
      ['box e colecoes', 'Box e coleções'], ['box ', 'Box e coleções'], ['trilogia', 'Box e coleções'], ['colecao', 'Box e coleções'],
      ['comics', 'HQs e mangás'], ['graphic novel', 'HQs e mangás'], ['manga', 'HQs e mangás'], ['quadrinhos', 'HQs e mangás'], [' hq', 'HQs e mangás'],
      ['horror', 'Terror'], ['terror', 'Terror'],
      ['science fiction', 'Ficção científica'], ['ficcao cientifica', 'Ficção científica'], ['distopia', 'Ficção científica'], ['dystopia', 'Ficção científica'],
      ['fantasy', 'Fantasia'], ['fantasia', 'Fantasia'], ['magia', 'Fantasia'], ['dragao', 'Fantasia'], ['dragoes', 'Fantasia'],
      ['thriller', 'Suspense'], ['mystery', 'Suspense'], ['crime', 'Suspense'], ['suspense', 'Suspense'], ['policial', 'Suspense'], ['misterio', 'Suspense'],
      ['poetry', 'Poesia'], ['poesia', 'Poesia'], ['poemas', 'Poesia'],
      ['juvenile', 'Infantojuvenil'], ['children', 'Infantojuvenil'], ['young adult', 'Infantojuvenil'], ['infantojuvenil', 'Infantojuvenil'], ['infantil', 'Infantojuvenil'], ['juvenil', 'Infantojuvenil'],
      ['self-help', 'Autoajuda'], ['autoajuda', 'Autoajuda'], ['auto-ajuda', 'Autoajuda'], ['desenvolvimento pessoal', 'Autoajuda'], ['habito', 'Autoajuda'],
      ['biography', 'Biografias'], ['autobiography', 'Biografias'], ['biografia', 'Biografias'], ['memorias', 'Biografias'], ['memoir', 'Biografias'],
      ['business', 'Negócios e economia'], ['economics', 'Negócios e economia'], ['negocios', 'Negócios e economia'], ['economia', 'Negócios e economia'],
      ['financas', 'Negócios e economia'], ['finance', 'Negócios e economia'], ['investimento', 'Negócios e economia'], ['empreendedor', 'Negócios e economia'],
      ['religion', 'Religião e espiritualidade'], ['religiao', 'Religião e espiritualidade'], ['espiritualidade', 'Religião e espiritualidade'],
      ['spirituality', 'Religião e espiritualidade'], ['biblia', 'Religião e espiritualidade'], ['bible', 'Religião e espiritualidade'], ['cristianismo', 'Religião e espiritualidade'],
      ['cooking', 'Culinária'], ['culinaria', 'Culinária'], ['receitas', 'Culinária'], ['gastronomia', 'Culinária'],
      ['health', 'Saúde e bem-estar'], ['saude', 'Saúde e bem-estar'], ['medicine', 'Saúde e bem-estar'], ['medicina', 'Saúde e bem-estar'], ['nutricao', 'Saúde e bem-estar'], ['fitness', 'Saúde e bem-estar'],
      ['philosophy', 'Política, filosofia e sociedade'], ['filosofia', 'Política, filosofia e sociedade'], ['political', 'Política, filosofia e sociedade'],
      ['politica', 'Política, filosofia e sociedade'], ['social science', 'Política, filosofia e sociedade'], ['sociologia', 'Política, filosofia e sociedade'],
      ['ciencias sociais', 'Política, filosofia e sociedade'], ['antropologia', 'Política, filosofia e sociedade'],
      ['history', 'História'], ['historia', 'História'],
      ['art', 'Arte e fotografia'], ['photography', 'Arte e fotografia'], ['fotografia', 'Arte e fotografia'], ['music', 'Arte e fotografia'], ['musica', 'Arte e fotografia'], ['cinema', 'Arte e fotografia'], ['design', 'Arte e fotografia'],
      ['language arts', 'Estudos e idiomas'], ['foreign language', 'Estudos e idiomas'], ['education', 'Estudos e idiomas'], ['educacao', 'Estudos e idiomas'],
      ['dicionario', 'Estudos e idiomas'], ['gramatica', 'Estudos e idiomas'], ['idiomas', 'Estudos e idiomas'], ['vestibular', 'Estudos e idiomas'], ['concurso', 'Estudos e idiomas'],
      ['science', 'Ciências'], ['ciencia', 'Ciências'], ['mathematics', 'Ciências'], ['matematica', 'Ciências'], ['nature', 'Ciências'], ['astronomia', 'Ciências'],
      ['romance', 'Romance'], ['love', 'Romance'], ['amor', 'Romance'],
      ['classic', 'Clássicos'], ['classico', 'Clássicos'],
      ['fiction', 'Literatura e ficção'], ['ficcao', 'Literatura e ficção'], ['literatura', 'Literatura e ficção'], ['literary', 'Literatura e ficção'], ['contos', 'Literatura e ficção'], ['short stories', 'Literatura e ficção'],
      ['nonfiction', 'Não-ficção'], ['nao-ficcao', 'Não-ficção'], ['psychology', 'Não-ficção'], ['psicologia', 'Não-ficção']
    ];
    for (var i = 0; i < regras.length; i++) {
      // procura a palavra no começo de uma palavra (evita "art" casar com "heart" ou "party")
      var termo = semAcento(regras[i][0]).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp('(^|[^a-z0-9])' + termo).test(t)) return regras[i][1];
    }
    return '';
  }

  function fetchJsonSeguro(url, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 8000) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (d) { if (timer) clearTimeout(timer); return d; });
  }

  function buscarBrasilApi(isbn) {
    return fetchJsonSeguro('https://brasilapi.com.br/api/isbn/v1/' + encodeURIComponent(isbn), 9000)
      .then(function (d) {
        if (!d || !d.title) return null;
        var preco = '';
        if (d.retail_price && typeof d.retail_price === 'object' && Number(d.retail_price.amount) > 0) {
          preco = String(Number(d.retail_price.amount).toFixed(2)).replace('.', ',');
        } else if (typeof d.retail_price === 'number' && d.retail_price > 0) {
          preco = String(d.retail_price.toFixed(2)).replace('.', ',');
        }
        var titulo = String(d.title).trim() + (d.subtitle ? ': ' + String(d.subtitle).trim() : '');
        var cats = Array.isArray(d.subjects) ? d.subjects : [];
        var autorBA = Array.isArray(d.authors) ? d.authors.filter(Boolean).join(', ') : '';
        var editoraBA = d.publisher ? String(d.publisher).trim() : '';
        return {
          titulo: titulo,
          autor: autorBA,
          editora: editoraBA,
          capaUrl: d.cover_url ? String(d.cover_url).replace(/^http:/, 'https:') : '',
          genero: mapearGenero(cats, titulo, autorBA, editoraBA),
          precoCapa: preco,
          fonte: 'BrasilAPI'
        };
      });
  }

  function buscarOpenLibrary(isbn) {
    var url = 'https://openlibrary.org/api/books?bibkeys=ISBN:' + encodeURIComponent(isbn) + '&format=json&jscmd=data';
    return fetchJsonSeguro(url, 8000).then(function (d) {
      var b = d && d['ISBN:' + isbn];
      if (!b || !b.title) return null;
      var titulo = String(b.title).trim() + (b.subtitle ? ': ' + String(b.subtitle).trim() : '');
      var autores = (b.authors || []).map(function (a) { return a && a.name; }).filter(Boolean);
      var editoras = (b.publishers || []).map(function (p) { return p && p.name; }).filter(Boolean);
      var cats = (b.subjects || []).map(function (s) { return typeof s === 'string' ? s : (s && s.name); }).filter(Boolean);
      var capa = b.cover && (b.cover.medium || b.cover.large || b.cover.small) || '';
      return {
        titulo: titulo,
        autor: autores.join(', '),
        editora: editoras[0] || '',
        capaUrl: capa ? String(capa).replace(/^http:/, 'https:') : '',
        genero: mapearGenero(cats, titulo, autores.join(', '), editoras[0] || ''),
        precoCapa: '',
        fonte: 'Open Library'
      };
    });
  }

  /* chave gratuita do Google Books (sem ela a cota pública está zerada). Fica só no navegador do painel. */
  var chaveGoogle = '';
  function setChaveGoogle(k) { chaveGoogle = String(k || '').trim(); }
  function comChave(url) { return chaveGoogle ? url + '&key=' + encodeURIComponent(chaveGoogle) : url; }

  function buscarGoogleBooks(isbn) {
    return fetchJsonSeguro(comChave('https://www.googleapis.com/books/v1/volumes?q=isbn:' + encodeURIComponent(isbn)), 8000)
      .then(function (d) {
        if (!d || !d.items || !d.items.length) return null;
        var v = d.items[0].volumeInfo || {};
        if (!v.title) return null;
        var titulo = String(v.title).trim() + (v.subtitle ? ': ' + String(v.subtitle).trim() : '');
        var img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
        return {
          titulo: titulo,
          autor: (v.authors || []).join(', '),
          editora: v.publisher || '',
          capaUrl: img ? img.replace(/^http:/, 'https:').replace('&edge=curl', '') : '',
          genero: mapearGenero(v.categories, titulo, (v.authors || []).join(', '), v.publisher || ''),
          precoCapa: '',
          fonte: 'Google Books'
        };
      });
  }

  function mesclarLivro(base, extra) {
    if (base) base.autor = C.limparAutor(base.autor, base.editora);
    if (extra) extra.autor = C.limparAutor(extra.autor, extra.editora);
    if (!base) return extra;
    if (!extra) return base;
    return {
      titulo: base.titulo || extra.titulo,
      autor: base.autor || extra.autor,
      editora: base.editora || extra.editora,
      capaUrl: base.capaUrl || extra.capaUrl,
      genero: base.genero || extra.genero,
      precoCapa: base.precoCapa || extra.precoCapa,
      fonte: base.fonte
    };
  }

  /* ---------- capa alternativa (quando as bases do ISBN não trazem capa) ---------- */
  /* capas da Open Library pelo ISBN (default=false: responde erro em vez de imagem vazia) */

  /* testa a versão grande da capa; se ela não existir, testa a original. Devolve a URL aprovada ou ''. */
  function provarCapa(url) {
    if (!url) return Promise.resolve('');
    var g = /mlstatic\.com/.test(url) ? url : capaGrande(url);   // ML: guarda a foto como veio (a leve é escolhida ao mostrar)
    return testarImagem(g).then(function (ok) {
      if (ok) return g;
      if (g === url) return '';
      return testarImagem(url).then(function (ok2) { return ok2 ? url : ''; });
    });
  }

  /* carrega a imagem e devolve { carregou, largura } (carregou=false em erro de rede ou tempo esgotado) */
  function medirImagem(url, ms) {
    return new Promise(function (ok) {
      if (!url) { ok({ carregou: false, largura: 0 }); return; }
      var img = new Image();
      var t = setTimeout(function () { img.onload = img.onerror = null; ok({ carregou: false, largura: 0 }); }, ms || 10000);
      img.onload = function () { clearTimeout(t); ok({ carregou: true, largura: img.naturalWidth }); };
      img.onerror = function () { clearTimeout(t); ok({ carregou: false, largura: 0 }); };
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    });
  }

  function testarImagem(url, ms) {
    return new Promise(function (ok) {
      if (!url) { ok(false); return; }
      var img = new Image();
      var t = setTimeout(function () { img.onload = img.onerror = null; ok(false); }, ms || 8000);
      img.onload = function () { clearTimeout(t); ok(img.naturalWidth >= LARGURA_MIN_CAPA && img.naturalHeight > 20); };
      img.onerror = function () { clearTimeout(t); ok(false); };
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    });
  }

  /* Google Books pelo título + autor: pode trazer a capa de OUTRA edição do mesmo livro */
  /* Google Books pelo ISBN: acha a edição exata (mais preciso que o título) */
  function capaGoogleIsbn(isbn) {
    var limpo = String(isbn || '').replace(/[^0-9Xx]/g, '');
    if (limpo.length < 10) return Promise.resolve('');
    var url = 'https://www.googleapis.com/books/v1/volumes?maxResults=5&q=isbn:' + encodeURIComponent(limpo);
    return fetchJsonSeguro(comChave(url), 8000).then(function (d) {
      var itens = (d && d.items) || [];
      for (var i = 0; i < itens.length; i++) {
        var v = itens[i].volumeInfo || {};
        var img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
        if (img) return img.replace(/^http:/, 'https:').replace('&edge=curl', '');
      }
      return '';
    }).catch(function () { return ''; });
  }

  function capaGoogleTitulo(titulo, autor) {
    var lt = limparTitulo(titulo);
    var base = lt.base;
    if (base.length < 3) return Promise.resolve('');
    var sobrenomes = sobrenomesDe(listaAutores(autor, lt.autores));
    var url = 'https://www.googleapis.com/books/v1/volumes?maxResults=20&printType=books&q=' +
      encodeURIComponent('intitle:"' + base + '"');
    return fetchJsonSeguro(comChave(url), 8000).then(function (d) {
      var itens = (d && d.items) || [];
      itens.sort(function (a, b) {   // edições em português primeiro
        return ((b.volumeInfo || {}).language === 'pt') - ((a.volumeInfo || {}).language === 'pt');
      });
      for (var i = 0; i < itens.length; i++) {
        var v = itens[i].volumeInfo || {};
        var img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
        if (!img) continue;
        var t = semAcento(v.title || '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
        if (t.indexOf(base) !== 0) continue;
        if (!autorConfere(v.authors || [], sobrenomes)) continue;
        return img.replace(/^http:/, 'https:').replace('&edge=curl', '');
      }
      return '';
    });
  }

  /* Procura uma capa: 1) Open Library pelo ISBN (mesma edição); 2) Google Books pelo título (edição aproximada).
     Devolve { url, aproximada } — url vazia se nada for encontrado. */
  /* número da capa na Open Library (endereço por número não tem limite de acessos, ao contrário do por ISBN) */
  function capaOpenLibraryPorId(isbn) {
    var l = isbn10Para13(isbn);
    if (!l) return Promise.resolve('');
    return fetchJsonSeguro('https://openlibrary.org/isbn/' + l + '.json', 8000).then(function (d) {
      var ids = (d && d.covers) || [];
      for (var i = 0; i < ids.length; i++) {
        if (ids[i] > 0) return 'https://covers.openlibrary.org/b/id/' + ids[i] + '-L.jpg';
      }
      return '';
    });
  }

  function normalizar(t) {
    return semAcento(t).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  var PALAVRAS_EDICAO = /\b(edicao|edição|serie|série|luxo|especial|capa dura|box|volume|vol|livro|colecao|coleção|ouro|classicos|clássicos|pocket|bolso|ilustrad[ao])\b/i;
  var PARECE_EDITORA = /\b(editora|edicoes|edições|editorial|publica|press|livros|grupo)\b/i;

  /* Títulos da Amazon vêm com sobras: "A Arte da Guerra - Sun Tzu - Edição Luxo". Separa o título e os possíveis autores. */
  function limparTitulo(titulo) {
    var partes = String(titulo || '').split(/\s[-–—|]\s|[(\[]/);
    var principal = partes[0].split(':')[0];
    var autoresNoTitulo = partes.slice(1).map(function (x) { return x.replace(/[)\]]/g, '').trim(); })
      .filter(function (x) { return x && !PALAVRAS_EDICAO.test(semAcento(x)) && x.split(/\s+/).length <= 4; });
    return { base: normalizar(principal), autores: autoresNoTitulo };
  }

  function listaAutores(autor, extras) {
    return String(autor || '').split(/,|;| e | & /).concat(extras || []).map(function (x) { return x.trim(); })
      .filter(function (x) { return x && !PARECE_EDITORA.test(semAcento(x)); });
  }

  function sobrenomesDe(autores) {
    return autores.map(function (n) {
      var p = normalizar(n).split(' ');
      return p[p.length - 1] || '';
    }).filter(function (x) { return x.length > 2; });
  }

  /* compara sobrenomes tolerando grafias diferentes (Tolstói/Tolstoy, Dostoiévski/Dostoevsky) */
  function autorConfere(nomesDoc, sobrenomes) {
    if (!sobrenomes.length) return true;
    var nomes = normalizar(nomesDoc.join(' '));
    if (!/[a-z]/.test(nomes)) return true;   // nome só em outro alfabeto (cirílico, chinês): não dá para comparar
    return sobrenomes.some(function (s) { return nomes.indexOf(s.slice(0, Math.min(5, s.length))) !== -1; });
  }

  /* Open Library pelo título e autor (não precisa de chave). Tenta primeiro o título em português,
     depois uma busca geral, que pode trazer a capa de uma edição estrangeira da mesma obra. */
  function capaOpenLibraryBusca(titulo, autor) {
    var t = limparTitulo(titulo);
    var base = t.base;
    if (base.length < 3) return Promise.resolve('');
    var autores = listaAutores(autor, t.autores).slice(0, 4);
    var sobrenomes = sobrenomesDe(autores);
    var campos = '&fields=title,cover_i,author_name&limit=10';
    function primeiraCapa(docs, exigirTitulo) {
      for (var i = 0; i < docs.length; i++) {
        var d = docs[i];
        if (!(d.cover_i > 0)) continue;
        var td = normalizar(d.title);
        if (exigirTitulo && td.indexOf(base) !== 0) continue;
        if (!autorConfere(d.author_name || [], sobrenomes)) continue;
        if (!sobrenomes.length && td !== base) continue;   // sem autor para conferir: só aceita título idêntico
        return 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-L.jpg';
      }
      return '';
    }
    var tentativas = autores.length ? autores : [''];
    var seq = Promise.resolve('');
    tentativas.forEach(function (a) {   // o primeiro nome pode ser do tradutor: tenta cada autor
      seq = seq.then(function (achou) {
        if (achou) return achou;
        var url = 'https://openlibrary.org/search.json?title=' + encodeURIComponent(base) +
          (a ? '&author=' + encodeURIComponent(a) : '') + campos;
        return fetchJsonSeguro(url, 9000).then(function (d) { return primeiraCapa((d && d.docs) || [], true); });
      });
    });
    if (autores.length) {   // título em português, conferindo o autor pelo resultado (pega grafias diferentes)
      seq = seq.then(function (achou) {
        if (achou) return achou;
        return fetchJsonSeguro('https://openlibrary.org/search.json?title=' + encodeURIComponent(base) + campos, 9000)
          .then(function (d) { return primeiraCapa((d && d.docs) || [], true); });
      });
    }
    return seq.then(function (achou) {
      if (achou || !autores.length) return achou;
      var url = 'https://openlibrary.org/search.json?q=' + encodeURIComponent(base + ' ' + autores.join(' ')) + campos;
      return fetchJsonSeguro(url, 9000).then(function (d) { return primeiraCapa((d && d.docs) || [], false); });
    });
  }

  function buscarCapa(isbn, titulo, autor) {
    // 1º o catálogo do Mercado Livre (foto da edição exata; só no painel online)
    var limpo = String(isbn || '').replace(/[^0-9Xx]/g, '');
    var ml = limpo.length >= 10 ? buscarMl(limpo) : Promise.resolve(null);
    return ml.then(function (m) {
      if (m && !m.falhou && m.capa) return { url: m.capa, aproximada: false, fonte: 'Mercado Livre' };
      return buscarCapaBases(isbn, titulo, autor);
    }, function () { return buscarCapaBases(isbn, titulo, autor); });
  }

  function buscarCapaBases(isbn, titulo, autor) {
    return capaOpenLibraryPorId(isbn).then(function (ol) {
      return provarCapa(ol);
    }).then(function (ol) {
      if (ol) return { url: ol, aproximada: false };
      return capaGoogleIsbn(isbn).then(function (gi) {
        return provarCapa(gi);
      }).then(function (gi) {
        if (gi) return { url: gi, aproximada: false };
        return buscarPorTitulo();
      });
    }).catch(function () { return { url: '', aproximada: false }; });

    function buscarPorTitulo() {
      return capaOpenLibraryBusca(titulo, autor).then(function (u) {
        return provarCapa(u);
      }).then(function (u) {
        if (u) return u;
        return capaGoogleTitulo(titulo, autor);   // Google Books: só funciona quando a cota sem chave estiver liberada
      }).then(function (g) {
        if (g && g.indexOf('covers.openlibrary.org') !== -1) return { url: g, aproximada: true };
        if (!g) return { url: '', aproximada: false };
        return provarCapa(g).then(function (u2) { return { url: u2, aproximada: !!u2 }; });
      });
    }
  }

  /* gênero sugerido pelas bases de livros a partir do ISBN (Google Books primeiro, depois BrasilAPI) */
  function generoPorIsbn(isbn) {
    var limpo = String(isbn || '').replace(/[^0-9Xx]/g, '');
    if (limpo.length < 10) return Promise.resolve('');
    return buscarGoogleBooks(limpo).then(function (g) {
      if (g && g.genero) return g.genero;
      return buscarBrasilApi(limpo).then(function (b) { return (b && b.genero) || ''; });
    }).catch(function () { return ''; });
  }

  /* 1ª fonte de CAPA: catálogo do Mercado Livre (foto da edição exata). Passa pelo servidor do site,
     atrás da senha do painel, porque a chave do ML não pode ficar no navegador. Só funciona no painel online. */
  var MOTIVOS_ML = { 401: 'painel sem senha digitada', 403: 'senha do painel não cadastrada', 404: 'livro não está no catálogo do ML',
    429: 'o ML está pedindo calma (muitas buscas seguidas): espere 1 minuto e clique em buscar capa de novo',
    502: 'o ML recusou a chave (confira ML_CLIENT_SECRET no Cloudflare)', 503: 'chaves do ML não estão no Cloudflare (Runtime variables)' };
  function buscarMl(isbn) {
    if (!/^\/admin/.test(location.pathname) || /^(localhost|127\.|192\.168\.)/.test(location.hostname) || location.protocol === 'file:') {
      return Promise.resolve({ falhou: 'painel local: o ML só funciona em colecionadordelivros.com.br/admin' });
    }
    return fetch('/admin/api/ml-livro?isbn=' + encodeURIComponent(isbn), { credentials: 'same-origin' })
      .then(function (r) {
        if (r.ok) return r.json();
        return { falhou: MOTIVOS_ML[r.status] || ('erro ' + r.status) };
      })
      .catch(function () { return { falhou: 'sem conexão com o servidor' }; });
  }
  C.ultimoStatusMl = '';

  function consultarIsbn(isbn) {
    var limpo = String(isbn || '').replace(/[^0-9Xx]/g, '');
    if (limpo.length < 10) return Promise.resolve(null);
    return buscarMl(limpo).then(function (ml) {
      C.ultimoStatusMl = ml && ml.falhou ? ml.falhou : (ml && ml.capa ? 'ok' : 'sem foto');
      return consultarIsbnBases(limpo).catch(function () { return null; }).then(function (d) {
        if (!ml || ml.falhou || !ml.titulo) {
          if (d && ml && ml.falhou) d.avisoMl = ml.falhou;
          return d;
        }
        // do ML vem a CAPA (foto da edição exata) e o link; título e autor do ML vêm bagunçados
        // ("Orgulho e Preconceito - Edição de Luxo - Austen, Jane - Editora Garnier"), então ficam os das outras bases
        var r = d || {};
        if (!r.titulo) {
          var t = String(ml.titulo).replace(/^livro\s+/i, '').split(/\s[-–]\s/)[0].replace(/,\s*(os|as|o|a)$/i, '');
          r.titulo = t;
        }
        if (!r.autor && ml.autor) r.autor = C.limparAutor(ml.autor.replace(/^([^,]+),\s*(.+)$/, '$2 $1'), ml.editora);
        // as bases misturam tradutor e ilustrador com o autor ("Rick Riordan, Ricardo Gouveia"); o ML lista só o autor:
        // fica só quem o ML confirma
        if (r.autor && ml.autor && /,/.test(r.autor)) {
          var alvoMl = semAcento(ml.autor);
          var confirmados = r.autor.split(/\s*,\s*/).filter(function (n) {
            var partes = semAcento(n).split(/\s+/).filter(function (x) { return x.length > 2; });
            return partes.length && partes.some(function (x) { return alvoMl.indexOf(x) !== -1; });
          });
          if (confirmados.length) r.autor = confirmados.join(', ');
        }
        if (!r.editora && ml.editora) r.editora = ml.editora;
        if (ml.capa) { r.capaUrl = ml.capa; r.capaAproximada = false; }
        r.linkMl = ml.link; r.produtoMl = ml.produto;
        // edição: o nome do produto no ML costuma trazer "Capa Dura", "Edição de Luxo", "Almofadada"...
        try {
          var ed = C.separarEdicao(String(ml.titulo || '').replace(/\s[-–]\s/g, ' - '), '', ml.autor || '').edicao || '';
          if (!ed && /dura/i.test(ml.formato || '')) ed = 'Capa dura';
          if (ed) r.edicao = ed;
        } catch (e) {}
        r.fonte = (d && d.fonte ? d.fonte + ' + ' : '') + 'capa do Mercado Livre';
        if (!r.genero) { try { r.genero = mapearGenero([], r.titulo, r.autor, r.editora); } catch (e) {} }
        return r;
      });
    });
  }

  function consultarIsbnBases(limpo) {
    return buscarBrasilApi(limpo).then(function (res) {
      if (res) res.autor = C.limparAutor(res.autor, res.editora);
      if (res && res.capaUrl && res.autor) return res;
      return buscarOpenLibrary(limpo).then(function (ol) {
        if (res) res.autor = C.limparAutor(res.autor, res.editora);
        var comb = mesclarLivro(res, ol);
        if (comb && comb.capaUrl && comb.autor) return comb;
        return buscarGoogleBooks(limpo).then(function (gb) {
          return mesclarLivro(comb, gb);
        });
      });
    }).then(function (d) {
      if (!d || !d.capaUrl) return d;
      return provarCapa(d.capaUrl).then(function (u) { d.capaUrl = u; return d; });   // recusa capa pequena
    }).then(function (d) {
      if (!d || d.capaUrl) return d;
      return buscarCapa(limpo, d.titulo, d.autor).then(function (c) {
        if (c.url) { d.capaUrl = c.url; d.capaAproximada = c.aproximada; }
        return d;
      });
    });
  }

  /* ---------- "ao vivo": ofertas no ar (sempre) + pessoas navegando agora (só a partir de 3) ----------
     As pessoas são contadas pelo Worker do Cloudflare em /api/ao-vivo, com um código aleatório por aba. */

  Object.assign(C, {
    mapearGenero: mapearGenero,
    generoForte: generoForte,
    consultarIsbn: consultarIsbn,
    generoPorIsbn: generoPorIsbn,
    buscarCapa: buscarCapa,
    setChaveGoogle: setChaveGoogle,
    VERSAO_BUSCA_CAPA: 5,
    provarCapa: provarCapa,
    medirImagem: medirImagem
  });
})();
