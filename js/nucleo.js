/* Colecionador de Livros — funções compartilhadas entre o site (navegador) e o servidor (Cloudflare Worker).
   Sem DOM e sem localStorage: só texto. No navegador vira window.CDHNucleo; no Worker, globalThis.CDHNucleo.
   Carregar ANTES de js/common.js. */
(function (raiz) {
  'use strict';
  function semAcento(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
  /* ---------- edição no título: "Edição de luxo", "(capa dura)" etc. viram selo e saem do título ---------- */
  var EDICOES = [
    [/(?:edi[cç][aã]o|cole[cç][aã]o|vers[aã]o)\s+(de\s+)?luxo(\s+almofadada)?/i, 'Edição de luxo'],
    [/capa\s+almofadada|edi[cç][aã]o\s+almofadada/i, 'Capa almofadada'],
    [/capa\s+dura/i, 'Capa dura'],
    [/edi[cç][aã]o\s+especial(?!\s+de\s+\d)/i, 'Edição especial'],
    [/edi[cç][aã]o\s+(de\s+)?bolso|edi[cç][aã]o\s+pocket/i, 'Edição de bolso'],
    [/edi[cç][aã]o\s+comemorativa/i, 'Edição comemorativa'],
    [/edi[cç][aã]o\s+(de\s+)?colecionador/i, 'Edição de colecionador'],
    [/edi[cç][aã]o\s+ilustrada/i, 'Edição ilustrada'],
    [/edi[cç][aã]o\s+definitiva/i, 'Edição definitiva'],
    [/autografad[oa]/i, 'Autografado'],
    // só saem do título, sem virar selo (não ajudam quem está escolhendo)
    [/brochura|capa\s+(comum|mole|flex[ií]vel)/i, ''],
    [/s[ée]rie\s+ouro/i, ''],
    [/\d+\s*[ªaº]?\s*ed(?:i[cç][aã]o|\.)?(?=\s*\)|\s*$)/i, '']
  ];
  /* "VIDAS SECAS" -> "Vidas Secas" (só mexe se estiver tudo em maiúsculas) */
  var MINUSCULAS = { a: 1, o: 1, e: 1, as: 1, os: 1, de: 1, da: 1, do: 1, das: 1, dos: 1, em: 1, no: 1, na: 1, nos: 1, nas: 1, um: 1, uma: 1, por: 1, para: 1, com: 1, ou: 1 };
  function semCaixaAlta(t) {
    t = String(t || '');
    if (!/[A-ZÀ-Ý]{3,}/.test(t) || t !== t.toUpperCase()) return t;
    return t.toLowerCase().replace(/[^\s\-:]+/g, function (w, i) {
      return (i > 0 && MINUSCULAS[w]) ? w : w.charAt(0).toUpperCase() + w.slice(1);
    });
  }
  /* devolve { titulo, edicao } sem mexer no que não for edição */
  function separarEdicao(titulo, edicao, autor) {
    var t = semCaixaAlta(titulo), achadas = [];
    EDICOES.forEach(function (e) {
      // o trecho pode vir com " - ", ": ", ", " antes, ou entre parênteses
      var re = new RegExp('\\s*[-–—:|,]?\\s*\\(?\\s*(?:' + e[0].source + ')\\s*\\)?', 'i');
      if (re.test(t)) { t = t.replace(re, ''); if (e[1]) achadas.push(e[1]); }
    });
    t = t.replace(/\s*[-–—:|,]\s*$/, '').trim();
    // "A Arte da Guerra - Sun Tzu" quando o autor é Sun Tzu: tira o autor repetido no fim
    if (autor && achadas.length) {
      var a = String(autor).split(',')[0].trim();
      if (a) {
        var reA = new RegExp('\\s*[-–—:|]\\s*' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'i');
        if (reA.test(t) && t.replace(reA, '').trim().length >= 3) t = t.replace(reA, '').trim();
      }
    }
    if (!t || t.length < 2) return { titulo: String(titulo || ''), edicao: edicao || '' };
    var ed = String(edicao || '').trim();
    achadas.forEach(function (x) {
      if (semAcento(ed).indexOf(semAcento(x)) === -1) ed = ed ? ed + ' · ' + x : x;
    });
    // "Edição de luxo" já diz tudo: "Capa dura" junto é redundante
    if (/luxo/i.test(ed) && /capa dura/i.test(ed)) ed = ed.split(/\s*·\s*/).filter(function (x) { return !/^capa dura$/i.test(x.trim()); }).join(' · ');
    return { titulo: t, edicao: ed };
  }

  /* ---------- mesma obra em outra edição: mesmo título principal e mesmo autor ---------- */
  function chaveObra(o) {
    var t = separarEdicao(o.titulo, '', o.autor).titulo;
    t = String(t).split(/\s[-–—:|]\s|:\s|\s\(/)[0];   // tira subtítulo ("A Metamorfose: Die Verwandlung")
    var tk = semAcento(t).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    var a = semAcento(String(o.autor || '').split(',')[0]).replace(/[^a-z ]+/g, ' ').trim().split(/\s+/);
    return tk && a.length ? tk + '|' + a[a.length - 1] : '';
  }
  /* ---------- séries: reconhece sagas conhecidas e "Volume N" sozinho ----------
     cada série: nome, autor (opcional, trecho sem acento) e os títulos na ordem de leitura */
  var SERIES_CONHECIDAS = [
    ['Harry Potter', '', ['pedra filosofal', 'camara secreta', 'prisioneiro de azkaban', 'calice de fogo', 'ordem da fenix', 'enigma do principe', 'reliquias da morte', 'crianca amaldicoada', 'harry potter']],
    ['O Senhor dos Anéis e a Terra-média', 'tolkien', ['hobbit', 'sociedade do anel', 'duas torres', 'retorno do rei', 'senhor dos aneis', 'silmarillion', 'contos inacabados', 'filhos de hurin']],
    ['Jogos Vorazes', 'collins', ['jogos vorazes', 'em chamas', 'a esperanca', 'cantiga dos passaros', 'amanhecer na colheita']],
    ['Empíreo', 'yarros', ['quarta asa', 'chama de ferro', 'tempestade de onix']],
    ['Percy Jackson e os Olimpianos', 'riordan', ['ladrao de raios', 'mar de monstros', 'maldicao do tita', 'batalha do labirinto', 'ultimo olimpiano', 'percy jackson']],
    ['As Crônicas de Nárnia', 'lewis', ['o sobrinho do mago', 'leao a feiticeira', 'o cavalo e seu menino', 'principe caspian', 'peregrino da alvorada', 'a cadeira de prata', 'a ultima batalha', 'narnia']],
    ['Duna', 'herbert', ['duna', 'messias de duna', 'filhos de duna', 'imperador-deus de duna', 'imperador deus de duna', 'hereges de duna', 'casa capitular']],
    ['As Crônicas de Gelo e Fogo', 'martin', ['guerra dos tronos', 'furia dos reis', 'tormenta de espadas', 'festim dos corvos', 'danca dos dragoes', 'fogo e sangue', 'fogo & sangue', 'cavaleiro dos sete reinos']],
    ['Crepúsculo', 'meyer', ['crepusculo', 'lua nova', 'eclipse', 'amanhecer', 'sol da meia-noite', 'sol da meia noite']],
    ['Diário de um Banana', '', ['diario de um banana']],
    ['Corte de Espinhos e Rosas', 'maas', ['corte de espinhos', 'corte de nevoa', 'corte de asas', 'corte de gelo', 'corte de chamas']],
    ['Trono de Vidro', 'maas', ['trono de vidro', 'coroa da meia-noite', 'coroa da meia noite', 'herdeira do fogo', 'rainha das sombras', 'imperio de tempestades', 'torre do alvorecer', 'reino de cinzas']],
    ['A Seleção', 'cass', ['a selecao', 'a elite', 'a escolha', 'a herdeira', 'a coroa']],
    ['Sherlock Holmes', 'doyle', ['estudo em vermelho', 'signo dos quatro', 'escandalo na boemia', 'liga dos cabecas vermelhas', 'liga dos ruivos', 'caso de identidade', 'vale boscombe',
      'cinco sementes de laranja', 'homem da boca torta', 'homem do labio torcido', 'carbunculo azul', 'banda malhada', 'faixa malhada', 'polegar do engenheiro', 'nobre solteirao',
      'coroa de berilos', 'faias acobreadas', 'aventuras de sherlock', 'estrela de prata', 'ritual musgrave', 'tratado naval', 'problema final', 'ultimo caso de sherlock',
      'memorias de sherlock', 'cao dos baskerville', 'casa vazia', 'homens dancantes', 'retorno de sherlock', 'vale do medo', 'ultimo adeus', 'ultima reverencia',
      'arquivo de sherlock', 'casos de sherlock', 'sherlock holmes', 'sherlock']],
    ['Divergente', 'roth', ['divergente', 'insurgente', 'convergente']],
    ['Maze Runner', 'dashner', ['correr ou morrer', 'prova de fogo', 'a cura mortal', 'maze runner']],
    ['Os Instrumentos Mortais', 'clare', ['cidade dos ossos', 'cidade das cinzas', 'cidade de vidro', 'cidade dos anjos caidos', 'cidade das almas perdidas', 'cidade do fogo celestial']],
    ['The Witcher', 'sapkowski', ['o ultimo desejo', 'espada do destino', 'sangue dos elfos', 'tempo do desprezo', 'batismo de fogo', 'torre da andorinha', 'senhora do lago']],
    ['Fundação', 'asimov', ['fundacao']],
    ['O Guia do Mochileiro das Galáxias', 'adams', ['mochileiro das galaxias', 'restaurante no fim do universo', 'o universo e tudo mais', 'ate mais e obrigado pelos peixes', 'praticamente inofensiva']],
    ['Era Uma Vez um Coração Partido', 'garber', ['era uma vez um coracao partido', 'balada do felizes para sempre', 'maldicao do amor verdadeiro']],
    ['Caraval', 'garber', ['caraval', 'lendario', 'finale']],
    ['Melhor do que nos Filmes', 'painter', ['melhor do que nos filmes', 'nao e como nos filmes']],
    ['Bridgerton', 'quinn', ['o duque e eu', 'o visconde que me amava', 'um perfeito cavalheiro', 'os segredos de colin', 'para sir phillip', 'o conde enfeiticado', 'um beijo inesquecivel', 'a caminho do altar', 'bridgerton']],
    ['Mistborn (Nascidos da Bruma)', 'sanderson', ['o imperio final', 'o poco da ascensao', 'o heroi das eras', 'nascidos da bruma', 'mistborn']],
    ['A Crônica do Matador do Rei', 'rothfuss', ['o nome do vento', 'o temor do sabio']]
  ];
  function textoLimpo(t) { return ' ' + semAcento(t).replace(/[^a-z0-9&\- ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' '; }
  /* devolve { serie, ordem } ou null */
  function detectarSerie(o) {
    if (!o || !o.titulo) return null;
    var tit = textoLimpo(o.titulo), aut = semAcento(o.autor || '');
    for (var i = 0; i < SERIES_CONHECIDAS.length; i++) {
      var sdef = SERIES_CONHECIDAS[i];
      if (!sdef[2].length) continue;
      var nomeSerie = textoLimpo(sdef[0]);
      var autorOk = !sdef[1] || aut.indexOf(sdef[1]) !== -1;
      // testa as chaves mais longas primeiro ("messias de duna" antes de "duna"); a ordem de leitura é a da lista
      var idx = sdef[2].map(function (k, n) { return n; }).sort(function (a, b) { return sdef[2][b].length - sdef[2][a].length; });
      for (var q = 0; q < idx.length; q++) {
        var j = idx[q];
        var chave = ' ' + sdef[2][j] + ' ';
        // título curto e genérico ("eclipse", "a elite") só vale com o autor certo; nome da série no título vale sempre
        var achou = tit.indexOf(chave) !== -1 || (chave.length > 14 && tit.indexOf(chave.trim()) !== -1);
        if (achou && (autorOk || (sdef[1] === '' ) || tit.indexOf(nomeSerie.trim()) !== -1)) return { serie: sdef[0], ordem: j + 1 };
      }
    }
    // "Título - Volume 3", "Título Vol. 2", "Título: Livro 1"
    var m = String(o.titulo).match(/^(.{3,}?)\s*[-–:,(]?\s*\b(?:vol(?:ume)?\.?|livro|tomo|parte)\s*(\d{1,3})\b/i);
    if (m) {
      var base = m[1].replace(/[\s\-–:,(]+$/, '').trim();
      if (base.length >= 3) return { serie: base, ordem: Number(m[2]) };
    }
    return null;
  }
  function serieDe(o) {
    if (o && o.serie) return String(o.serie).trim();
    if (o && o.semSerie) return '';
    var d = detectarSerie(o);
    return d ? d.serie : '';
  }


  /* ---------- endereços legíveis (SEO) ---------- */
  function slugify(t, max) {
    var s = semAcento(t).replace(/&/g, ' e ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (max && s.length > max) s = s.slice(0, max).replace(/-[^-]*$/, '');
    return s;
  }
  /* título principal sem selo de edição nem subtítulo: "A Metamorfose: Die Verwandlung (Capa dura)" -> "A Metamorfose" */
  function tituloPrincipal(o) {
    var t = separarEdicao(o.titulo, '', o.autor).titulo;
    return String(t).split(/\s[-–—:|]\s|:\s|\s\(/)[0].trim() || String(o.titulo || '');
  }
  function slugEditora(ed) {
    var w = slugify(String(ed || '').replace(/\s+e\s+(distribuidora|produtora|comercio)\b.*$/i, '')).split('-')
      .filter(function (x) { return !/^(editora|ltda|eireli|sa|s|me|grupo|editorial|edicoes|livros|brasil|br|distribuidora|produtora)$/.test(x); });
    while (w.length > 1 && /^(e|do|da|de|dos|das)$/.test(w[w.length - 1])) w.pop();
    return slugify(w.join('-'), 30);
  }
  /* /livro/o-pequeno-principe-harperkids-capa-dura */
  function slugLivro(o) {
    var partes = [slugify(tituloPrincipal(o), 60), slugEditora(o.editora), slugify(o.edicao || '', 30)];
    return partes.filter(Boolean).join('-').replace(/-+/g, '-') || slugify(o.id);
  }
  function slugObra(o) { return slugify(tituloPrincipal(o), 60) + (o.autor ? '-' + slugify(String(o.autor).split(',')[0], 30) : ''); }

  raiz.CDHNucleo = {
    semAcento: semAcento, EDICOES: EDICOES, semCaixaAlta: semCaixaAlta, separarEdicao: separarEdicao, chaveObra: chaveObra,
    SERIES_CONHECIDAS: SERIES_CONHECIDAS, textoLimpo: textoLimpo, detectarSerie: detectarSerie, serieDe: serieDe,
    slugify: slugify, tituloPrincipal: tituloPrincipal, slugEditora: slugEditora, slugLivro: slugLivro, slugObra: slugObra
  };
})(typeof window !== 'undefined' ? window : globalThis);
