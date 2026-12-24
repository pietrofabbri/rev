// Prova dello strumento su bibliografie con errori noti.
// Senza rete: Crossref è simulato con dati bibliografici veri (casi.json);
// Google Libri e Open Library rispondono "niente", perché non registrano atti di convegno.
// Uso: node tests/prove-errori/prova.js
"use strict";
const path = require("path");
globalThis.REV_CONFIG = { maxRefs: 30, concurrency: 1, retryDelayMs: 0, localCatalogs: [] };
const X = require(path.join(__dirname, "..", "..", "assets", "checker.js"));
const { casi } = require("./casi.json");

const si = (body) => ({ status: 200, ok: true, json: async () => body, text: async () => JSON.stringify(body) });
const no = { status: 404, ok: false, json: async () => ({}), text: async () => "" };
let caso;
globalThis.fetch = async (url) => {
  if (url.includes("api.crossref.org/works?")) return si({ message: { items: caso.ricerca } });
  if (url.includes("api.crossref.org/works/")) return caso.doi ? si({ message: caso.doi }) : no;
  if (url.includes("api.datacite.org")) return no;
  if (url.includes("openlibrary.org")) return si({ docs: [] });
  if (url.includes("openalex.org")) return si({ is_retracted: false });
  return si({});
};

// Confronto proposto, NON presente nello strumento: i dati del catalogo contro il riferimento.
const piatto = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
function differenze(ref, m) {
  if (!m) return [];
  const d = [], p = X.parseRef(ref), testo = " " + piatto(ref) + " ";
  if (p.year && m.year && p.year !== m.year) d.push("anno");
  if ((m.authors || []).some((a) => !testo.includes(" " + piatto(a.split(",")[0]) + " "))) d.push("autori");
  const pag = ref.match(/pp\.\s*(\d+-\d+)/);
  if (pag && m.pages && pag[1] !== m.pages) d.push("pagine");
  return d;
}

(async () => {
  const conta = {};
  for (caso of casi) {
    const r = await X.checkOne(caso.riferimento);
    const gruppo = caso.id[0] + (caso.errore ? " con errore" : " giusti");
    conta[gruppo] = conta[gruppo] || {};
    conta[gruppo][r.state] = (conta[gruppo][r.state] || 0) + 1;
    console.log([caso.id.padEnd(4), r.state.padEnd(7), (caso.errore || "(giusto)").padEnd(32),
      r.state === "verde" ? "confronto: " + (differenze(caso.riferimento, r.meta).join(", ") || "nessuna differenza") : ""].join(" "),
      process.argv.includes("-v") ? "\n       " + r.found.replace(/<[^>]+>/g, "") : "");
  }
  console.log("\n" + JSON.stringify(conta, null, 1));
})();
