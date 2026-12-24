// La conclusione "il verde non controlla i dati" dipende dai casi scelti o dalla simulazione?
// 1. Prende ogni articolo vero di casi.json e gli mette, uno alla volta, ogni tipo di errore.
// 2. Cambia le risposte dei cataloghi e guarda che cosa succede agli stessi riferimenti.
// Senza rete. Uso: node tests/prove-errori/tutti-gli-errori.js
"use strict";
const path = require("path");
globalThis.REV_CONFIG = { maxRefs: 30, concurrency: 1, retryDelayMs: 0, localCatalogs: [] };
const X = require(path.join(__dirname, "..", "..", "assets", "checker.js"));
const { casi } = require("./casi.json");

const articoli = {};
casi.forEach((c) => [c.doi].concat(c.ricerca || []).forEach((m) => { if (m) articoli[m.DOI] = m; }));
const lista = Object.values(articoli);

const si = (body) => ({ status: 200, ok: true, json: async () => body });
let stato;
globalThis.fetch = async (url) => {
  if (stato.altriSpenti && !url.includes("crossref")) throw Object.assign(new Error("spento"), { status: 403 });
  if (url.includes("api.crossref.org/works?")) return si({ message: { items: stato.ricerca } });
  if (url.includes("api.crossref.org/works/")) return si({ message: stato.articolo });
  if (url.includes("openlibrary.org")) return si({ docs: [] });
  return si({});
};

const scrivi = (d, conDoi) => d.autori.join(", ") + " (" + d.anno + "). " + d.titolo + ". In " + d.atti + " (pp. " + d.pagine + ")." +
  (conDoi ? " https://doi.org/" + d.doi : "");
const base = (m) => ({
  autori: m.author.map((a) => a.family + ", " + a.given[0] + "."), anno: m.issued["date-parts"][0][0], titolo: m.title[0],
  atti: m["container-title"][0], pagine: m.page, doi: m.DOI });
const errori = {
  "(nessun errore)": (d) => d,
  "anno sbagliato di 1": (d) => ({ ...d, anno: d.anno - 1 }),
  "anno sbagliato di 6": (d) => ({ ...d, anno: d.anno - 6 }),
  "primo autore sostituito": (d) => ({ ...d, autori: ["Bianchi, L."].concat(d.autori.slice(1)) }),
  "tutti gli autori sostituiti": (d) => ({ ...d, autori: ["Bianchi, L.", "Ferri, A."] }),
  "pagine sbagliate": (d) => ({ ...d, pagine: "90001-90012" }),
  "convegno sbagliato": (d) => ({ ...d, atti: "Proceedings of the 2025 International Conference on Machine Learning" }),
  "autori e anno (di 6) sbagliati": (d) => ({ ...d, autori: ["Bianchi, L.", "Ferri, A."], anno: d.anno - 6 }),
};
const fortuiti = [];
const conta = async (errore, conDoi, scenario) => {
  const n = {};
  for (const m of lista) {
    stato = { articolo: m, ricerca: [m], ...scenario };
    const r = await X.checkOne(scrivi(errore(base(m)), conDoi));
    const esito = r.state + (r.diff ? " con nota" : "");
    n[esito] = (n[esito] || 0) + 1;
    if (errore === errori["autori e anno (di 6) sbagliati"] && !conDoi && r.state === "verde") {
      // Quale cognome del catalogo ha "riconosciuto" lo strumento, se gli autori sono tutti cambiati?
      const rif = X.normalize(scrivi(errore(base(m)), conDoi));
      fortuiti.push(m.author.map((a) => X.normalize(a.family)).filter((c) => c.length >= 3 && rif.includes(c))
        .map((c) => c + " (in \"" + rif.split(" ").find((w) => w.includes(c)) + "\")").join(", "));
    }
  }
  return Object.keys(n).map((s) => n[s] + " " + s).join(", ");
};

(async () => {
  console.log(lista.length + " articoli veri, un errore alla volta\n");
  console.log("Errore".padEnd(34) + "Con DOI".padEnd(28) + "Senza DOI");
  for (const nome in errori)
    console.log(nome.padEnd(34) + (await conta(errori[nome], true)).padEnd(28) + (await conta(errori[nome], false)));
  console.log("\nVerdi con autori e anno sbagliati, cognome trovato per caso dentro un'altra parola:\n  " + fortuiti.join("\n  "));
  console.log("\nStesse prove, cambiando le risposte dei cataloghi (errore: anno sbagliato di 1)\n");
  const e = errori["anno sbagliato di 1"], g = errori["(nessun errore)"];
  const riga = async (t, s) => console.log(t.padEnd(54) + ("con DOI: " + await conta(e, true, s)).padEnd(26) + ("senza DOI: " + await conta(e, false, s)).padEnd(26) + "giusti senza DOI: " + await conta(g, false, s));
  await riga("Crossref risponde, gli altri cataloghi sono spenti", { altriSpenti: true });
  await riga("La ricerca di Crossref non trova l'articolo", { ricerca: [] });
})();
