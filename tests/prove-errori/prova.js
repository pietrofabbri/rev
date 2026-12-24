// Prova dello strumento su bibliografie con errori noti.
//   node tests/prove-errori/prova.js            cataloghi simulati, senza rete
//   node tests/prove-errori/prova.js -v         come sopra, con i messaggi dello strumento
//   node tests/prove-errori/prova.js --vivo     cataloghi veri, e confronto con la simulazione (circa un quarto d'ora)
//        aggiungendo --salva FILE le risposte dei cataloghi restano in un file
//   node tests/prove-errori/prova.js --rileggi FILE   la stessa prova con le risposte salvate, senza rete
// Nella simulazione Crossref risponde con dati bibliografici veri (casi.json) e
// Google Libri con i libri veri di casi-libri.json; Open Library risponde sempre "niente".
"use strict";
const path = require("path");
const { creaRete, rileggi } = require("./rete-lenta.js");
const dopo = (o) => (process.argv.includes(o) ? process.argv[process.argv.indexOf(o) + 1] : null);
const vivo = process.argv.includes("--vivo"), salva = dopo("--salva"), daFile = dopo("--rileggi"), verboso = process.argv.includes("-v");
globalThis.REV_CONFIG = { maxRefs: 30, concurrency: 1, retryDelayMs: vivo ? 1500 : 0, timeoutMs: 600000, localCatalogs: [] };
const X = require(path.join(__dirname, "..", "..", "assets", "checker.js"));
const casi = require("./casi.json").casi.concat(require("./casi-libri.json").casi);

const piatto = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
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

async function giro(titolo, fetchUsato, prima) {
  globalThis.fetch = fetchUsato;
  const conta = {}, esiti = {}, somma = { scoperti: [], sfuggiti: [], allarmi: [], persi: [], nd: [] };
  let diversi = 0;
  console.log("\n== " + titolo + "\n");
  for (caso of casi) {
    X._resetCatalogs();   // ogni caso per conto suo: un catalogo muto su un caso non si spegne per gli altri
    const r = await X.checkOne(caso.riferimento);
    if (fetchUsato.fermata && fetchUsato.fermata()) throw new Error("troppi 429: prova fermata al caso " + caso.id);
    const nota = (r.diff || []).map((d) => d.field).concat((r.limits || []).filter((l) => /^l'anno/.test(l)).map(() => "anno non controllato")).join(", ");
    esiti[caso.id] = r.state + (nota ? " con nota (" + nota + ")" : "");
    // "errore" vuol dire che un catalogo non ha risposto: non si conta né come scoperto né come perso.
    const voce = r.state === "errore" ? "nd" : caso.errore ? (r.state !== "verde" || nota ? "scoperti" : "sfuggiti")
      : r.state === "rosso" ? "persi" : r.state === "giallo" || nota ? "allarmi" : null;
    if (voce) somma[voce].push(caso.id);
    const gruppo = caso.id[0] + (caso.errore ? " con errore" : " giusti");
    conta[gruppo] = conta[gruppo] || {};
    conta[gruppo][r.state] = (conta[gruppo][r.state] || 0) + 1;
    const cambia = prima && prima[caso.id] !== esiti[caso.id];
    if (cambia) diversi++;
    console.log([caso.id.padEnd(4), r.state.padEnd(7), (caso.errore || "(giusto)").padEnd(32),
      r.state === "verde" ? "nota: " + (nota || "nessuna") : "",
      cambia ? "  <-- nella simulazione: " + prima[caso.id] : ""].join(" "));
    if (verboso || prima) console.log("       " + r.found.replace(/<[^>]+>/g, ""));
  }
  console.log("\nConteggio per gruppo:");
  Object.keys(conta).forEach((g) => console.log("  " + g.padEnd(14) + Object.keys(conta[g]).map((s) => conta[g][s] + " " + s).join(", ")));
  const elenco = (t, ids) => console.log("  " + t.padEnd(44) + String(ids.length).padStart(3) + (ids.length ? "  (" + ids.join(" ") + ")" : ""));
  console.log("\nIn sintesi:");
  elenco("errori scoperti (non verde, o verde con nota)", somma.scoperti);
  elenco("errori sfuggiti (verde senza nota)", somma.sfuggiti);
  elenco("giusti con falso allarme (giallo o nota)", somma.allarmi);
  elenco("giusti non trovati (rosso)", somma.persi);
  elenco("non verificati (un catalogo non risponde)", somma.nd);
  if (prima) console.log("\nEsiti diversi dalla simulazione: " + diversi + " su " + casi.length);
  return esiti;
}

(async () => {
  const simulati = await giro("Cataloghi simulati", fetchSimulato);
  if (daFile) {
    const registrate = rileggi(daFile);
    return giro("Cataloghi veri, risposte salvate il " + registrate.data, registrate, simulati);
  }
  if (!vivo) return;
  const rete = creaRete(fetchVero);
  const raggiungibile = await rete("https://api.crossref.org/works/" + encodeURIComponent("10.18653/v1/2025.naacl-long.354")).then((r) => r.ok, () => false);
  if (!raggiungibile) {
    console.log("\nCrossref non si raggiunge da questo computer: la prova dal vivo NON è stata fatta.");
    process.exitCode = 1;
    return;
  }
  console.log("\nGoogle Libri qui si interroga senza la chiave del sito: se rifiuta, i riferimenti non trovati danno \"errore\" invece di rosso. Lì vale la prova dal browser.");
  try { await giro("Cataloghi veri, " + new Date().toLocaleString("it-IT"), rete, simulati); }
  finally {
    console.log("\nRichieste fatte: " + rete.riepilogo());
    if (salva) rete.salva(salva);
  }
})();
