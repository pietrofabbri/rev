/*
 * REV — controllo automatico delle bibliografie.
 * Gira nel browser del visitatore: nessun server, nessun dato conservato.
 * Fonti: cataloghi propri (CSV), Crossref, DataCite (DOI di arXiv, Zenodo…), Google Libri, Open Library, OpenAlex (ritiri),
 * doi.org (il DOI esiste, quando Crossref e DataCite non lo conoscono).
 * Regole: un verde sbagliato è il difetto peggiore, nel dubbio si dice "non lo sappiamo";
 * "non trovato" non significa "inesistente"; se un catalogo non risponde l'esito non è mai "non trovato".
 */
(function(root){
  "use strict";
  var C = (root.REV_CONFIG) || {};

  // ---------- testo ----------
  var STOP = new Set(("the and for with from into una uno gli lo la le il di da del della dei delle degli " +
    "nel nella con per tra fra sul sulla che of in on to an a des les du de et pour par dans der die das und von zu im").split(" "));
  function normalize(s){
    return (s||"").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g,"")
      .replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();
  }
  function tokens(s){ return normalize(s).split(" ").filter(function(w){ return (w.length >= 3 || /^\d+$/.test(w)) && !STOP.has(w); }); }
  // Quota delle parole del titolo trovato che compaiono nel riferimento.
  function titleSimilarity(candidateTitle, ref){
    var t = tokens(candidateTitle); if (!t.length) return 0;
    var r = new Set(tokens(ref));
    return t.filter(function(w){ return r.has(w); }).length / t.length;
  }
  function extractYear(ref){ var m = ref.match(/\b(1[5-9]\d\d|20\d\d)\b/); return m ? parseInt(m[1],10) : null; }
  // DOI anche copiato male: "%2F" al posto della barra, spazio dopo la barra, punteggiatura o parentesi in coda.
  function extractDOI(ref){
    var m = String(ref||"").replace(/(10\.\d{4,9})%2F/ig, "$1/").replace(/(10\.\d{4,9}\/)\s+(?=\S*\d)/, "$1").match(/10\.\d{4,9}\/[^\s"»”“«]+/);
    if (!m) return null;
    var d = m[0].replace(/<\/?[a-z]+>.*$/i,""), prev;
    do { prev = d;
      d = d.replace(/[.,;:\]}'’]+$/,"");
      if (/\)$/.test(d) && d.split(")").length > d.split("(").length) d = d.slice(0, -1);   // la parentesi chiusa può far parte del DOI
      if (/>$/.test(d) && d.split(">").length > d.split("<").length) d = d.slice(0, -1);
    } while (d !== prev);
    return d;
  }
  function isbn13CheckOk(d){
    if (!/^\d{13}$/.test(d)) return false;
    var s = 0; for (var i=0;i<12;i++) s += (+d[i]) * (i%2 ? 3 : 1);
    return (10 - s%10) % 10 === +d[12];
  }
  function isbn10CheckOk(d){
    if (!/^\d{9}[\dX]$/.test(d)) return false;
    var s = 0; for (var i=0;i<10;i++) s += (d[i]==="X" ? 10 : +d[i]) * (10-i);
    return s % 11 === 0;
  }
  function extractISBN(ref){
    var m = ref.match(/ISBN[^0-9]{0,6}([0-9][0-9Xx\-\s]{8,16}[0-9Xx])/i);
    var cand = m ? m[1] : (ref.match(/\b97[89](?:[-\s]?\d){10}\b/) || [null])[0];
    if (!cand) return null;
    var d = cand.replace(/[^0-9Xx]/g,"").toUpperCase();
    if (d.length === 13 && isbn13CheckOk(d)) return d;
    if (d.length === 10 && isbn10CheckOk(d)) return d;
    return null;
  }
  // ---------- lettura del riferimento ----------
  // Stili letti: APA "Eco, U. (1977). Titolo.", autore-data "Eco, Umberto. 1977. Titolo.",
  // MLA "Eco, Umberto. Titolo. Bompiani, 1977.", Vancouver "Rossi M, Bianchi L. Titolo. Rivista. 2020;…",
  // IEEE "M. Rossi, "Titolo," Rivista, 2020", e italiano "Umberto Eco, Titolo, Milano, Bompiani, 1977".
  var PARTICLES = new Set("de di da del della dei degli delle d la lo le van von der den mack mac mc st saint".split(" "));
  var INITIALS = /^(?:[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ]{1,3}|(?:[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][a-z]?\.-?)+)$/;
  function surnameOf(name){
    name = String(name||"").replace(/\(.*?\)/g,"").replace(/\bet al\.?/i,"").trim();
    if (name.indexOf(",") > -1) return name.split(",")[0].trim();
    var w = name.split(/\s+/).filter(Boolean); if (!w.length) return "";
    // "Rossi M" e "ECO U.": le iniziali sono in fondo.
    var e = w.length; while (e > 1 && INITIALS.test(w[e-1])) e--;
    if (e < w.length && (!INITIALS.test(w[0]) || (w[0].indexOf(".") < 0 && w[0].length > w[e].replace(/\./g,"").length))) return w.slice(0, e).join(" ");
    var i = w.length - 1;
    while (i > 0 && PARTICLES.has(w[i-1].toLowerCase().replace(/[’']$/,""))) i--;
    return w.slice(i).join(" ").replace(/^(.{3,})\.$/, "$1");
  }
  var YEAR_PART = /^(1[5-9]\d\d|20\d\d)\.?$/, ROMAN_YEAR = /^M[MDCLXVI]+\.?$/i;
  // Stile "COGNOME, Nome, Titolo…": cognome in maiuscolo seguito dal nome proprio.
  var CAPS_NAME = /^[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ'’\- ]+$/;
  var GIVEN_NAME = /^[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][a-zà-ɏ'’.\-]*(\s+[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][a-zà-ɏ'’.\-]*){0,2}(\s*\((a cura di|ed\.?|eds\.?|cur\.?)\))?$/;
  var ONLY_INITIALS = /^(?:[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][a-z]?\.[\s-]*)+$/;
  var INIT_NAME = /^(?:(?:[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][a-z]?\.[\s-]*)+[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-]+(?:\s+[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-]+)?|[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-]+(?:\s+[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-]+)?\s+(?:[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ]\.[\s-]*)+)$/;
  var EDITOR_TAG = /\s*\((a cura di|ed\.?|eds\.?|cur\.?|curr\.?|hrsg\.?)\)/ig;
  var ANON = /^(AA\.?\s?VV\.?|autori vari|anonimo)$/i;
  var MONTHS = "gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre";
  // Articolo di quotidiano o settimanale: «Titolo», in Testata, 21 novembre 1999
  var NEWSPAPER = new RegExp("[»”\"],?\\s+(?:in\\s+)?[^,]+,\\s*(\\d{1,2}\\s+)(" + MONTHS + ")\\s+(1[89]\\d\\d|20\\d\\d)|»,?\\s+in\\s+[^,]+,\\s*(" + MONTHS + ")\\s+(1[89]\\d\\d|20\\d\\d)", "i");
  function isNewspaper(ref){ return NEWSPAPER.test(ref); }
  function titleCase(s){ return String(s||"").toLowerCase().replace(/(^|[\s'’\-])([a-zà-ɏ])/g, function(_, a, b){ return a + b.toUpperCase(); }); }
  // "Umberto Eco" -> "Eco, Umberto"; "Denis Mack Smith" -> "Mack Smith, Denis"; "Eco, U." resta com'è.
  function lastFirst(name){
    name = String(name||"").replace(EDITOR_TAG,"").replace(/\(.*?\)/g,"").trim();
    if (!name || name.indexOf(",") > -1) return name;
    var sur = surnameOf(name);
    var given = (name.indexOf(sur) === 0 && name.length > sur.length ? name.slice(sur.length) : name.slice(0, name.length - sur.length)).trim();
    return given ? sur + ", " + given : sur;
  }
  // Tutte le parole sono nomi: maiuscola iniziale, particelle, "e", "et al."
  function looksNames(s){
    var w = String(s||"").replace(/\bet al\.?|\be altri\b|\ba cura di\b|\(.*?\)/ig," ").split(/[\s,;&]+/).filter(Boolean);
    return w.length > 0 && w.every(function(x){ return /^[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ]/.test(x) || /^(e|and|et|und|y|dal|dall['’].*|d['’].*)$/.test(x) || PARTICLES.has(x.toLowerCase()); });
  }
  function splitAuthors(head){
    var out = [];
    String(head||"").replace(EDITOR_TAG,"").replace(/^a cura di\s+/i,"").replace(/,?\s*(\bet al\.?|\be altri\b|\be coll\.?|…|\.\.\.)\s*$/i,"")
      .split(/;|&|\s+(?:e|and|et|und)\s+|\s+[-–—]\s+/).forEach(function(piece){
        piece = piece.replace(/^[\s,]+|[\s,]+$/g,""); if (!piece) return;
        var t = piece.split(/\s*,\s*/).filter(Boolean);
        if (t.length > 1 && INIT_NAME.test(t[0]) && !ONLY_INITIALS.test(t[1])) t.forEach(function(x){ out.push(lastFirst(x)); });      // "M. Rossi, L. Bianchi"
        else if (t.length > 1 && t.every(function(x){ return /^\S.*\s[A-Z]{1,3}$/.test(x); })) t.forEach(function(x){ out.push(lastFirst(x)); }); // "Rossi M, Bianchi L"
        else if (t.length > 1) for (var i = 0; i < t.length; i += 2) out.push(t[i] + (t[i+1] ? ", " + t[i+1] : ""));                    // "Rossi, M., Bianchi, L."
        else out.push(lastFirst(piece));
      });
    return out;
  }
  var QUOTED = /«([^»]{3,})»|“([^”]{3,})”|"([^"]{3,})"|(?:^|[\s,(])[‘']([^‘]{8,}?)[’'](?=[,.])/g;
  // Il titolo tra virgolette; se prima c'è "in", tra virgolette c'è la rivista.
  function quotes(r){
    var out = {title:"", at:-1, container:""}, m; QUOTED.lastIndex = 0;
    while ((m = QUOTED.exec(r))){
      var t = (m[1] || m[2] || m[3] || m[4]).replace(/[,.]\s*$/,"").trim(), before = r.slice(0, m.index);
      if (/(^|[\s,])(in|su)\s*:?\s*$/i.test(before)){ if (!out.container) out.container = t; }
      else if (out.at < 0){ out.title = t; out.at = m.index; }
      else if (!out.container) out.container = t;
    }
    return out;
  }
  // Fine del titolo negli stili a punti: ". " oppure "? " e "! " seguiti da maiuscola.
  function firstSentence(s){
    var m = s.match(/^(.+?(?:\.(?=\s)|[?!](?=\s+[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ])))(?:\s+|$)/);
    return (m ? m[1] : s).replace(/\.$/,"").trim();
  }
  function build(style, head, title, year, rest, extra){
    head = String(head||"").trim().replace(/(,\s*(?:[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ]\.[\s-]*)*[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ])$/, "$1.");
    var anon = ANON.test(head), authors = anon ? [] : splitAuthors(head), first = authors[0] || "";
    var o = {author: String(head||"").split(/;|&/)[0].trim(), authors:authors, surname: first ? surnameOf(first) : "", title:String(title||"").replace(/^[\s,.:]+|[\s,]+$/g,"").replace(EDITOR_TAG,"").trim(),
      year: year || null, city:"", publisher:"", container:"", style:style, anon:anon, head:String(head||"").trim()};
    var pub = String(rest||"").match(/^([A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][^.:,;\d]{1,40}):\s*([^.,;\d]{2,60})/);
    if (pub){ o.city = pub[1].trim(); o.publisher = pub[2].trim(); }
    for (var k in (extra||{})) o[k] = extra[k];
    return o;
  }
  function parseRef(ref){
    var r = String(ref||"").replace(/https?:\/\/\S+/g,"").replace(/\b(doi\s*:?\s*)?10\.\d{4,9}\/\S+/ig,"").replace(/\s+/g," ").trim();
    var q = quotes(r), m, title, rest;
    // 1. Anno subito dopo gli autori, tra parentesi: APA e "ECO U. (1977), Titolo, Bompiani, Milano".
    m = r.match(/^(.{2,300}?)\s*,?\s*\((?:[^()]{0,12}\s)?(1[5-9]\d\d|20\d\d)[a-z]?(?:[,\/–-][^()]{0,25})?\)\s*([.,:]?)\s*(.+)$/);
    if (m && !/[«»“”"]|\d{3}|\.\s+[^.,]{25,}/.test(m[1]) && !(m[3] === "," && !looksNames(m[1]) && m[1].split(",").length > 1)){
      rest = m[4];
      if (q.at > -1 && r.indexOf(rest) <= q.at) title = q.title;
      else if (m[3] === ","){
        var cp = rest.replace(/\.$/,"").split(/,\s+/), at = cp.findIndex(function(x, i){ return i > 0 && /^in\s/i.test(x); });
        title = at > 0 ? cp.slice(0, at).join(", ") : cp.length >= 3 ? cp.slice(0, -2).join(", ") : cp[0];
        if (at < 0 && cp.length >= 3) return build("apa", m[1], title, +m[2], "", {publisher:cp[cp.length-2].trim(), city:cp[cp.length-1].trim(), dated:true});
      } else title = firstSentence(rest);
      return build("apa", m[1], title, +m[2], rest.slice(rest.indexOf(title) + title.length).replace(/^[.\s,»”"]+/,""), {container:q.container, dated:true});
    }
    // 2. Titolo tra virgolette: quello che viene prima sono gli autori.
    if (q.at > 0){
      var h = r.slice(0, q.at).replace(/[\s,.:]+$/,""), yh = h.match(/^(.*?)[\s,.]+\(?(1[5-9]\d\d|20\d\d)[a-z]?\)?$/);
      if (yh) h = yh[1];
      var after = r.slice(q.at + q.title.length + 2), cont = q.container || (after.match(/^[\s,.»”"]*in:?\s+([^,]+)/) || after.match(/^[\s,.»”"]*([^,\d]{3,})/) || [])[1] || "";
      var ys = after.replace(/\bpp?\.\s*\d+(\s*[-–—]\s*\d+)?/g," ").match(/\b(1[5-9]\d\d|20\d\d)\b/g);
      return build(CAPS_NAME.test(h.split(",")[0].trim()) ? "it-caps" : "it", capsHead(h), q.title, yh ? +yh[2] : (ys ? +ys[ys.length-1] : extractYear(r)), "", {container:cont.trim(), dated:!!yh});
    }
    // 3. Autore-data senza parentesi: "Eco, Umberto. 1977. Titolo." e "Eco, U. 1977, Titolo, Bompiani".
    m = r.match(/^([^\d«“"]{3,250}?)[.,]?\s+(1[5-9]\d\d|20\d\d)[a-z]?([.,:])\s+(.+)$/);
    if (m && looksNames(m[1]) && tokens(m[4]).length >= 2 && !/^[A-ZÀ-Ý][^.:,]{1,30}:\s[^.]+(1[5-9]|20)\d\d/.test(m[4]) && !/^(pp?\.|ISBN|vol|n\.|ed\.|trad)/i.test(m[4])){
      title = m[3] === "." || !/,/.test(m[4]) ? firstSentence(m[4]) : m[4].split(/,\s+/)[0];
      return build("autore-data", m[1], title, +m[2], m[4].slice(m[4].indexOf(title) + title.length).replace(/^[.\s,]+/,""), {dated:true});
    }
    // 4. Vancouver: "Rossi M, Bianchi L, et al. Titolo. Rivista. 2020;12(3):1-9."
    m = r.match(/^((?:(?:(?:de|di|da|del|della|van|von|der|den|la|le)\s)*[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-]*(?:\s[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-]+|\s(?:de|di|da|del|della|van|von|der))*\s[A-Z]{1,3}(?:,\s*|(?=\.)))+(?:et al)?)\.\s+(.{8,})$/);
    // 5. MLA: "Eco, Umberto. Titolo. Bompiani, 1977."
    if (!m) m = r.match(/^([A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-]+(?:\s[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-]+)?,\s+[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][a-zà-ɏ'’\-]+(?:\s[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ](?:(?=\.)|[a-zà-ɏ]+))?(?:,?\s+(?:and|e|&)\s+[^.,]{3,40}|,\s+et al)?)\.\s+(.{8,})$/);
    if (m){
      title = firstSentence(m[2]); rest = m[2].slice(m[2].indexOf(title) + title.length).replace(/^[.\s]+/,"");
      var yy = rest.match(/\b(1[5-9]\d\d|20\d\d)\b/);
      var o = build("punti", m[1], title, yy ? +yy[1] : null, rest), pb = rest.match(/^([^,:\d]{2,50}),\s*(?:1[5-9]|20)\d\d/);
      if (!o.publisher && pb) o.publisher = pb[1].trim();
      return o;
    }
    // 6. Stile italiano a virgole. "Bompiani, Milano 1977" diventa "Bompiani, Milano, 1977".
    var flip = false;
    var rr = r.replace(/,\s*\d+\s+voll?\.(?=\s*,)/i, "").replace(/,\s*([A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-. ]{1,30}?)\s+((?:1[5-9]|20)\d\d)(?=\s*(?:[.,;(]|$))/, function(_, c, y){ flip = true; return ", " + c + ", " + y; });
    var parts = rr.split(/,\s+/);
    if (parts.length >= 3){
      var ts = 1, headParts = parts[0], caps = false;
      var j = -1;
      for (var k = parts.length - 1; k > 0; k--){ if (YEAR_PART.test(parts[k].trim()) || ROMAN_YEAR.test(parts[k].trim())){ j = k; break; } }
      if (/^a cura di\s/i.test(parts[1])){                                             // "Titolo, a cura di Mario Rossi, Torino, …"
        return build("it", parts[1], parts[0], j > -1 ? parseInt(parts[j],10) || extractYear(r) : extractYear(r), "", cityPub(j, 2));
      }
      if (CAPS_NAME.test(parts[0].trim()) && GIVEN_NAME.test((parts[1]||"").trim())){
        caps = true; ts = 0;
        while (ts + 1 < parts.length && CAPS_NAME.test(parts[ts].trim()) && GIVEN_NAME.test(parts[ts+1].trim())) ts += 2;
      } else if (ONLY_INITIALS.test(parts[1].trim()) || (/^\S+$/.test(parts[0].trim()) && GIVEN_NAME.test(parts[1].trim()) && j >= 5)){
        ts = 2;                                                                       // "Eco, U., Titolo" e "Eco, Umberto, Titolo, Milano, Bompiani, 1977"
        while (ts + 1 < parts.length && ONLY_INITIALS.test(parts[ts+1].trim())) ts += 2;
      } else while (INIT_NAME.test(parts[0].trim()) && ts < parts.length - 2 && INIT_NAME.test(parts[ts].trim())) ts++;   // "M. Rossi, L. Bianchi, Titolo"
      // "Mario Rossi, Anna Bianchi, Titolo, Milano, Bompiani, 1977": altri nomi interi, solo se restano abbastanza parti.
      if (ts === 1 && looksNames(parts[0])) while (j >= ts + 4 && /^\S+(\s\S+){1,2}$/.test(parts[ts].trim()) && looksNames(parts[ts])) ts++;
      headParts = parts.slice(0, ts).join(", ");
      var inAt = -1; for (k = ts + 1; k < parts.length; k++) if (/^in:?\s/i.test(parts[k])){ inAt = k; break; }
      title = inAt > 0 ? parts.slice(ts, inAt).join(", ") : (j >= ts + 3) ? parts.slice(ts, j-2).join(", ") : (parts[ts] || "");
      var y = j > -1 ? parseInt(parts[j], 10) : extractYear(r);
      var ex = inAt > 0 ? {container: q.container || parts[inAt].replace(/^in:?\s+/i,"").trim()} : cityPub(j, ts + 1);
      return build(caps ? "it-caps" : "it", caps ? capsHead(headParts) : headParts, title, isNaN(y) ? extractYear(r) : y, "", ex);
    }
    return build("?", "", "", extractYear(r), "");

    function cityPub(j, from){
      if (j >= from + 2){ var a = parts[j-2].trim(), b = parts[j-1].trim(); if (CITY.test(a) !== CITY.test(b)) flip = CITY.test(b); return flip ? {publisher:a, city:b} : {city:a, publisher:b}; }
      if (j === from + 1 && !/\d/.test(parts[j-1])) return {publisher: parts[j-1].trim()};
      return {};
    }
  }
  // Per capire se è "Milano, Bompiani" o "Bompiani, Milano" (serve solo all'esportazione).
  var CITY = /^(roma(-bari)?|bari|milano|torino|bologna|firenze|napoli|venezia|padova|palermo|genova|ferrara|modena|parma|pisa|siena|verona|trieste|catania|perugia|brescia|bergamo|paris|parigi|london|londra|new york|berlin|berlino|oxford|cambridge|princeton|chicago)$/i;
  function capsHead(h){ return h.split(/,\s*/).map(function(x){ return CAPS_NAME.test(x.trim()) && x.trim().length > 1 && !ONLY_INITIALS.test(x.trim()) && !ANON.test(x.trim()) ? titleCase(x.trim()) : x.trim(); }).join(", "); }
  // Titolo principale: prima di ":" o " - ", senza le date tra parentesi.
  function mainTitle(t){
    t = String(t||"").replace(/\([^)]*\d{4}[^)]*\)/g,"").trim();
    var pieces = t.split(/\s[-–—]\s|:\s|\.\s/);
    for (var i=0;i<pieces.length;i++) if (tokens(pieces[i]).length) return pieces[i].trim();
    return t;
  }
  function cleanTitle(t){ // "<i>", entità e a capo dei cataloghi
    return String(t||"").replace(/<[^>]+>/g,"").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/\s+/g," ").trim();
  }
  // "RETRACTED: …", "RETRACTED ARTICLE: …": non fa parte del titolo. Coi due punti, così "Retraction rates in science" resta un titolo.
  var RETRACTED_TITLE = /^\W*(retracted|withdrawn|retraction)(\s+(article|paper|notice))?\s*:\s*/i;
  function noBrackets(t){ t = t.replace(RETRACTED_TITLE, ""); return t.replace(/\s+\([^)]*\)(?=\s*(?:$|[\s:.,]))/g,"").trim() || t; }   // non tocca "(De)Composition"
  function share(a, b){ // quota delle parole di a presenti in b
    var t = tokens(a), nb = normalize(b);
    // Titoli fatti solo di parole corte ("It"): vale solo la frase intera.
    if (!t.length){ var na = normalize(a); return na && (" " + nb + " ").indexOf(" " + na + " ") > -1 ? 1 : 0; }
    return 1 - missingWords(t, b).length / t.length;
  }
  // Parole assenti dall'altro testo; "multi-lingual" e "multilingual" sono uguali.
  function missingWords(words, text){
    var set = new Set(tokens(text)), glued = normalize(text).replace(/ /g,"");
    return words.filter(function(w, i){
      if (set.has(w)) return false;
      if (w.length >= 7 && glued.indexOf(w) > -1) return false;
      var pair = [(words[i-1]||"") + w, w + (words[i+1]||"")];
      return !pair.some(function(p){ return p.length >= 7 && set.has(p); });
    });
  }
  // Somiglianza nei due sensi: il titolo trovato deve stare nel riferimento
  // e il titolo principale del riferimento deve stare nel titolo trovato.
  // Così un titolo corto ("Documenti", "Garibaldi, Giuseppe") non combacia con tutto.
  function bookSimilarity(candTitle, candSubtitle, ref, parsed){
    parsed = parsed || parseRef(ref);
    // I cataloghi aggiungono collana ed edizione tra parentesi: "(Economica Laterza) (Italian Edition)".
    candTitle = noBrackets(cleanTitle(candTitle));
    if (!candTitle) return 0;
    var cMain = candTitle.split(/:\s|\s[-–—]\s/)[0];
    var a = Math.max(share(candTitle, ref), share(cMain, ref));
    if (!parsed.title) return a;
    return Math.min(a, share(mainTitle(parsed.title), candTitle + " " + cleanTitle(candSubtitle)));
  }

  // ---------- dal testo incollato alle voci ----------
  var HEADING = /^(bibliografia|sitografia|filmografia|riferimenti|references|works cited|bibliography|opere (citate|consultate)|fonti|monografie|articoli|testi citati)\b[^,.\d]{0,30}[:.]?$/i;
  var NUMBERED = /^\s*(?:\[(\d{1,3})\]|\((\d{1,3})\)|(\d{1,3})[.)])\s+/;
  var ANY_YEAR = /\b(1[5-9]\d\d|20\d\d)\b/;
  var ENTRY = /^(?:[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-]+(?:\s[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ'’\-.]*){0,3}\s*[,(]|(?:[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ]\.\s?-?)+[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ]|AA\.?\s?VV|[—–_-]{2,}|(?:Id|Ead|Idem)\b)/;
  var CONTAINER = /^(in\s|proceedings|findings|transactions|journal|rivista|atti\s|annali|quaderni|università|university|[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ][A-Za-zÀ-ɏ\- ]{2,20}:\s)/i;
  function cleanLine(l){ return l.replace(/^\s*(\[\d{1,3}\]|\(\d{1,3}\)(?=\s)|\d{1,3}[.)](?=\s)|[-•*·▪](?=\s))\s*/,"").trim(); }
  function continues(prev, line, gap){
    if (/^[a-zà-ɏ]/.test(line) && !/^(de|di|da|del|della|van|von|d['’])\s*[A-ZÀ-ÝĆČĐĞİŁŃŌŐŘŚŞŠŹŻŽ]/.test(line)) return true;
    if (gap) return false;
    if (/(10\.\d{4,9}\/|https?:)\S*[\/\-_]$/.test(prev) || /[a-zà-ɏ]-$/.test(prev)) return true;
    if (/^(https?:\/\/|doi\b|10\.\d{4,9}\/|[(,;:&»”]|pp?\.\s*\d|vol\.|ISBN)/i.test(line)) return true;
    // Virgolette aperte e non chiuse, o autori ancora in elenco ("… and D.").
    if (/[«“][^»”]*$/.test(prev) || prev.split('"').length % 2 === 0 || /[\s,(][‘'][A-ZÀ-Ý0-9](?:[^'’]|['’](?=[a-z]))*$/.test(prev) || (/(^|[\s.])[A-Z]\.$/.test(prev) && !ANY_YEAR.test(prev))) return true;
    if (/^\d{4}[:;,.]/.test(line) || /\b(the|dei|degli|delle)\s\d{4}$/.test(prev)) return true;
    // "Linguistics, 2025, pp. 1-9" non è l'inizio di una voce: dopo la virgola non c'è un nome.
    var starts = ENTRY.test(line) && !/^[^,(]{2,60}[,(]\s*(\d|pp?\.|vol|n\.|no\.)/i.test(line) || /^[^,(]{2,60}\(\d{4}/.test(line), hasYear = ANY_YEAR.test(line);
    if (starts && hasYear && ANY_YEAR.test(prev)) return false;
    if (/([,:;&]|\s(e|and|di|del|della|in|the|of|a|il|la|for|with|per|con))$/i.test(prev)) return true;
    if (!starts && (!hasYear || !/[.)»”"\d]$/.test(prev) || CONTAINER.test(line))) return true;
    if (!ANY_YEAR.test(prev) && hasYear && (!starts || !/[.)»”"\d]$/.test(prev))) return true;
    return !hasYear && !/[.)»”"\d]$/.test(prev);
  }
  function glue(prev, line){
    if (/(10\.\d{4,9}\/|https?:)\S*[\/\-_.]$/.test(prev)) return prev + line;
    if (/[a-zà-ɏ]-$/.test(prev) && /^[a-zà-ɏ]/.test(line)) return prev.slice(0, -1) + line;
    return prev + " " + line;
  }
  // Voci pulite. `info.saltate` conta le righe troppo corte per essere un riferimento.
  function splitRefs(text, info){
    var raw = String(text||"").replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g,"").replace(/[\u00a0\u2000-\u200a\u202f\t]/g," ").replace(/[\u2028\u2029\u000b\f]/g,"\n").normalize("NFC").split(/\r\n|\r|\n/);
    var lines = [], gap = true;
    raw.forEach(function(l){
      var t = l.replace(/\s+/g," ").trim();
      if (!t){ gap = true; return; }
      if (HEADING.test(t) || /^(pag(ina|\.)?\s*)?[\divxlc]{1,5}$/i.test(t)) { gap = true; return; }
      var n = t.match(NUMBERED);
      lines.push({t:t, n: n ? +(n[1] || n[2] || n[3]) : null, gap:gap}); gap = false;
    });
    // Elenco numerato: i numeri crescono di uno alla volta, le righe senza numero continuano la voce.
    var nums = lines.filter(function(l){ return l.n != null; });
    var numbered = nums.length >= 2 && lines[0].n != null && nums.every(function(l, i){ return !i || l.n === nums[i-1].n + 1; });
    var out = [];
    lines.forEach(function(l, i){
      var bullet = /^[•*·▪-]\s/.test(l.t), t = cleanLine(l.t), prev = out[out.length-1];
      if (prev && (numbered ? l.n == null : (l.n == null && !bullet && continues(prev, l.t, l.gap)))) out[out.length-1] = glue(prev, l.t);
      else if (t) out.push(t);
    });
    // Parole spezzate a fine riga nel PDF: "Interna- tional". Resta "pre- and post-".
    out = out.map(function(t){ return t.replace(/([a-zà-ɏ]{2,})-\s+(?!(?:e|ed|o|and|or|und|to)\s)([a-zà-ɏ]{2,})/g, "$1$2"); });
    var good = out.filter(function(t){ return t.length >= 15; });
    if (info) info.saltate = out.length - good.length;
    // "———, Titolo" e "Id., Titolo": stesso autore della voce prima.
    good.forEach(function(t, i){
      var m = t.match(/^(?:[—–_-]{2,}|(?:Id|Ead|Idem|Eadem)\b\.?)\s*[.,]?\s*/); if (!m || !i) return;
      var head = parseRef(good[i-1]).head; if (!head) return;
      var tail = t.slice(m[0].length);
      good[i] = head + (/^\(/.test(tail) ? " " : ", ") + tail;
    });
    return good;
  }

  // Parole intere: "Lin" non deve combaciare con "Linguistics".
  function hasWords(name, text){
    var f = plain(name);
    return !!f && (" " + plain(text) + " ").indexOf(" " + f + " ") !== -1;
  }
  // Lettere che NFD non scompone: "Łoś" e "Los", "Sørensen" e "Sorensen" sono la stessa persona.
  var LETTERS = {"ł":"l","ø":"o","đ":"d","ð":"d","ı":"i","ß":"ss","æ":"ae","œ":"oe","þ":"th"};
  function plain(s){ return normalize(String(s||"").toLowerCase().replace(/[łøđðıßæœþ]/g, function(c){ return LETTERS[c]; })); }
  // Dove cercare gli autori: nella parte iniziale e dopo "a cura di"; se manca, ovunque tranne nel titolo.
  // Così "Long" non combacia con "Long Papers", né "Garibaldi" con "Vita di Garibaldi".
  function authorText(ref, p){
    p = p || parseRef(ref);
    var editors = (String(ref).match(/(?:a cura di|edited by|ed\. by|eds?\.|hrsg\. von)\s+[^,.()]{3,80}|[^,.()]{3,60}\s\((?:a cura di|eds?\.?|cur\.?|curr\.?)\)/ig) || []).join(" | ");
    if (p.head && !p.anon) return p.head + (editors ? " | " + editors : "");
    var at = p.title ? ref.indexOf(p.title) : -1;
    return at > -1 ? ref.slice(0, at) + " | " + ref.slice(at + p.title.length) : ref;
  }
  function authorMatch(names, ref, p){
    var where = authorText(ref, p);
    return names.some(function(n){ return plain(n).length >= 2 && hasWords(n, where); });
  }

  // ---------- dati diversi dal catalogo ----------
  // L'opera c'è, ma titolo, anno, autori o pagine del riferimento non sono quelli registrati.
  // È una nota accanto all'esito, non un giallo: anche i cataloghi sbagliano, soprattutto le pagine (R-61).
  // Non confronta rivista o convegno, editore e città.
  function pageRange(a, b){ // "123-30" vale 123-130
    if (b.length < a.length) b = a.slice(0, a.length - b.length) + b;
    return parseInt(a,10) + "-" + parseInt(b,10);
  }
  function refPages(ref){
    var r = ref.replace(/https?:\/\/\S+/g," ").replace(/10\.\d{4,9}\/\S+/g," ").replace(/ISBN[\s\d\-Xx:]+/gi," "), out = [], m;
    var re = /(?:\bpp?\.\s*|\d\)?\s*[,:]\s*)(\d{1,6})\s*[-–—]{1,2}\s*(\d{1,6})(?![\d\-–—])/g;
    while ((m = re.exec(r))) out.push(pageRange(m[1], m[2]));
    return out;
  }
  function isBook(meta){ return /book|monograph/.test(meta.type || "") && meta.type !== "book-chapter"; }
  function refYears(ref, p){
    if (p.dated && p.year) return [p.year];
    var at = p.title ? ref.indexOf(p.title) : -1;
    var rest = (at > -1 ? ref.slice(at + p.title.length) : ref).replace(/https?:\/\/\S+|10\.\d{4,9}\/\S+|ISBN[\s\d\-Xx:]+|\bpp?\.\s*\d+(\s*[-–—]\s*\d+)?|:\s*\d+\s*[-–—]\s*\d+/g, " ");
    // "Proceedings of the 2025 Conference": quell'anno fa parte del nome, se ce n'è un altro.
    var named = rest.replace(/\b(1[5-9]\d\d|20\d\d)(?=\s+[A-ZÀ-Ý][a-zà-ÿ])/g, " "), re = /\b(1[5-9]\d\d|20\d\d)\b/g;
    var out = (named.match(re) || rest.match(re) || []).map(Number);
    return out.length ? out : (p.year ? [p.year] : []);   // "MCMXI"
  }
  function differences(ref, meta){
    var out = [];
    if (!meta) return out;
    var p = parseRef(ref), book = isBook(meta);
    // Titolo: parole in più o in meno. Nei libri il sottotitolo spesso manca da una delle due parti.
    var ct = cleanTitle(meta.title), noPar = noBrackets(ct);
    if (ct && p.title){
      var lost = book ? [] : missingWords(tokens(noPar), ref);
      var extra = missingWords(tokens(book ? mainTitle(p.title) : p.title), ct + " " + (meta.subtitle || "") + " " + (meta.container || ""));
      // Manca solo la fine (sottotitolo tolto): nota. Manca una parola in mezzo ("non", "not") o ce n'è una in più: può essere un'altra opera.
      var all = tokens(noPar), tail = lost.length && lost.join(" ") === all.slice(-lost.length).join(" ");
      if (lost.length || extra.length) out.push({field:"titolo", other: extra.length > 0 || !!(lost.length && !tail), text:"titolo «" + ct + "» nel catalogo"});
    }
    // Anno: online e a stampa possono differire, basta che torni uno dei due.
    var years = (meta.years && meta.years.length ? meta.years : [meta.year]).filter(Boolean), mine = refYears(ref, p);
    if (!meta.yearsPartial && years.length && mine.length && !years.some(function(y){ return mine.indexOf(y) > -1; }))
      out.push({field:"anno", text:"anno " + years[0] + " nel catalogo, " + mine[mine.length-1] + " nel riferimento" + (book ? " (può essere un'altra edizione)" : "")});
    // Autori: solo persone, cioè nomi con la virgola "Cognome, Nome".
    var where = authorText(ref, p);
    var people = (meta.authors||[]).filter(function(a){ return a.indexOf(",") > 0; }).map(function(a){ return a.split(",")[0].trim(); })
      .filter(function(s){ return plain(s); });
    if (/\bAA\.?\s?VV\b|autori vari/i.test(ref)) people = [];
    else if (/\bet al\b|\be altri\b|\be coll\b|…|\.\.\./i.test(where)) people = people.slice(0, 1);
    // Due autori con lo stesso cognome nel catalogo devono essere due anche nel riferimento.
    var padded = " " + plain(where).replace(/ /g, "  ") + " ", seen = {};
    var missing = people.filter(function(s){
      var f = plain(s); seen[f] = (seen[f] || 0) + 1;
      return padded.split(" " + f.replace(/ /g, "  ") + " ").length - 1 < seen[f];
    });
    // Nei libri i cataloghi mettono tra gli autori anche curatori e traduttori: basta che ne torni uno.
    if (book && missing.length < people.length) missing = [];
    if (missing.length)
      out.push({field:"autori", text:(missing.length === 1 ? "autore" : "autori") + " nel catalogo ma non nel riferimento: " +
        missing.slice(0,3).join(", ") + (missing.length > 3 ? " e altri " + (missing.length - 3) : "")});
    var cp = String(meta.pages||"").match(/^\s*(\d{1,6})\s*[-–—]\s*(\d{1,6})(?!\d)/), rp = refPages(ref);
    if (cp && rp.length && rp.indexOf(pageRange(cp[1], cp[2])) === -1)
      out.push({field:"pagine", text:"pagine " + pageRange(cp[1], cp[2]) + " nel catalogo, " + rp[rp.length-1] + " nel riferimento"});
    return out;
  }
  // Un ISBN scritto ma impossibile: cifra di controllo sbagliata o cifre mancanti.
  function badISBN(ref){ return /ISBN[^0-9]{0,12}\d[\d\-\s]{5,}/i.test(ref) && !extractISBN(ref); }
  // Note e limiti in coda all'esito. I limiti dicono che cosa NON è stato controllato.
  function finish(res, ref){
    if (!res || res.finished) return res;
    res.finished = true;
    if (res.state === "verde"){
      var d = differences(ref, res.meta);
      if (d.length){
        res.diff = d;
        res.found += " <strong>Dati diversi dal catalogo:</strong> " + esc(d.map(function(x){ return x.text; }).join("; ")) + ".";
        // Una parola del titolo che il catalogo non ha ("liver" al posto di "lung") può voler dire un'altra opera.
        if (d.some(function(x){ return x.other; })) res.state = "giallo";
        if (d.length === 1 && d[0].field === "pagine") res.found += " Le pagine del catalogo a volte sono sbagliate: guarda la prima pagina dell'articolo.";
      }
    }
    if (res.limits && res.limits.length && res.state !== "rosso")
      res.found += " <strong>Non controllato:</strong> " + esc(res.limits.join("; ")) + ".";
    if (badISBN(ref) && res.state !== "errore"){
      if (res.state === "verde") res.state = "giallo";
      res.found += " <strong>L'ISBN indicato non è valido:</strong> ha una cifra sbagliata o mancante.";
    }
    return res;
  }
  function lastName(full){ var p = String(full||"").replace(/,.*$/,"").trim().split(/\s+/); return p[p.length-1] || ""; }
  function familyFromCatalog(s){ // "Eco, Umberto; Rossi, Mario" -> ["Eco","Rossi"]
    return String(s||"").split(/[;|]/).map(function(a){ return a.indexOf(",") > -1 ? a.split(",")[0].trim() : lastName(a); }).filter(Boolean);
  }
  /* Il giudizio. Verde solo con titolo E autore: titolo e anno uguali non bastano,
     perché titoli comuni ("Machine learning in medicine") esistono decine di volte.
     Senza autore da una delle due parti decide l'anno, e solo se il titolo non è generico. */
  function judge(sim, aMatch, yMatch, ctx){
    ctx = ctx || {};
    var refTitleWords = ctx.words == null ? 9 : ctx.words;
    if (sim >= 0.85){
      if (aMatch) return ctx.unread && refTitleWords < 4 ? "giallo" : "verde";
      if (ctx.anon && yMatch && refTitleWords >= 3) return "verde";
      if (refTitleWords >= 3 || (yMatch && ctx.noAuthors)) return "giallo";
      return null;
    }
    return sim >= 0.6 && aMatch ? "giallo" : null;
  }
  // Che cosa non torna, detto a parole.
  function partial(sim, aM, yM, year, candYear, noAuthors){
    if (sim >= 0.85 && !aM) return noAuthors ? " Il titolo coincide, ma il catalogo non indica gli autori: apri la scheda e confronta."
      : " <strong>Esiste un'opera con questo titolo, ma di altri autori:</strong> può essere un'altra opera, oppure gli autori del riferimento sono sbagliati.";
    var d = ["titolo"]; if (year && candYear && !yM) d.push("anno");
    return " Corrispondenza parziale: verificare " + d.join(" e ") + ".";
  }
  function assess(title, subtitle, names, candYears, ref, parsed){
    var year = parsed.year || extractYear(ref), sim = bookSimilarity(title, subtitle, ref, parsed);
    names = names.filter(Boolean);
    var aM = authorMatch(names, ref, parsed);
    var yM = !!(year && candYears.some(function(y){ return y && Math.abs(y - year) <= 1; }));
    var ctx = {anon: parsed.anon || !!(parsed.title && !parsed.surname), noAuthors: !names.length, unread: !parsed.title, words: tokens(!parsed.title ? cleanTitle(title) : share(parsed.title, cleanTitle(title) + " " + cleanTitle(subtitle)) >= 0.85 ? parsed.title : mainTitle(parsed.title)).length};
    // Anno esatto a parità del resto: sceglie l'edizione giusta tra più schede uguali.
    var exact = candYears.indexOf(year) > -1;
    return {sim:sim, aM:aM, yM:yM, year:year, noAuthors:!names.length, state:judge(sim, aM, yM, ctx), score: sim + (aM ? .4 : 0) + (yM ? .1 : 0) + (exact ? .1 : 0)};
  }
  function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  function link(url, text){ return /^https?:\/\//i.test(url||"") ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(text) + "</a>" : esc(text); }

  // ---------- rete ----------
  // Poche richieste alla volta per catalogo (l'ultimo numero): Crossref ne vuole una sola. Se un catalogo dice "troppe richieste" (429) si aspetta
  // sempre di più; dopo tre attese non lo si interroga più per questo controllo, e l'esito è "non verificato".
  // Nel browser il 429 di Crossref arriva come errore di rete generico: per questo i due casi si trattano allo stesso modo.
  var HOSTS = [[/crossref\.org/,"Crossref",300,1],[/datacite\.org/,"DataCite",150,1],[/googleapis\.com/,"Google Libri",100,2],[/openlibrary\.org/,"Open Library",350,2],[/openalex\.org/,"OpenAlex",100,2],[/doi\.org/,"doi.org",150,1]];
  var net;
  function resetNet(){ net = {hosts:{}, stopped:false, ctls:[], onWait:null}; }
  resetNet();
  function hostOf(url){
    var h = HOSTS.filter(function(x){ return x[0].test(url.split("?")[0]); })[0] || [null, "un catalogo", 0, 1];
    return net.hosts[h[1]] || (net.hosts[h[1]] = {name:h[1], gap:h[2], tails:new Array(h[3]).fill(Promise.resolve()), turn:0, closed:false, fails:0});
  }
  function withPolite(url){
    if (!C.politeEmail || !/crossref|openalex/.test(url)) return url;
    return url + (url.indexOf("?") > -1 ? "&" : "?") + "mailto=" + encodeURIComponent(C.politeEmail);
  }
  async function sleep(ms, n){
    while (ms > 0 && !(n && n.stopped)){ var s = Math.min(ms, 250); await new Promise(function(r){ setTimeout(r, s); }); ms -= s; }
  }
  function netError(host, why){ var e = new Error(host.name + ": " + why); e.catalog = host.name; return e; }
  function getJSON(url, opts){
    var h = hostOf(url), n = net;
    var k = h.turn++ % h.tails.length, job = h.tails[k].then(function(){ return ask(url, opts || {}, h, n); });
    h.tails[k] = job.catch(function(){});
    return job;
  }
  // opts.missingOk: il 404 vuol dire "non registrato". opts.shape: una risposta senza i campi attesi è un guasto, non un "non trovato".
  async function ask(url, opts, h, n){
    var fast = C.retryDelayMs === 0, waits = fast ? [0,0,0] : (C.waitsMs || [2000, 6000, 15000]);
    // Vale la pena aspettare a lungo solo i cataloghi che dicono se l'opera esiste.
    if (!/^(Crossref|Open Library)$/.test(h.name)) waits = waits.slice(0, 1);
    var slow = 0, broken = 0;
    for (;;){
      if (n.stopped) throw netError(h, "interrotto");
      if (h.closed) throw netError(h, "non interrogato");
      var ctl = typeof AbortController !== "undefined" ? new AbortController() : null, late = false;
      var timer = ctl ? setTimeout(function(){ late = true; ctl.abort(); }, C.timeoutMs || 12000) : null;
      if (ctl) n.ctls.push(ctl);
      var status = 0, retryAfter = 0;
      try {
        var o = {headers:{Accept:"application/json"}}; if (ctl) o.signal = ctl.signal;
        var res = await root.fetch(withPolite(url), o);
        status = res.status;
        if (status === 404 && opts.missingOk){ h.fails = 0; return null; }
        if (res.ok){
          var body = await res.json();
          if (opts.shape && !opts.shape(body)) throw new Error("risposta incompleta");
          h.fails = 0;
          if (!fast) await sleep(h.gap, n);
          return body;
        }
        retryAfter = res.headers && res.headers.get ? parseInt(res.headers.get("Retry-After"), 10) * 1000 || 0 : 0;
      } catch(e){ if (status === 429) status = 429; else if (status) status = 599; }
      finally { if (timer) clearTimeout(timer); if (ctl) n.ctls.splice(n.ctls.indexOf(ctl), 1); }
      if (n.stopped) throw netError(h, "interrotto");
      var busy = status === 429 || (status === 0 && !late), google = h.name === "Google Libri";
      if (busy && !(google && status === 429) && slow < waits.length){
        var ms = Math.min(Math.max(waits[slow++], retryAfter), 30000);
        if (n.onWait && ms) n.onWait(h.name, ms);
        await sleep(fast ? 0 : ms, n);
        continue;
      }
      if (busy || (google && status === 403)){ h.closed = true; throw netError(h, "troppe richieste"); }
      if ((status >= 500 || late) && broken++ < 1){ await sleep(C.retryDelayMs == null ? 800 : C.retryDelayMs, n); continue; }
      if (++h.fails >= 2) h.closed = true;       // due riferimenti di fila senza risposta: non facciamo aspettare per gli altri
      throw netError(h, "HTTP " + status);
    }
  }

  // ---------- cataloghi propri (CSV) ----------
  function parseCSV(text){
    var rows = [], row = [], f = "", q = false;
    for (var i=0;i<text.length;i++){
      var c = text[i];
      if (q){
        if (c === '"' && text[i+1] === '"'){ f += '"'; i++; }
        else if (c === '"') q = false;
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ","){ row.push(f); f = ""; }
      else if (c === "\n" || c === "\r"){
        if (c === "\r" && text[i+1] === "\n") i++;
        row.push(f); f = ""; if (row.some(function(x){ return x.trim(); })) rows.push(row); row = [];
      } else f += c;
    }
    row.push(f); if (row.some(function(x){ return x.trim(); })) rows.push(row);
    if (!rows.length) return [];
    var head = rows.shift().map(function(h){ return h.trim().toLowerCase(); });
    return rows.map(function(r){ var o = {}; head.forEach(function(h,i){ o[h] = (r[i]||"").trim(); }); return o; });
  }
  var catalogsPromise = null;
  function loadCatalogs(){
    if (catalogsPromise) return catalogsPromise;
    var list = C.localCatalogs || [];
    catalogsPromise = Promise.all(list.map(async function(cat){
      try {
        var res = await root.fetch(cat.url);
        if (!res.ok) return {label:cat.label, rows:[]};
        return {label:cat.label, rows: parseCSV(await res.text())};
      } catch(e){ return {label:cat.label, rows:[]}; }
    }));
    return catalogsPromise;
  }
  async function checkLocal(ref){
    var cats = await loadCatalogs(), isbn = extractISBN(ref), parsed = parseRef(ref), best = null;
    cats.forEach(function(cat){
      cat.rows.forEach(function(r){
        var rIsbn = (r.isbn||"").replace(/[^0-9Xx]/g,"").toUpperCase(), same = !!(isbn && isbn === rIsbn);
        var a = assess(r.titolo, "", familyFromCatalog(r.autore), [parseInt(r.anno,10) || null], ref, parsed);
        var state = same ? (a.sim >= 0.6 ? "verde" : "giallo") : a.state, score = a.score + (same ? 1 : 0);
        if (state && (!best || score > best.score)) best = {state:state, score:score, r:r, label:cat.label};
      });
    });
    if (!best) return null;
    var r = best.r;
    var found = esc(best.label) + ": " + link(r.link, r.titolo) + (r.autore ? " di " + esc(r.autore) : "") +
      " (" + esc([r.editore, r.anno].filter(Boolean).join(", ")) + ").";
    if (best.state === "giallo") found += " Corrispondenza parziale: controllare i dati.";
    return {state:best.state, found:found, source:"locale", meta:{source:best.label, type:"book", title:r.titolo,
      authors: String(r.autore||"").split(/;|\|/).map(function(a){ return lastFirst(a.trim()); }).filter(Boolean),
      year: parseInt(r.anno,10) || null, publisher:r.editore || "", isbn:(r.isbn||"").replace(/[^0-9Xx]/g,""), url:r.link || ""}};
  }

  // ---------- Crossref e OpenAlex ----------
  function yearOf(it){
    var p = (it.issued && it.issued["date-parts"] && it.issued["date-parts"][0]) || [];
    return p[0] || null;
  }
  function yearsOf(it){ // anno di riferimento, poi a stampa e online
    var out = [];
    ["issued","published-print","published-online"].forEach(function(k){
      var y = it[k] && it[k]["date-parts"] && it[k]["date-parts"][0] && it[k]["date-parts"][0][0];
      if (y && out.indexOf(y) === -1) out.push(y);
    });
    return out;
  }
  // true, false, oppure null: non lo sappiamo.
  async function checkRetraction(doi, title){
    if (RETRACTED_TITLE.test(cleanTitle(title))) return true;
    try {
      var w = await getJSON("https://api.openalex.org/works/doi:" + encodeURIComponent(doi) + "?select=is_retracted", {missingOk:true});
      return w && typeof w.is_retracted === "boolean" ? w.is_retracted : null;
    } catch(e){ return null; }
  }
  var NO_RETRACTION = "se l'articolo è stato ritirato";
  // DOI trovato: stesse regole della ricerca, più severe sul titolo mancante.
  function judgeDOI(base, title, subtitle, names, years, ref, source, meta){
    var p = parseRef(ref), t = cleanTitle(title), res = {source:source, meta:meta};
    if (!t){ res.state = "giallo"; res.found = base + " Il catalogo non riporta il titolo: apri il link e confronta."; return res; }
    var a = assess(t, subtitle, names, years, ref, p);
    var whole = tokens(t).length >= 4 && share(t, ref) >= 0.85;     // titolo intero dentro il riferimento, anche se la lettura dello stile è fallita
    var same = a.sim >= 0.85 || (whole && a.aM && a.yM);
    if (same && (a.aM || (a.noAuthors && a.yM) || !authorText(ref, p).trim() || (p.style === "?" && a.yM && tokens(t).length >= 4))) res.state = "verde";
    else if (a.sim >= 0.6 && a.aM && a.yM) res.state = "verde";       // titolo un po' diverso: lo dice la nota
    else res.state = "giallo";
    res.found = base;
    if (res.state === "giallo") res.found += same ? partial(1, a.aM, a.yM, a.year, years[0], a.noAuthors)
      : a.sim >= 0.6 && a.aM ? partial(a.sim, true, a.yM, a.year, years[0]) : " Il titolo nel riferimento sembra diverso da quello registrato.";
    return res;
  }
  // DOI non registrati in Crossref ma in DataCite (arXiv, Zenodo, molti archivi di dati e tesi).
  async function checkDataCite(doi, ref){
    var d = await getJSON("https://api.datacite.org/dois/" + encodeURIComponent(doi), {missingOk:true});
    if (!d || !d.data) return null;
    var at = d.data.attributes || {}, title = cleanTitle(((at.titles||[])[0]||{}).title);
    var meta = {source:"DataCite", type: ((at.types||{}).resourceTypeGeneral === "JournalArticle" ? "journal-article" : ""), title:title,
      authors:(at.creators||[]).map(function(c){ return c.familyName ? c.familyName + (c.givenName ? ", " + c.givenName : "") : (c.name || ""); }).filter(Boolean),
      year: at.publicationYear || null, publisher: at.publisher && (at.publisher.name || at.publisher) || "", doi: doi, url: at.url || ""};
    var base = "DOI registrato in DataCite: " + link("https://doi.org/" + doi, title || doi) + " (" + (at.publicationYear || "anno n.d.") + ").";
    return judgeDOI(base, title, "", familyFromCatalog(meta.authors.join(";")), [parseInt(at.publicationYear,10)], ref, "datacite", meta);
  }
  function crossrefMeta(it){
    return {source:"Crossref", type:it.type || "", title:cleanTitle((it.title||[""])[0]), subtitle:cleanTitle((it.subtitle||[""])[0]), year:yearOf(it), years:yearsOf(it),
      authors:(it.author||[]).map(function(a){ return a.family ? a.family + (a.given ? ", " + a.given : "") : (a.name || ""); }).filter(Boolean),
      container:cleanTitle((it["container-title"]||[""])[0]), volume:it.volume || "", issue:it.issue || "", pages:it.page || "",
      publisher:it.publisher || "", doi:it.DOI || ""};
  }
  function families(it){ return (it.author||[]).map(function(a){ return a.family || a.name || ""; }); }
  async function checkCrossrefDOI(doi, ref){
    var data = await getJSON("https://api.crossref.org/works/" + encodeURIComponent(doi), {missingOk:true, shape:function(j){ return !!(j && j.message); }});
    if (!data) return null;
    var it = data.message, meta = crossrefMeta(it), gone = await checkRetraction(doi, meta.title);
    var base = "DOI registrato: " + link("https://doi.org/" + doi, meta.title || doi) + " (" + (yearOf(it) || "anno n.d.") + ").";
    if (gone) return {state:"rosso", found: base + " <strong>Risulta ritirato (retracted).</strong>", source:"crossref", meta:meta, retracted:true};
    var res = judgeDOI(base, meta.title, meta.subtitle, families(it), yearsOf(it), ref, "crossref", meta);
    if (gone === null) res.limits = [NO_RETRACTION];
    return res;
  }
  // DOI sconosciuto a Crossref e DataCite. Può essere di un'altra agenzia (mEDRA, usata da molte riviste italiane):
  // lo sa solo doi.org. true = esiste, false = non esiste, null = non lo sappiamo.
  async function doiExists(doi){
    try {
      var j = await getJSON("https://doi.org/api/handles/" + encodeURI(doi), {missingOk:true});
      return j ? j.responseCode === 1 : false;
    } catch(e){ return null; }
  }
  async function checkUnknownDOI(doi, ref){
    var both = await Promise.all([doiExists(doi), searchAll(ref)]), exists = both[0], hit = both[1];
    var open = link("https://doi.org/" + doi, "https://doi.org/" + doi);
    if (exists) return {state:"errore", source:"doi", found:"Il DOI esiste, ma è registrato da un'agenzia che non possiamo leggere (succede con molte riviste italiane). Apri " + open + " e confronta autore, titolo e anno."};
    var say = exists === false ? "Il DOI indicato non esiste: non risulta registrato in nessuna agenzia." : "Il DOI indicato non risulta né in Crossref né in DataCite.";
    if (hit.state === "verde" || hit.state === "giallo")
      return {state:"giallo", source:"doi", meta:hit.meta, found: say + " Il titolo però si trova: " + hit.found + (exists === null ? " Apri " + open + " per vedere se il DOI funziona." : " Correggi il DOI.")};
    if (exists === false && hit.state === "rosso") return {state:"rosso", source:"doi", found: say + " E nessun catalogo conosce l'opera: va controllato a mano."};
    return {state:"errore", source:"doi", retry:true, found: say + " Potrebbe essere registrato altrove: apri " + open + ". Se il link non funziona, il DOI è sbagliato."};
  }
  // Un libro (città ed editore) abbinato a un articolo di rivista con lo stesso titolo: è una recensione.
  // Il suo anno e il suo autore non sono quelli del libro, quindi non si confrontano (R-70).
  function isReview(meta, parsed){ return meta.type === "journal-article" && !!parsed.city && !!parsed.publisher && !parsed.container; }
  async function checkCrossrefSearch(ref){
    var data = await getJSON("https://api.crossref.org/works?rows=3&select=DOI,title,subtitle,author,issued,published-print,published-online,type,container-title,volume,issue,page,publisher&query.bibliographic=" + encodeURIComponent(ref.slice(0,300)),
      {shape:function(j){ return !!(j && j.message && Array.isArray(j.message.items)); }});
    var parsed = parseRef(ref), best = null;
    data.message.items.forEach(function(it){
      var a = assess((it.title||[""])[0], (it.subtitle||[""])[0], families(it), yearsOf(it), ref, parsed);
      if (a.state && (!best || a.score > best.a.score)) best = {a:a, it:it};
    });
    if (!best) return null;
    var doi = best.it.DOI, meta = crossrefMeta(best.it), a = best.a;
    var found = "Record Crossref: " + link("https://doi.org/" + doi, meta.title) + (a.state === "giallo" && meta.authors.length ? " di " + esc(meta.authors.slice(0,2).map(function(x){ return x.split(",")[0]; }).join(", ")) + (meta.authors.length > 2 ? " e altri" : "") : "") +
      " (" + (yearOf(best.it) || "anno n.d.") + "), DOI " + esc(doi) + ".";
    var gone = doi ? await checkRetraction(doi, meta.title) : false;
    if (gone && a.state === "verde") return {state:"rosso", found: found + " <strong>Risulta ritirato (retracted).</strong>", source:"crossref", meta:meta, retracted:true};
    if (a.state === "verde" && isReview(meta, parsed))
      return {state:"verde", source:"crossref", weak:true, review:true, limits:["anno, editore e pagine del libro"],
        found:"Crossref conosce una recensione di questo libro: " + link("https://doi.org/" + doi, meta.title) + " (" + (yearOf(best.it) || "anno n.d.") + (meta.container ? ", " + esc(meta.container) : "") + ").",
        meta:{source:"Crossref", type:"book", title:meta.title, authors:parsed.authors || [], year:null}};
    if (a.state === "giallo") found += partial(a.sim, a.aM, a.yM, a.year, yearOf(best.it), a.noAuthors);
    return {state:a.state, found:found, source:"crossref", meta:meta, weak:!a.aM, limits: gone === null && a.state === "verde" ? [NO_RETRACTION] : []};
  }

  // ---------- Google Libri ----------
  async function googleItems(q){
    var data = await getJSON("https://www.googleapis.com/books/v1/volumes?maxResults=5&printType=books" +
      "&fields=items(volumeInfo(title,subtitle,authors,publishedDate,publisher,infoLink,industryIdentifiers))&q=" + encodeURIComponent(q) +
      (C.googleBooksKey ? "&key=" + encodeURIComponent(C.googleBooksKey) : ""), {shape:function(j){ return !!j && typeof j === "object" && !j.error; }});
    return data.items || [];
  }
  async function checkGoogleBooks(ref){
    var isbn = extractISBN(ref), parsed = parseRef(ref), byIsbn = !!isbn;
    var byTitle = parsed.title ? mainTitle(parsed.title) + (parsed.surname ? " inauthor:" + parsed.surname : "") : ref.replace(/https?:\/\/\S+/g,"").slice(0,200);
    var items = await googleItems(isbn ? "isbn:" + isbn : byTitle);
    if (isbn && !items.length){ byIsbn = false; items = await googleItems(byTitle); }   // Google non conosce l'ISBN: si cerca il titolo
    var best = null;
    items.forEach(function(it){
      var v = it.volumeInfo || {}, a = assess(v.title, v.subtitle, (v.authors||[]).map(lastName), [parseInt(v.publishedDate, 10) || null], ref, parsed);
      if (byIsbn && !a.state) a.state = "giallo"; // l'ISBN esiste ma il titolo non coincide
      if (a.state && (!best || a.score > best.a.score)) best = {a:a, v:v};
    });
    if (!best) return null;
    var v = best.v, a = best.a, wrong = byIsbn && a.sim < 0.6;
    var found = "Libro in Google Libri: " + link(v.infoLink, v.title + (v.subtitle ? ". " + v.subtitle : "")) +
      (v.authors ? " di " + esc(v.authors.slice(0,3).join(", ")) : "") +
      " (" + esc([v.publisher, (v.publishedDate||"").slice(0,4)].filter(Boolean).join(", ") || "dati editoriali n.d.") + ").";
    if (wrong) found += " L'ISBN indicato corrisponde a un titolo diverso.";
    else if (a.state === "giallo") found += partial(a.sim, a.aM, a.yM, a.year, parseInt(v.publishedDate,10), a.noAuthors);
    else found += " Edizione e pagine da verificare a mano.";
    var i13 = (v.industryIdentifiers||[]).filter(function(x){ return x.type === "ISBN_13"; })[0];
    return {state:a.state, found:found, source:"googlebooks", isbnMismatch:wrong, isbnOk: byIsbn && !wrong, weak:!a.aM,
      meta:{source:"Google Libri", type:"book", title: v.title + (v.subtitle ? ": " + v.subtitle : ""), authors:(v.authors||[]).map(lastFirst),
        year: v.publishedDate ? parseInt(v.publishedDate,10) : null, publisher:v.publisher || "", isbn: i13 ? i13.identifier : "", url:v.infoLink || ""}};
  }

  // ---------- Open Library ----------
  function hasDocs(j){ return !!(j && Array.isArray(j.docs)); }
  async function checkOpenLibrary(ref){
    var parsed = parseRef(ref);
    var qs = parsed.title ? "title=" + encodeURIComponent(mainTitle(parsed.title)) + (parsed.surname ? "&author=" + encodeURIComponent(parsed.surname) : "")
                          : "q=" + encodeURIComponent(ref.slice(0,200));
    var data = await getJSON("https://openlibrary.org/search.json?limit=5&fields=title,subtitle,author_name,first_publish_year,publish_year,key&" + qs, {shape:hasDocs});
    var best = null;
    data.docs.forEach(function(d){
      var years = (d.publish_year || []).concat(d.first_publish_year || []).filter(function(y, i, all){ return all.indexOf(y) === i; }).sort();
      var a = assess(d.title, d.subtitle, (d.author_name||[]).map(lastName), years, ref, parsed);
      if (a.state && (!best || a.score > best.a.score)) best = {a:a, d:d, years:years};
    });
    if (!best) return null;
    var d = best.d, a = best.a, limits = [];
    // Open Library non conosce tutte le edizioni e a volte sbaglia l'anno (R-62): se l'anno non c'è, non è un errore, è un "non lo so".
    if (a.state === "verde" && a.year && best.years.indexOf(a.year) < 0)
      limits.push("l'anno " + a.year + ", perché Open Library " + (best.years.length ? "conosce solo edizioni del " + best.years.slice(0,4).join(", ") + (best.years.length > 4 ? "…" : "") : "non indica l'anno"));
    return {state:a.state, source:"openlibrary", weak:!a.aM, limits:limits, found: "Libro in Open Library: " + link("https://openlibrary.org" + d.key, d.title) +
      (d.author_name ? " di " + esc(d.author_name.slice(0,2).join(", ")) : "") +
      (d.first_publish_year ? " (prima ed. nota " + d.first_publish_year + ")" : "") + "." + (a.state === "giallo" ? partial(a.sim, a.aM, a.yM, a.year, d.first_publish_year, a.noAuthors) : " Edizione e pagine da verificare a mano."),
      meta:{source:"Open Library", type:"book", title:d.title + (d.subtitle ? ": " + d.subtitle : ""), authors:(d.author_name||[]).map(lastFirst), year:d.first_publish_year || null, years:best.years, yearsPartial:true, url:"https://openlibrary.org" + d.key}};
  }

  // ---------- ISBN su Open Library ----------
  // A che titolo corrisponde l'ISBN indicato? Serve a non dare verde
  // a un riferimento giusto nel titolo ma con l'ISBN di un altro libro.
  async function checkISBN(ref){
    var isbn = extractISBN(ref); if (!isbn) return null;
    var data = await getJSON("https://openlibrary.org/search.json?limit=1&fields=title,subtitle,author_name,key&isbn=" + isbn, {shape:hasDocs});
    var d = data.docs[0];
    if (!d) return {known:false};
    // Basta che il titolo principale del riferimento stia nel titolo dell'ISBN.
    var p = parseRef(ref), main = mainTitle(p.title || ref);
    var match = share(main, (d.title||"") + " " + (d.subtitle||"")) >= 0.6 || bookSimilarity(d.title, d.subtitle, ref, p) >= 0.6;
    return {known:true, match: match, title:d.title, key:d.key};
  }

  // ---------- orchestrazione ----------
  var RANK = {verde:3, giallo:2, rosso:1};
  async function safe(fn){
    try { return {res: await fn()}; } catch(e){ return {err: e.catalog || "un catalogo"}; }
  }
  function pick(cands){
    var best = null;
    // A parità di esito vince chi ha i dati uguali al riferimento, poi chi ha controllato di più.
    function rank(c){ return RANK[c.state] - (c.diff ? .5 : 0) - (c.limits && c.limits.length ? .2 : 0) - (c.weak ? .1 : 0) - (c.review ? .5 : 0); }
    cands.forEach(function(c){ if (c && (!best || rank(c) > rank(best))) best = c; });
    return best;
  }
  function silent(names){ // "Crossref e Google Libri non hanno risposto"
    var u = names.filter(function(x, i){ return names.indexOf(x) === i; });
    return u.join(" e ") + (u.length > 1 ? " non hanno risposto" : " non ha risposto");
  }
  // Fonti che questi cataloghi non registrano: "non trovato" sarebbe fuorviante.
  function outOfScope(ref){
    if (isNewspaper(ref)) return "Articolo di giornale: i cataloghi bibliografici non registrano gli articoli dei quotidiani. Va controllato a mano nell'archivio della testata.";
    if (/^(legge|l\.|d\.?\s?lgs|d\.?\s?l\.|d\.?\s?p\.?\s?r|decreto|regolamento|direttiva|reg\.|dir\.|cass(\.|azione)|corte|cons(\.|iglio)\s(di\s)?stato|tribunale|trib\.|t\.?a\.?r\.?\b|sentenza|costituzione)(?=[\s,.])/i.test(ref) && /\d/.test(ref))
      return "Legge o sentenza: questi cataloghi non le registrano. Si controllano su Normattiva, EUR-Lex o nella banca dati della corte.";
    if (/\btesi di (laurea|dottorato|specializzazione)\b[^.]{0,80}(universit|politecnico|relator|a\.\s?a\.)|\b(ph\.?d\.?|doctoral|master'?s) (thesis|dissertation)\b/i.test(ref))
      return "Tesi di laurea o di dottorato: quasi mai è in questi cataloghi. Si cerca nell'archivio dell'università.";
    if (/https?:\/\//i.test(ref) || /\bconsultat[oaie] il\b/i.test(ref)) return "Pagina web: i cataloghi non registrano i siti. Apri il link e confronta titolo e data; sotto la tabella trovi se il sito risponde.";
    return "";
  }
  var CROSS_REF = /\b(op\.?\s*cit|art\.?\s*cit|loc\.?\s*cit|ibid(em)?|ivi|cit\.)(?=[\s,.;]|$)/i;
  async function checkOne(ref){
    if (ref.length > 900) return {state:"errore", found:"Riga troppo lunga: forse contiene più riferimenti. Mettine uno per riga e riprova."};
    if (CROSS_REF.test(ref) && !ANY_YEAR.test(ref)) return {state:"errore", found:"È un rinvio (\"op. cit.\", \"ivi\", \"ibidem\"), non un riferimento completo: controlla la voce a cui rimanda."};
    var doi = extractDOI(ref);
    if (!doi) return searchAll(ref);
    var d = await safe(function(){ return checkCrossrefDOI(doi, ref); });
    if (d.res) return finish(d.res, ref);
    if (d.err) return {state:"errore", retry:true, found:"Crossref non ha risposto, quindi non sappiamo se il DOI è giusto. Riprova tra qualche minuto."};
    var c = await safe(function(){ return checkDataCite(doi, ref); });
    if (c.res) return finish(c.res, ref);
    if (c.err) return {state:"errore", retry:true, found:"Il DOI non è in Crossref e DataCite non ha risposto. Riprova tra qualche minuto."};
    return finish(await checkUnknownDOI(doi, ref), ref);
  }
  async function searchAll(ref){
    var cands = [], errors = [];
    function take(x){ if (x.err) errors.push(x.err); cands.push(finish(x.res, ref)); }
    var loc = await safe(function(){ return checkLocal(ref); });
    cands.push(finish(loc.res, ref));
    if (loc.res && loc.res.state === "verde" && !loc.res.diff) return loc.res;

    var round1 = await Promise.all([
      safe(function(){ return checkCrossrefSearch(ref); }),
      safe(function(){ return checkGoogleBooks(ref); }),
      safe(function(){ return checkISBN(ref); })
    ]);
    var isbnInfo = round1[2].res || null, gb = round1[1].res, isbn = extractISBN(ref);
    take(round1[0]); take(round1[1]);

    // Regola: un ISBN che corrisponde a un altro titolo prevale su ogni verde.
    function withISBN(best){
      var other = isbnInfo && isbnInfo.known && !isbnInfo.match ? isbnInfo.title : null;
      if (other || (gb && gb.isbnMismatch)){
        var msg = other ? "L'ISBN indicato corrisponde a un titolo diverso (" + link("https://openlibrary.org" + isbnInfo.key, other) + ")."
                        : "L'ISBN indicato corrisponde a un titolo diverso (vedi Google Libri).";
        return {state:"giallo", source:"isbn", meta: best && best.state === "verde" ? best.meta : null, found: msg + (best && best.state === "verde" ? " Il titolo invece esiste: " + best.found : "")};
      }
      // ISBN valido ma che nessuno ha confermato: va detto.
      if (best && best.state === "verde" && isbn && !(isbnInfo && isbnInfo.known) && !(gb && gb.isbnOk)){
        best.limits = (best.limits || []).concat("l'ISBN");
        best.found += " <strong>Non controllato:</strong> l'ISBN, perché " + (round1[2].err || round1[1].err ? "un catalogo non ha risposto" : "nessun catalogo consultato lo conosce") + ".";
      }
      return best;
    }

    var best = pick(cands);
    // Libro con un anno diverso: prima di segnalarlo si chiede a Open Library, che elenca più edizioni.
    var otherEdition = best && best.state === "verde" && isBook(best.meta) && (best.diff || []).some(function(d){ return d.field === "anno"; });
    if (best && best.state === "verde" && !otherEdition && !best.review) return withISBN(best);

    var ol = await safe(function(){ return checkOpenLibrary(ref); });
    if (otherEdition){
      finish(ol.res, ref);
      return withISBN(ol.res && ol.res.state === "verde" && !ol.res.diff && !ol.res.limits.length ? ol.res : best);
    }
    take(ol);
    best = withISBN(pick(cands));
    if (best){
      if (best.state === "giallo" && errors.length){ best.found += " " + silent(errors) + ": riprova, l'esito può cambiare."; best.retry = true; }
      return best;
    }
    var other = outOfScope(ref);
    if (other) return {state:"errore", found:other};
    if (errors.length) return {state:"errore", retry:true, found:"Non lo sappiamo: " + silent(errors) + " e gli altri cataloghi non conoscono l'opera. Riprova tra qualche minuto."};
    if (!parseRef(ref).title) return {state:"errore", found:"Non siamo riusciti a riconoscere autore e titolo, e la ricerca con la riga intera non dà risultati. Prova a scriverlo così: Autore, Titolo, Città, Editore, anno."};
    if ((ref.match(/[^\p{Script=Latin}\P{L}]/gu) || []).length > ref.length * .2) return {state:"errore", found:"Riferimento in un alfabeto non latino: questi cataloghi lo conoscono poco, quindi \"non trovato\" non direbbe nulla. Va controllato a mano."};
    return {state:"rosso", found:"Non trovato nei cataloghi consultati (Crossref, Google Libri, Open Library). Può essere un'opera non catalogata online oppure un riferimento errato: va controllato a mano."};
  }

  // Lo stesso ISBN in due righe diverse: almeno una delle due è sbagliata.
  function markDuplicateISBN(list, results){
    var seen = {};
    list.forEach(function(ref, i){ var is = extractISBN(ref); if (is) (seen[is] = seen[is] || []).push(i); });
    Object.keys(seen).forEach(function(k){
      var ix = seen[k]; if (ix.length < 2) return;
      ix.forEach(function(i){
        var others = ix.filter(function(j){ return j !== i; }).map(function(j){ return j + 1; }).join(", ");
        var r = results[i] || {state:"errore", found:""}, copy = {};
        for (var p in r) copy[p] = r[p];
        copy.state = r.state === "verde" ? "giallo" : r.state;
        copy.found = r.found + " <strong>Lo stesso ISBN compare anche alla riga " + others + ": almeno uno dei due riferimenti è sbagliato.</strong>";
        results[i] = copy;
      });
    });
  }
  // opts.previous: esiti precedenti; si rifanno solo quelli con `retry`. opts.onWait(catalogo, ms): un catalogo chiede di rallentare.
  async function checkAll(refs, onProgress, opts){
    opts = opts || {};
    var list = refs.slice(0, C.maxRefs || 30), raw = new Array(list.length), todo = [];
    list.forEach(function(_, i){ if (opts.previous && opts.previous[i] && !opts.previous[i].retry) raw[i] = opts.previous[i]; else todo.push(i); });
    resetNet(); net.onWait = opts.onWait || null;
    var n = net, next = 0, done = 0;
    async function worker(){
      while (next < todo.length){
        var i = todo[next++];
        // Un guasto imprevisto su una riga non deve fermare le altre.
        try { raw[i] = await checkOne(list[i]); }
        catch(e){ raw[i] = {state:"errore", retry:true, found:"Errore nostro nel leggere questa riga: controllala a mano."}; }
        if (n.stopped && raw[i].state === "errore") raw[i] = {state:"errore", retry:true, found:"Controllo interrotto prima di arrivare a questa riga."};
        done++; if (onProgress) onProgress(done, todo.length);
      }
    }
    var ws = []; for (var k = 0; k < Math.max(1, Math.min(C.concurrency || 3, todo.length)); k++) ws.push(worker());
    await Promise.all(ws);
    var results = raw.slice();
    markDuplicateISBN(list, results);
    return {list:list, results:results, raw:raw, stopped:n.stopped};
  }
  function stop(){ net.stopped = true; net.ctls.slice().forEach(function(c){ c.abort(); }); }


  // ---------- esportazione per Zotero (RIS) e BibTeX ----------
  // Titolo e autori dal catalogo quando l'opera è stata trovata; anno, editore e città
  // dal riferimento, perché indicano l'edizione citata. Nella nota: esito e riferimento originale.
  var RIS_TYPE = {"journal-article":"JOUR","book-chapter":"CHAP","book":"BOOK","monograph":"BOOK","edited-book":"EDBOOK",
    "proceedings-article":"CPAPER","dissertation":"THES","report":"RPRT"};
  var STATE_TXT = {verde:"trovato nei cataloghi", giallo:"da controllare", rosso:"non trovato nei cataloghi", errore:"non verificato"};
  function buildRecords(list, results, when){
    var day = (when || new Date()).toLocaleDateString("it-IT");
    return list.map(function(ref, i){
      var r = results[i] || {}, p = parseRef(ref), m = (r.state === "verde" || r.state === "giallo") && r.meta ? r.meta : null;
      var type = m && RIS_TYPE[m.type] ? RIS_TYPE[m.type] : (isNewspaper(ref) ? "NEWS" : (/«[^»]+»,?\s+in\s/.test(ref) ? "CHAP" : (m && m.type === "book" ? "BOOK" : (p.publisher ? "BOOK" : "GEN"))));
      var tmp = String(r.found || "").replace(/<[^>]+>/g,"").replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,"<").replace(/&gt;/g,">");
      return {type:type, state:r.state || "errore",
        title: (m && m.title) || p.title || ref, authors: (m && m.authors && m.authors.length) ? m.authors : (p.authors || []),
        year: p.year || (m && m.year) || "", publisher: p.publisher || (m && m.publisher) || "", city: p.city || "",
        container: (m && m.container) || p.container || "", volume: m && m.volume || "", issue: m && m.issue || "", pages: m && m.pages || "",
        doi: extractDOI(ref) || (m && m.doi) || "", isbn: extractISBN(ref) || (m && m.isbn) || "", url: (m && m.url) || "",
        note: "REV, controllo automatico del " + day + ": " + (r.retracted ? "articolo ritirato" : STATE_TXT[r.state || "errore"]) + (m ? " (" + m.source + ")" : "") + ". " +
          (r.state === "verde" ? (r.diff ? "Dati diversi dal catalogo: " + r.diff.map(function(x){ return x.text; }).join("; ") + ". " : "") : tmp.slice(0, 300) + " ") + "Riferimento originale: " + ref};
    });
  }
  function toRIS(recs){
    var L = [];
    recs.forEach(function(x){
      L.push("TY  - " + x.type);
      x.authors.forEach(function(a){ L.push("AU  - " + a); });
      L.push("TI  - " + x.title);
      if (x.container) L.push((x.type === "JOUR" || x.type === "NEWS" ? "JO  - " : "T2  - ") + x.container);
      if (x.year) L.push("PY  - " + x.year);
      if (x.volume) L.push("VL  - " + x.volume);
      if (x.issue) L.push("IS  - " + x.issue);
      if (x.pages){ var pg = String(x.pages).split(/[-–]/); L.push("SP  - " + pg[0]); if (pg[1]) L.push("EP  - " + pg[1]); }
      if (x.publisher) L.push("PB  - " + x.publisher);
      if (x.city) L.push("CY  - " + x.city);
      if (x.isbn) L.push("SN  - " + x.isbn);
      if (x.doi) L.push("DO  - " + x.doi);
      if (x.url) L.push("UR  - " + x.url);
      L.push("N1  - " + x.note);
      L.push("ER  - ", "");
    });
    return L.join("\r\n");
  }
  var BIB_TYPE = {JOUR:"article", NEWS:"article", CHAP:"incollection", BOOK:"book", EDBOOK:"book", CPAPER:"inproceedings", THES:"phdthesis", RPRT:"techreport", GEN:"misc"};
  function bibEsc(s){ return String(s).replace(/([&%$#_])/g,"\\$1").replace(/[{}]/g,""); }
  function toBibTeX(recs){
    var used = {};
    return recs.map(function(x){
      var base = normalize((x.authors[0] || x.title).split(",")[0]).replace(/\s+/g,"").slice(0,20) + (x.year || "");
      var key = base || "rif", n = used[key] = (used[key] || 0) + 1;
      if (n > 1) key += String.fromCharCode(96 + n);
      var f = [];
      if (x.authors.length) f.push("author = {" + bibEsc(x.authors.join(" and ")) + "}");
      f.push("title = {" + bibEsc(x.title) + "}");
      if (x.container) f.push((x.type === "CHAP" ? "booktitle" : x.type === "CPAPER" ? "booktitle" : "journal") + " = {" + bibEsc(x.container) + "}");
      if (x.year) f.push("year = {" + x.year + "}");
      if (x.volume) f.push("volume = {" + bibEsc(x.volume) + "}");
      if (x.issue) f.push("number = {" + bibEsc(x.issue) + "}");
      if (x.pages) f.push("pages = {" + bibEsc(String(x.pages).replace(/[-–]/,"--")) + "}");
      if (x.publisher) f.push("publisher = {" + bibEsc(x.publisher) + "}");
      if (x.city) f.push("address = {" + bibEsc(x.city) + "}");
      if (x.isbn) f.push("isbn = {" + x.isbn + "}");
      if (x.doi) f.push("doi = {" + x.doi + "}");
      if (x.url) f.push("url = {" + x.url + "}");
      f.push("note = {" + bibEsc(x.note) + "}");
      return "@" + (BIB_TYPE[x.type] || "misc") + "{" + key + ",\n  " + f.join(",\n  ") + "\n}";
    }).join("\n\n") + "\n";
  }

  // ---------- ricerca manuale in un clic ----------
  // Per i riferimenti non trovati: link già compilati ai cataloghi da consultare a mano.
  // Il formato OPAC SBN segue l'esempio della guida ufficiale (ricerca per autore).
  function firstSurname(ref){ return parseRef(ref).surname || ""; }
  function searchLinks(ref){
    var q = ref.replace(/https?:\/\/\S+/g,"").slice(0,200);
    var links = [];
    // OPAC SBN per parole chiave: cognome + prime parole del titolo.
    // Prova del 19 nov: "Fofi" da solo dà 1.115 documenti, "Fofi senza Lenin" ne dà 2.
    var p = parseRef(ref), sur = p.surname || "";
    var words = tokens(mainTitle(p.title || "")).filter(function(w){ return w.length >= 3; }).slice(0, 4).join(" ");
    var kw = (sur + " " + words).trim();
    if (sur && sur.length >= 3 && kw.length > sur.length){
      links.push(["OPAC SBN", "https://opac.sbn.it/risultati-ricerca-avanzata?fieldstruct%5B1%5D=ricerca.parole_tutte%3A4%3D6" +
        "&struct%3A1001=ricerca.parole_almeno_una%3A%40or%40&fieldvalue%5B1%5D=" + encodeURIComponent(kw) +
        "&fieldaccess%5B1%5D=Keywords%3A1016"]);
    } else if (sur && sur.length >= 3){
      links.push(["OPAC SBN (autore)", "https://opac.sbn.it/risultati-ricerca-avanzata?fieldstruct%5B1%5D=ricerca.parole_tutte%3A4%3D6" +
        "&struct%3A1001=ricerca.parole_almeno_una%3A%40or%40&fieldvalue%5B1%5D=" + encodeURIComponent(sur) +
        "&fieldaccess%5B1%5D=Autore%3A1003%3Anocheck"]);
    }
    links.push(["Google Libri", "https://www.google.com/search?tbm=bks&q=" + encodeURIComponent(q)]);
    links.push(["Google Scholar", "https://scholar.google.com/scholar?q=" + encodeURIComponent(q)]);
    return links;
  }

  var api = {buildRecords:buildRecords, toRIS:toRIS, toBibTeX:toBibTeX, lastFirst:lastFirst, isNewspaper:isNewspaper, parseRef:parseRef, mainTitle:mainTitle, bookSimilarity:bookSimilarity, surnameOf:surnameOf, markDuplicateISBN:markDuplicateISBN, searchLinks:searchLinks, firstSurname:firstSurname, normalize:normalize, titleSimilarity:titleSimilarity, extractYear:extractYear, extractDOI:extractDOI,
    extractISBN:extractISBN, splitRefs:splitRefs, judge:judge, authorMatch:authorMatch, differences:differences, parseCSV:parseCSV,
    checkOne:checkOne, checkAll:checkAll, stop:stop, badISBN:badISBN, _resetCatalogs:function(){ catalogsPromise = null; resetNet(); }};
  root.REV_CHECKER = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  // ---------- interfaccia (solo se la pagina contiene il modulo) ----------
  if (typeof document === "undefined") return;
  var LABEL = {verde:["Trovato","g"], giallo:["Da controllare","y"], rosso:["Non trovato","r"], errore:["Non lo sappiamo","n"]};
  function $(id){ return document.getElementById(id); }
  function show(id, on){ if ($(id)) $(id).classList.toggle("hidden", !on); }
  function init(){
    if (!$("rev-input")) return;
    var max = C.maxRefs || 30, all = [], start = 0, last = null, report = "", running = false;
    $("rev-max").textContent = max;
    function say(t){ $("rev-status").textContent = t; }
    function busy(on){
      running = on;
      $("rev-run").disabled = on; $("rev-clear").disabled = on; $("rev-input").readOnly = on;
      if ($("rev-file")) $("rev-file").disabled = on;
      ["rev-retry","rev-next"].forEach(function(id){ if ($(id)) $(id).disabled = on; });
      show("rev-stop", on); show("rev-progress", on); show("rev-count", on);
    }
    async function run(previous){
      if (running) return;
      if (navigator.onLine === false){ say("Sei senza connessione: il controllo ha bisogno di internet. Il testo resta qui, riprova quando torna la rete."); return; }
      var block = all.slice(start, start + max), n = previous ? previous.filter(function(r){ return r.retry; }).length : block.length;
      busy(true); $("rev-copied").textContent = "";
      say("Controllo " + n + (n === 1 ? " riferimento." : " riferimenti.") + (n > 5 ? " Può volerci un minuto o due." : ""));
      var prog = $("rev-progress"); prog.value = 0; prog.max = n; $("rev-count").textContent = "0 di " + n;
      try {
        var out = await checkAll(block, function(d, t){ prog.max = t; prog.value = d; $("rev-count").textContent = d + " di " + t; },
          {previous:previous, onWait:function(name, ms){ say(name + " è lento o ha troppe richieste: aspettiamo " + Math.round(ms / 1000) + " secondi e riproviamo. Puoi interrompere e tenere i risultati già pronti."); }});
        last = out; report = render(out.list, out.results, start, all.length);
        if (root.REV_LINK && root.REV_LINK.run) root.REV_LINK.run(out.list);
        say(out.stopped ? "Controllo interrotto." : "Fatto.");
        $("rev-summary").focus({preventScroll:true}); $("rev-results").scrollIntoView({block:"start"});
      } catch(e){ say("Il controllo si è fermato per un errore nostro. Il testo è ancora qui: riprova, o controlla poche righe alla volta."); }
      finally { busy(false); }
    }
    function begin(){
      var info = {}; all = splitRefs($("rev-input").value, info); start = 0;
      if (!all.length){ say(info.saltate ? "Le righe sono troppo corte per essere riferimenti: servono almeno autore e titolo." : "Incolla almeno un riferimento, uno per riga."); $("rev-input").focus(); return; }
      var note = $("rev-skipped");
      if (note) note.textContent = info.saltate ? (info.saltate === 1 ? "Una riga era troppo corta e non è stata controllata." : info.saltate + " righe erano troppo corte e non sono state controllate.") : "";
      run(null);
    }
    $("rev-run").addEventListener("click", begin);
    $("rev-input").addEventListener("keydown", function(e){ if (e.key === "Enter" && (e.ctrlKey || e.metaKey)){ e.preventDefault(); if (!running) begin(); } });
    if ($("rev-stop")) $("rev-stop").addEventListener("click", function(){ say("Mi fermo…"); stop(); $("rev-run").focus(); });
    if ($("rev-retry")) $("rev-retry").addEventListener("click", function(){ if (last) run(last.raw); });
    if ($("rev-next")) $("rev-next").addEventListener("click", function(){ start += max; run(null); });
    $("rev-clear").addEventListener("click", function(){
      $("rev-input").value = ""; show("rev-results", false); show("rev-notes", false); say(""); all = []; last = null; $("rev-input").focus();
      if ($("rev-file-status")) $("rev-file-status").textContent = "";
    });
    function download(name, text, type){
      var a = document.createElement("a"), url = URL.createObjectURL(new Blob([text], {type:type}));
      a.href = url; a.download = name; document.body.appendChild(a); a.click();
      setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 1000);
    }
    if ($("rev-ris")) $("rev-ris").addEventListener("click", function(){
      if (last) download("bibliografia-rev.ris", toRIS(buildRecords(last.list, last.results)), "application/x-research-info-systems");
    });
    if ($("rev-bib")) $("rev-bib").addEventListener("click", function(){
      if (last) download("bibliografia-rev.bib", toBibTeX(buildRecords(last.list, last.results)), "application/x-bibtex");
    });
    $("rev-copy").addEventListener("click", async function(){
      try { await navigator.clipboard.writeText(report); $("rev-copied").textContent = "Copiato."; }
      catch(e){ $("rev-copied").textContent = "Copia non riuscita: seleziona la tabella e copiala a mano."; }
    });
  }
  function render(list, results, start, total){
    var counts = {verde:0, giallo:0, rosso:0, errore:0}, noted = 0, limited = 0, retry = 0, gone = 0, rows = $("rev-rows"), lines = [];
    rows.innerHTML = "";
    results.forEach(function(r, i){
      if (r.retracted) gone++; else counts[r.state]++;
      if (r.retry) retry++;
      if (r.state === "verde" && r.diff) noted++;
      if (r.state === "verde" && r.limits && r.limits.length) limited++;
      var lab = r.retracted ? ["Ritirato","r"] : LABEL[r.state], n = start + i + 1;
      var tr = document.createElement("tr"); tr.setAttribute("role", "row");
      var more = r.state === "verde" && !r.diff ? "" : '<div class="small links-row">Cerca a mano: ' +
        searchLinks(list[i]).map(function(l){ return link(l[1], l[0]); }).join(" · ") + "</div>";
      tr.innerHTML = '<td role="cell" class="num">' + n + '</td><td role="cell"><span class="pill ' + lab[1] + '">' + lab[0] + '</span></td><td role="cell" class="ref"><span class="num-in">' + n + ". </span>" + esc(list[i]) + '</td><td role="cell">' + r.found + more + "</td>";
      rows.appendChild(tr);
      var tmp = document.createElement("div"); tmp.innerHTML = r.found;
      lines.push(n + ". [" + lab[0] + "] " + list[i] + "\n   " + tmp.textContent);
    });
    var n = results.length, open = counts.giallo + counts.rosso + counts.errore + gone, left = total - start - n;
    function many(k, one, more){ return k + " " + (k === 1 ? one : more); }
    var extra = [];
    if (noted) extra.push(noted + " con dati diversi dal catalogo");
    if (limited) extra.push(limited + " con un dato che non abbiamo potuto controllare");
    var said = "Su " + many(n, "riferimento", "riferimenti") + ": " + "<strong>" + many(counts.verde, "trovato", "trovati") + "</strong>" + (extra.length ? " (" + extra.join(", ") + ")" : "") +
      ", " + counts.giallo + " da controllare, " + many(counts.rosso, "non trovato", "non trovati") +
      (gone ? ", <strong>" + many(gone, "ritirato", "ritirati") + "</strong>" : "") + (counts.errore ? ", " + counts.errore + " su cui non sappiamo rispondere" : "") + ".";
    var rest = left > 0 ? " <strong>" + (left === 1 ? "Resta 1 riferimento non ancora controllato." : "Restano " + left + " riferimenti non ancora controllati.") + "</strong>" : "";
    $("rev-summary").innerHTML = said + rest;
    show("rev-retry", retry > 0); if ($("rev-retry")) $("rev-retry").textContent = retry === 1 ? "Riprova la riga senza risposta" : "Riprova le " + retry + " righe senza risposta";
    show("rev-next", left > 0); if ($("rev-next")) $("rev-next").textContent = left === 1 ? "Controlla l'ultimo" : "Controlla i successivi " + Math.min(left, C.maxRefs || 30);
    show("rev-results", true);
    if ($("rev-cta-title")) $("rev-cta-title").innerHTML = open ? 'Riferimenti da controllare a mano: <span id="rev-cta-count">' + open + "</span>"
      : "Le opere sono nei cataloghi" + (noted ? ", ma " + noted + (noted === 1 ? " ha" : " hanno") + " dati diversi" : "");
    else if ($("rev-cta-count")) $("rev-cta-count").textContent = open;
    return "Controllo automatico della bibliografia (" + new Date().toLocaleDateString("it-IT") + ")\n" + $("rev-summary").textContent + "\n\n" + lines.join("\n") +
      "\n\n\"Trovato\" vuol dire che l'opera esiste, non che tutti i dati sono giusti. \"Non trovato\" non significa \"inesistente\". Il controllo automatico non confronta rivista, editore e città e non valuta il contenuto delle fonti.";
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})(typeof window !== "undefined" ? window : globalThis);
