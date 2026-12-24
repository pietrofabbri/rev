// Accesso ai cataloghi veri con poche richieste e lente, per le prove dal vivo.
// - una richiesta alla volta per catalogo, con una pausa tra l'una e l'altra;
// - se Crossref o Open Library dicono 429 (troppe richieste) si aspetta sempre di più, poi ci si ferma;
// - se un altro catalogo dice 429, o la rete non lo permette, non lo si interroga più.
// Le risposte si possono salvare e rileggere: così la prova si rifà senza rete.
"use strict";
const fs = require("fs");
const dormi = (ms) => new Promise((f) => setTimeout(f, ms));
const PAUSA = 2500, ATTESE = [15000, 45000, 120000], DA_ASPETTARE = /crossref|openlibrary/;

function creaRete(fetchVero) {
  const code = {}, spenti = {}, risposte = {}, conta = {};
  let fermo = false;
  async function chiedi(url, host) {
    if (fermo) throw new Error("prova fermata: troppi 429 di seguito");
    if (spenti[host]) return spenti[host];
    for (let i = 0; ; i++) {
      conta[host] = (conta[host] || 0) + 1;
      let r;
      // Il segnale di tempo massimo dello strumento non si usa: qui le attese sono volute.
      try { r = await fetchVero(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(60000) }); }
      catch (e) {
        if (DA_ASPETTARE.test(host) && i < 1) { await dormi(PAUSA); continue; }
        const guasto = { status: 0, motivo: String((e.cause && e.cause.message) || e.message).slice(0, 120) };
        if (!DA_ASPETTARE.test(host)) spenti[host] = guasto;
        return guasto;
      }
      if (r.status === 429 && !DA_ASPETTARE.test(host)) return (spenti[host] = { status: 429 });
      if (r.status === 429) {
        if (i >= ATTESE.length) { fermo = true; throw new Error("prova fermata: " + host + " continua a rispondere 429"); }
        const chiesta = 1000 * (parseInt(r.headers.get("retry-after"), 10) || 0);
        console.error("  " + host + ": 429, aspetto " + Math.max(ATTESE[i], chiesta) / 1000 + " s");
        await dormi(Math.max(ATTESE[i], chiesta));
        continue;
      }
      return { status: r.status, corpo: r.ok ? await r.json() : null };
    }
  }
  const forma = (x) => {
    if (!x.status) throw new Error("catalogo non raggiungibile: " + x.motivo);
    return { status: x.status, ok: x.status >= 200 && x.status < 300, json: async () => x.corpo, text: async () => JSON.stringify(x.corpo) };
  };
  const rete = async (url) => {
    if (!risposte[url]) {
      const host = new URL(url).host;
      const turno = (code[host] || Promise.resolve()).then(async () => {
        const x = await chiedi(url, host);
        if (!spenti[host]) await dormi(PAUSA);
        return x;
      });
      code[host] = turno.catch(() => {});
      risposte[url] = await turno;
    }
    return forma(risposte[url]);
  };
  rete.fermata = () => fermo;
  rete.riepilogo = () => Object.keys(conta).map((h) => h + ": " + conta[h] + " richieste" +
    (spenti[h] ? " (" + (spenti[h].status || "non raggiungibile") + ", poi non più interrogato)" : "")).join("; ");
  rete.salva = (file) => fs.writeFileSync(file, JSON.stringify({ data: new Date().toISOString(), risposte: ripulite(risposte) }, null, 1) + "\n");
  return rete;
}
// Di ogni scheda si tengono solo i campi che lo strumento legge (niente riassunti, niente bibliografie).
const CAMPI = ["DOI", "title", "subtitle", "author", "issued", "published-print", "published-online", "type", "container-title", "volume", "issue", "page", "publisher"];
const scheda = (it) => {
  const o = {};
  CAMPI.forEach((c) => { if (it[c] !== undefined) o[c] = it[c]; });
  if (o.author) o.author = o.author.map((a) => (a.family ? { family: a.family, given: a.given } : { name: a.name }));
  return o;
};
function ripulite(risposte) {
  const out = {};
  for (const u in risposte) {
    const x = risposte[u], m = x.corpo && x.corpo.message;
    out[u] = !m ? x : { status: x.status, corpo: { message: m.items ? { items: m.items.map(scheda) } : scheda(m) } };
  }
  return out;
}
function rileggi(file) {
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  // Lo strumento può chiedere a Open Library campi in più rispetto al giorno della prova: conta la domanda, non i campi.
  const chiave = (u) => decodeURIComponent(u).replace(/&fields=[^&]*/, "").toLowerCase(), risposte = {};
  Object.keys(d.risposte).forEach((u) => { risposte[chiave(u)] = d.risposte[u]; });
  const f = async (url) => {
    const x = risposte[chiave(url)];
    if (!x) throw new Error("risposta non registrata: " + url);
    if (!x.status) throw new Error("catalogo non raggiungibile");
    return { status: x.status, ok: x.status >= 200 && x.status < 300, json: async () => x.corpo, text: async () => JSON.stringify(x.corpo) };
  };
  f.data = d.data;
  return f;
}
module.exports = { creaRete, rileggi };
