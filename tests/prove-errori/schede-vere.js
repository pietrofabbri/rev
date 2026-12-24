// Quanti falsi allarmi dà la nota "Dati diversi dal catalogo" con le schede vere di Crossref?
// Le 93 schede sono in ../dal-vivo/2026-12-24-crossref-93.json, scaricate il 24/12/2026 con due richieste.
// Il riferimento è scritto con i dati dell'ACL Anthology (casi.json), la scheda è quella di Crossref.
// Senza rete. Uso: node tests/prove-errori/schede-vere.js
"use strict";
const path = require("path");
globalThis.REV_CONFIG = { maxRefs: 30, concurrency: 1, retryDelayMs: 0, localCatalogs: [] };
const X = require(path.join(__dirname, "..", "..", "assets", "checker.js"));
const { casi } = require("./casi.json");
const schede = require("../dal-vivo/2026-12-24-crossref-93.json").schede;
const anthology = {}, crossref = {};
casi.forEach((c) => [c.doi].concat(c.ricerca || []).forEach((m) => { if (m) anthology[m.DOI.toLowerCase()] = m; }));
schede.forEach((m) => { crossref[m.DOI.toLowerCase()] = m; });

let scheda;
const si = (body) => ({ status: 200, ok: true, json: async () => body });
globalThis.fetch = async (url) => (url.includes("api.crossref.org/works/") ? si({ message: scheda }) : si({}));

const scrivi = (d) => d.autori.join(", ") + " (" + d.anno + "). " + d.titolo + ". In " + d.atti + " (pp. " + d.pagine + "). https://doi.org/" + d.doi;
const base = (m) => ({ autori: m.author.map((a) => a.family + ", " + a.given[0] + "."), anno: m.issued["date-parts"][0][0],
  titolo: m.title[0], atti: m["container-title"][0], pagine: m.page, doi: m.DOI });
// [modifica, dato che la nota deve nominare]
const errori = {
  "(nessun errore)": [(d) => d, null],
  "anno sbagliato di 1": [(d) => ({ ...d, anno: d.anno - 1 }), "anno"],
  "primo autore sostituito": [(d) => ({ ...d, autori: ["Bianchi, L."].concat(d.autori.slice(1)) }), "autori"],
  "tutti gli autori sostituiti": [(d) => ({ ...d, autori: ["Bianchi, L.", "Ferri, A."] }), "autori"],
  "pagine sbagliate": [(d) => ({ ...d, pagine: "90001-90012" }), "pagine"],
};
const atti = (doi) => doi.replace(/^.*\/(v1\/)?/, "").replace(/\.\d+$/, "");
const inizio = (p) => parseInt(p, 10);

(async () => {
  const chiavi = Object.keys(anthology).filter((k) => crossref[k]);
  console.log(chiavi.length + " articoli con la scheda di Crossref, su " + Object.keys(anthology).length + "\n");
  for (const nome in errori) {
    const [cambia, campo] = errori[nome];
    let verdi = 0, giusta = 0; const note = {}, perAtti = {}, esempi = [];
    for (const k of chiavi) {
      scheda = crossref[k];
      const r = await X.checkOne(scrivi(cambia(base(anthology[k]))));
      if (r.state === "verde") verdi++;
      const campi = (r.diff || []).map((d) => d.field);
      if (campi.includes(campo)) giusta++;
      const n = campi.join("+") || "nessuna nota"; note[n] = (note[n] || 0) + 1;
      if (!campo) {
        const g = (perAtti[atti(k)] = perAtti[atti(k)] || { articoli: 0, conNota: 0, scarti: {} });
        g.articoli++;
        if (campi.length) {
          g.conNota++;
          const s = inizio(scheda.page) - inizio(anthology[k].page); g.scarti[s] = (g.scarti[s] || 0) + 1;
          if (campi.some((c) => c !== "pagine")) esempi.push(k + ": " + r.diff.map((d) => d.text).join("; "));
        }
      }
    }
    console.log(nome.padEnd(30) + verdi + " verdi; " + (campo ? "nota sul dato sbagliato: " + giusta + "; " : "") +
      Object.keys(note).map((n) => note[n] + " " + n).join(", "));
    if (!campo) {
      Object.keys(perAtti).sort().forEach((a) => console.log("    " + a.padEnd(22) + perAtti[a].conNota + " con nota su " + perAtti[a].articoli +
        (perAtti[a].conNota ? "; pagina iniziale spostata di " + Object.keys(perAtti[a].scarti).map((s) => s + " (" + perAtti[a].scarti[s] + ")").join(", ") : "")));
      esempi.forEach((e) => console.log("    " + e));
    }
  }
})();
