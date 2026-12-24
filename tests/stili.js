// Lo stesso riferimento scritto in tanti stili, anche sporco, contro le schede vere di Crossref (93 articoli)
// e contro schede di libri. Senza rete.
// Che cosa si pretende:
//  - giusto: verde, senza note su titolo, anno e autori;
//  - con un errore: mai verde senza la nota sul dato sbagliato;
//  - inventato (titolo vero, altri autori; oppure due titoli mescolati): mai verde.
// Uso: node tests/stili.js        (-v per vedere i casi che non tornano)
"use strict";
const path = require("path");
globalThis.REV_CONFIG = { maxRefs: 30, concurrency: 1, retryDelayMs: 0, localCatalogs: [] };
const X = require(path.join(__dirname, "..", "assets", "checker.js"));
const { casi } = require("./prove-errori/casi.json");
const schede = {}; require("./dal-vivo/2026-12-24-crossref-93.json").schede.forEach((m) => { schede[m.DOI.toLowerCase()] = m; });
const giusti = []; const visti = {};
casi.forEach((c) => [c.doi].concat(c.ricerca || []).forEach((m) => { if (m && !visti[m.DOI] && schede[m.DOI.toLowerCase()]) { visti[m.DOI] = 1; giusti.push(m); } }));

const si = (b) => ({ status: 200, ok: true, headers: { get: () => null }, json: async () => b, text: async () => "" });
let libro = null;
const sola = (u) => decodeURIComponent(u.split("query.bibliographic=")[1] || "");
// Crossref finto: come quello vero, dà le tre schede con più parole in comune.
const parole = (s) => new Set(X.normalize(s).split(" "));
const indice = Object.values(schede).map((m) => ({ m, p: parole(m.title[0] + " " + (m.author || []).map((a) => a.family).join(" ")) }));
globalThis.fetch = async (u) => {
  if (u.includes("crossref.org/works?")) {
    const q = parole(sola(u));
    const items = libro ? [] : indice.map((x) => [[...x.p].filter((w) => q.has(w)).length / Math.sqrt(x.p.size), x.m]).sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => x[1]);
    return si({ message: { items } });
  }
  if (u.includes("openlibrary.org")) return si({ docs: libro ? [libro] : [] });
  if (u.includes("openalex")) return si({ is_retracted: false });
  return si({});
};

