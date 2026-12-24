// Prova dello strumento su bibliografie con errori noti.
//   node tests/prove-errori/prova.js            cataloghi simulati, senza rete
//   node tests/prove-errori/prova.js -v         come sopra, con i messaggi dello strumento
//   node tests/prove-errori/prova.js --vivo     cataloghi veri, e confronto con la simulazione
// Nella simulazione Crossref risponde con dati bibliografici veri (casi.json) e
// Google Libri con i libri veri di casi-libri.json; Open Library risponde sempre "niente".
"use strict";
const path = require("path");
const vivo = process.argv.includes("--vivo"), verboso = process.argv.includes("-v");
globalThis.REV_CONFIG = { maxRefs: 30, concurrency: 1, retryDelayMs: vivo ? 1500 : 0, timeoutMs: 20000, localCatalogs: [] };
const X = require(path.join(__dirname, "..", "..", "assets", "checker.js"));
const casi = require("./casi.json").casi.concat(require("./casi-libri.json").casi);

const si = (body) => ({ status: 200, ok: true, json: async () => body, text: async () => JSON.stringify(body) });
const no = { status: 404, ok: false, json: async () => ({}), text: async () => "" };
const fetchVero = globalThis.fetch;
let caso;
const fetchSimulato = async (url) => {
  if (url.includes("api.crossref.org/works?")) return si({ message: { items: caso.ricerca || [] } });
  if (url.includes("api.crossref.org/works/")) return caso.doi ? si({ message: caso.doi }) : no;
  if (url.includes("api.datacite.org")) return no;
  if (url.includes("openlibrary.org")) return si({ docs: [] });
  if (url.includes("openalex.org")) return si({ is_retracted: false });
  if (url.includes("googleapis.com/books")) {
    // Lo strumento cerca "titolo inauthor:cognome": con un altro autore il libro non deve uscire.
    const cognome = (decodeURIComponent(url).match(/inauthor:(.+)$/) || [])[1];
    const trovato = caso.libro && (!cognome || piatto(caso.libro.authors.join(" ")).includes(piatto(cognome)));
    return si({ items: trovato ? [{ volumeInfo: caso.libro }] : [] });
  }
  throw new Error("Indirizzo non previsto dalla simulazione: " + url);
};

// Confronto proposto, NON presente nello strumento: i dati del catalogo contro il riferimento.
const piatto = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
function differenze(ref, m) {
  if (!m) return [];
  const d = [], p = X.parseRef(ref), testo = " " + piatto(ref) + " ";
  if (p.year && m.year && p.year !== m.year) d.push("anno");
  if ((m.authors || []).some((a) => !testo.includes(" " + piatto(a.split(",")[0]) + " "))) d.push("autori");
  const pag = ref.match(/pp\.\s*(\d+)[-–](\d+)/);
  if (pag && m.pages && pag[1] + "-" + pag[2] !== String(m.pages).replace("–", "-")) d.push("pagine");
  return d;
}

async function giro(titolo, fetchUsato, prima) {
  globalThis.fetch = fetchUsato;
  const conta = {}, esiti = {};
  let diversi = 0;
  console.log("\n== " + titolo + "\n");
  for (caso of casi) {
    const r = await X.checkOne(caso.riferimento);
    esiti[caso.id] = r.state;
    const gruppo = caso.id[0] + (caso.errore ? " con errore" : " giusti");
    conta[gruppo] = conta[gruppo] || {};
    conta[gruppo][r.state] = (conta[gruppo][r.state] || 0) + 1;
    const cambia = prima && prima[caso.id] !== r.state;
    if (cambia) diversi++;
    console.log([caso.id.padEnd(4), r.state.padEnd(7), (caso.errore || "(giusto)").padEnd(32),
      r.state === "verde" ? "confronto: " + (differenze(caso.riferimento, r.meta).join(", ") || "nessuna differenza") : "",
      cambia ? "  <-- nella simulazione: " + prima[caso.id] : ""].join(" "));
    if (verboso || prima) console.log("       " + r.found.replace(/<[^>]+>/g, ""));
    if (prima) await new Promise((f) => setTimeout(f, 300)); // gentilezza verso i cataloghi
  }
  console.log("\nConteggio per gruppo:");
  Object.keys(conta).forEach((g) => console.log("  " + g.padEnd(14) + Object.keys(conta[g]).map((s) => conta[g][s] + " " + s).join(", ")));
  if (prima) console.log("\nEsiti diversi dalla simulazione: " + diversi + " su " + casi.length);
  return esiti;
}

(async () => {
  const simulati = await giro("Cataloghi simulati", fetchSimulato);
  if (!vivo) return;
  const raggiungibile = await fetchVero("https://api.crossref.org/works/10.18653/v1/2025.naacl-long.354").then((r) => r.ok, () => false);
  if (!raggiungibile) {
    console.log("\nCrossref non si raggiunge da questo computer: la prova dal vivo NON è stata fatta.");
    process.exitCode = 1;
    return;
  }
  console.log("\nGoogle Libri qui si interroga senza la chiave del sito: se rifiuta, i riferimenti non trovati danno \"errore\" invece di rosso. Lì vale la prova dal browser.");
  await giro("Cataloghi veri, " + new Date().toLocaleString("it-IT"), fetchVero, simulati);
})();