const nomi = (m) => m.author.map((a) => ({ c: a.family, n: a.given || "" })), ini = (n) => n.split(/[\s-]+/).filter(Boolean).map((x) => x[0].toUpperCase());
const dati = (m) => ({ a: nomi(m), t: m.title[0], y: m.issued["date-parts"][0][0], r: m["container-title"][0], p: m.page });
const lista = (a, f, sep, ultimo) => (a.length > 1 && ultimo ? a.slice(0, -1).map(f).join(sep) + ultimo + f(a[a.length - 1]) : a.map(f).join(sep));
const apa = (x) => x.c + ", " + ini(x.n).map((i) => i + ".").join(" "), davanti = (x) => ini(x.n).map((i) => i + ".").join(" ") + " " + x.c, esteso = (x) => x.n + " " + x.c;
const stili = {
  "APA": (d) => `${lista(d.a, apa, ", ", ", & ")} (${d.y}). ${d.t}. In ${d.r} (pp. ${d.p}).`,
  "APA con et al.": (d) => `${apa(d.a[0])}${d.a.length > 1 ? ", et al." : ""} (${d.y}). ${d.t}. ${d.r}, ${d.p}.`,
  "MLA": (d) => `${d.a[0].c}, ${d.a[0].n}${d.a.length > 2 ? ", et al" : d.a.length === 2 ? ", and " + esteso(d.a[1]) : ""}. “${d.t}.” ${d.r}, ${d.y}, pp. ${d.p}.`,
  "Chicago autore-data": (d) => `${lista(d.a, (x) => x.c + ", " + x.n, ", ", ", and ")}. ${d.y}. “${d.t}.” In ${d.r}, ${d.p}.`,
  "autore-data senza virgolette": (d) => `${lista(d.a, apa, ", ", " & ")} ${d.y}. ${d.t}. ${d.r}, pp. ${d.p}.`,
  "Vancouver": (d) => `${d.a.map((x) => x.c + " " + ini(x.n).join("")).join(", ")}. ${d.t}. ${d.r}. ${d.y}:${d.p}.`,
  "IEEE": (d) => `${lista(d.a, davanti, ", ", " and ")}, "${d.t}," in ${d.r}, ${d.y}, pp. ${d.p}.`,
  "italiano, caporali": (d) => `${lista(d.a, davanti, ", ")}, «${d.t}», in ${d.r}, ${d.y}, pp. ${d.p}.`,
  "italiano, COGNOME Nome": (d) => `${lista(d.a, (x) => x.c.toUpperCase() + ", " + x.n, ", ")}, «${d.t}», in ${d.r}, ${d.y}, pp. ${d.p}.`,
  "Harvard con virgole": (d) => `${lista(d.a, apa, ", ", " and ")} (${d.y}), '${d.t}', ${d.r}, pp. ${d.p}.`,
};
const sporco = {
  "pulito": (r) => r,
  "spazi doppi e non separabili": (r) => r.replace(/ /g, (s, i) => (i % 3 ? "\u00a0" : "  ")),
  "a capo ogni 70 caratteri": (r) => r.replace(/(.{50,70})\s/g, "$1\n"),
  "numerato": (r) => "[12] " + r,
};
const cambia = {
  "giusto": [(d) => d, null],
  "anno sbagliato di 6": [(d) => ({ ...d, y: d.y - 6 }), "anno"],
  "primo autore sostituito": [(d) => ({ ...d, a: [{ c: "Bianchi", n: "Luca" }].concat(d.a.slice(1)) }), "autori"],
  "una parola del titolo cambiata": [(d) => { const w = d.t.split(" "), i = w.reduce((b, x, k) => (/^[A-Za-z]{5,}$/.test(x) && x.length > (w[b] || "").replace(/[^A-Za-z]/g, "").length ? k : b), 0); w[i] = "Pastafrolla"; return { ...d, t: w.join(" ") }; }, "mai verde"],
  "titolo vero, altri autori": [(d) => ({ ...d, a: [{ c: "Bianchi", n: "Luca" }, { c: "Ferri", n: "Anna" }] }), "mai verde"],
  "inventato: due titoli mescolati": [(d, i, tutti) => { const b = dati(tutti[(i + 7) % tutti.length]); return { ...d, t: d.t.split(" ").slice(0, Math.ceil(d.t.split(" ").length / 2)).concat(b.t.split(" ").slice(-4)).join(" ") }; }, "mai verde"],
};

(async () => {
  let guasti = 0; const v = process.argv.includes("-v"), no = [];
  console.log(giusti.length + " articoli veri. Per ogni stile: quanti si comportano come devono.\n");
  for (const c in cambia) {
    console.log(c + (cambia[c][1] ? "" : " (deve essere verde, senza note su titolo, anno e autori)"));
    for (const s in stili) {
      const riga = [];
      for (const k in sporco) {
        if (cambia[c][1] && k !== "pulito") continue;
        let ok = 0;
        for (let i = 0; i < giusti.length; i++) {
          const testo = sporco[k](stili[s](cambia[c][0](dati(giusti[i]), i, giusti)));
          const voci = X.splitRefs(testo);
          const r = await X.checkOne(voci[0]), campi = (r.diff || []).map((d) => d.field);
          const atteso = cambia[c][1];
          const bene = voci.length === 1 && (!atteso ? r.state === "verde" && !campi.some((f) => f !== "pagine") : r.state !== "verde" || campi.includes(atteso));
          // Un cognome che è anche il nome di un coautore ("Junting Lu" e "Lu Wang") non si può distinguere.
          const d0 = dati(giusti[i]), omonimo = c === "primo autore sostituito" && d0.a.slice(1).some((x) => x.n.split(/[\s-]/).includes(d0.a[0].c));
          if (bene || omonimo) ok++; else no.push([c, s, k, voci.length, r.state, campi.join("+"), voci[0].slice(0, 230), JSON.stringify(X.parseRef(voci[0]).title).slice(0, 90)].join(" | "));
        }
        if (ok < giusti.length) guasti++;
        riga.push((Object.keys(sporco).length > 1 && !cambia[c][1] ? k + " " : "") + ok);
      }
      console.log("  " + s.padEnd(32) + riga.join("; "));
    }
  }
  if (v) no.slice(0, +process.argv[process.argv.indexOf("-v") + 1] || 40).forEach((x) => console.log("- " + x));
  console.log("\n" + (guasti ? guasti + " combinazioni con almeno un caso che non torna (" + no.length + " casi)" : "Tutto torna."));
  process.exit(no.length > 0 ? 1 : 0);
})();
