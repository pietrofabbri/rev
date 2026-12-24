// Prova come un utente vero, in un browser, con i cataloghi finti: computer, telefono, tastiera,
// cataloghi lenti o che rifiutano (429), rete assente, più di 30 riferimenti, interruzione.
// Serve Playwright con Chromium. Uso: node tests/browser.js [cartella per le schermate]
"use strict";
const assert = require("assert"), http = require("http"), fs = require("fs"), path = require("path");
let pw; try { pw = require("playwright"); } catch (e) { pw = require("/usr/local/lib/node_modules_global/playwright"); }
const RADICE = path.join(__dirname, ".."), FOTO = process.argv[2];
const TIPI = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".mjs": "text/javascript" };
const server = http.createServer((q, r) => {
  const f = path.join(RADICE, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html"));
  fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "Content-Type": TIPI[path.extname(f)] || "text/plain" }); r.end(e ? "" : b); });
});
const cors = { "access-control-allow-origin": "*" };
const json = (route, corpo, status = 200, headers = cors) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(corpo) });
const CATALOGO = [["Attention is all you need", "Vaswani", 2017], ["Machine learning in medicine", "Rajkomar", 2019], ["RETRACTED: Uno studio annullato dalla rivista", "Neri", 1998]];
const LIBRI = [["Come si fa una tesi di laurea", "Umberto Eco", [1977]], ["Il paese mancato", "Guido Crainz", [2003]]];
// Cataloghi finti. `opz.crossref(route)` può sostituire la risposta di Crossref.
async function cataloghi(ctx, opz = {}) {
  await ctx.route(/^https:\/\//, async (route) => {
    const u = decodeURIComponent(route.request().url());
    if (u.includes("api.crossref.org")) {
      if (opz.crossref && (await opz.crossref(route))) return;
      return json(route, { message: { items: CATALOGO.filter((x) => u.toLowerCase().includes(x[0].replace("RETRACTED: ", "").toLowerCase())).map((x) => ({ DOI: "10.1/a", type: "journal-article", title: [x[0]], author: [{ family: x[1], given: "A." }], issued: { "date-parts": [[x[2]]] } })) } });
    }
    if (u.includes("openlibrary.org")) return json(route, { docs: LIBRI.filter((x) => u.includes(x[0])).map((x) => ({ title: x[0], author_name: [x[1]], first_publish_year: x[2][0], publish_year: x[2], key: "/works/OL1W" })) });
    if (u.includes("openalex")) return json(route, { is_retracted: false });
    if (u.includes("googleapis")) return json(route, {});
    return route.abort();
  });
}
const MISTO = "Riferimenti bibliografici\nVaswani, A. (2017). Attention is all\nyou need. NeurIPS.\nBianchi, L. (2019). Machine learning in medicine. Rivista, 3, 1-9.\n" +
  "Umberto Eco, Come si fa una tesi di laurea, Milano, Bompiani, 1977\nG. Crainz, Il paese mancato, Donzelli, Roma 1995.\n" +
  "Luca Bianchi, Teoria generale delle biblioteche invisibili, Bologna, Il Mulino, 2019\nLegge 7 agosto 1990, n. 241, Nuove norme sul procedimento amministrativo\n\nCiao\n";
const tanti = (n) => Array.from({ length: n }, (_, i) => "Rossi, M. (2001). Un titolo inventato che nessuno conosce " + i + ". Editore.").join("\n");
const prove = [];
const prova = (nome, fn, opz) => prove.push([nome, fn, opz || {}]);
const esiti = (p) => p.$$eval("#rev-rows .pill", (l) => l.map((x) => x.textContent));
const finito = (p, t = 30000) => p.waitForFunction(() => !document.getElementById("rev-run").disabled && !document.getElementById("rev-results").classList.contains("hidden"), null, { timeout: t });

prova("bibliografia mista: esiti, conteggi, messaggi", async (p) => {
  await p.fill("#rev-input", MISTO); await p.click("#rev-run"); await finito(p);
  assert.deepStrictEqual(await esiti(p), ["Trovato", "Da controllare", "Trovato", "Trovato", "Non trovato", "Non lo sappiamo"]);
  const s = await p.textContent("#rev-summary"); assert.ok(s.includes("Su 6 riferimenti: 3 trovati (1 con un dato che non abbiamo potuto controllare), 1 da controllare, 1 non trovato, 1 su cui non sappiamo rispondere."), s);
  assert.ok((await p.textContent("#rev-skipped")).includes("Una riga era troppo corta"));
  assert.strictEqual(await p.isVisible("#rev-retry"), false); assert.strictEqual(await p.isVisible("#rev-next"), false);
});
prova("solo tastiera: Ctrl+Invio, il fuoco arriva al risultato, poi ai link", async (p) => {
  await p.focus("#rev-input"); await p.keyboard.insertText(MISTO); await p.keyboard.press("Control+Enter"); await finito(p);
  assert.strictEqual(await p.evaluate(() => document.activeElement.id), "rev-summary");
  await p.keyboard.press("Tab"); assert.strictEqual(await p.evaluate(() => document.activeElement.tagName), "A");
  // Anche con Tab dal campo: Controlla è il primo pulsante, e Invio lo aziona.
  await p.focus("#rev-input"); await p.keyboard.press("Tab"); assert.strictEqual(await p.evaluate(() => document.activeElement.id), "rev-run");
  await p.keyboard.press("Enter"); await p.waitForFunction(() => document.getElementById("rev-status").textContent === "Fatto.");
});
for (const [nome, w] of [["telefono 360", 360], ["telefono 390", 390], ["ingrandito al 400%", 320]])
  prova(nome + ": niente scorre di lato, pulsanti grandi", async (p) => {
    await p.fill("#rev-input", MISTO + "Neri, A. (2020). Titolo con un indirizzo lungo. https://www.esempio.it/" + "percorsolunghissimo".repeat(8)); await p.click("#rev-run"); await finito(p);
    const m = await p.evaluate(() => ({ l: document.documentElement.scrollWidth - innerWidth, t: [...document.querySelectorAll(".table-wrap")].map((x) => x.scrollWidth - x.clientWidth),
      f: parseFloat(getComputedStyle(document.getElementById("rev-input")).fontSize), b: [...document.querySelectorAll(".actions .btn")].filter((x) => x.offsetHeight).map((x) => x.offsetHeight) }));
    assert.ok(m.l <= 0, "pagina più larga di " + m.l); assert.ok(m.t.every((x) => x <= 1), "tabella " + m.t); assert.ok(m.f >= 16); assert.ok(m.b.every((x) => x >= 44), "pulsanti " + m.b);
    assert.ok(await p.isVisible(".num-in"));
  }, { viewport: { width: w, height: 740 }, isMobile: true, hasTouch: true });
prova("Crossref risponde 429 senza intestazioni (come quello vero): avviso, attesa, poi risultato", async (p) => {
  await p.fill("#rev-input", "Vaswani, A. (2017). Attention is all you need. NeurIPS."); await p.click("#rev-run");
  await p.waitForFunction(() => /Crossref è lento o ha troppe richieste: aspettiamo/.test(document.getElementById("rev-status").textContent));
  assert.ok(await p.isVisible("#rev-stop")); await finito(p); assert.deepStrictEqual(await esiti(p), ["Trovato"]);
}, { crossref: (() => { let n = 0; return async (r) => (++n === 1 ? (await r.fulfill({ status: 429, body: "" }), true) : false); })() });
prova("Crossref che non risponde mai: \"non lo sappiamo\", poi Riprova", async (p, stato) => {
  await p.evaluate(() => { window.REV_CONFIG.waitsMs = [50, 50, 50]; });
  await p.fill("#rev-input", "Vaswani, A. (2017). Attention is all you need. NeurIPS.\nUmberto Eco, Come si fa una tesi di laurea, Milano, Bompiani, 1977"); await p.click("#rev-run"); await finito(p);
  assert.deepStrictEqual(await esiti(p), ["Non lo sappiamo", "Trovato"]);
  assert.ok((await p.textContent("#rev-rows")).includes("Crossref non ha risposto"));
  stato.giu = false; await p.click("#rev-retry"); await p.waitForFunction(() => document.querySelector("#rev-rows .pill").textContent === "Trovato");
  await finito(p); assert.strictEqual(await p.isVisible("#rev-retry"), false);
}, { giu: true, crossref: async (r, s) => (s.giu ? (await r.fulfill({ status: 429, body: "" }), true) : false) });
prova("catalogo lento: si può interrompere e i risultati pronti restano", async (p) => {
  await p.fill("#rev-input", tanti(8)); await p.click("#rev-run"); await p.waitForFunction(() => /^[1-9]/.test(document.getElementById("rev-count").textContent));
  await p.click("#rev-stop"); await finito(p, 5000);
  const e = await esiti(p); assert.strictEqual(e.length, 8); assert.ok(e.includes("Non trovato") && e.includes("Non lo sappiamo")); assert.ok(await p.isVisible("#rev-retry"));
}, { crossref: async (r) => { await new Promise((f) => setTimeout(f, 700)); return false; } });
prova("35 riferimenti: si dice che ne restano 5, e si controllano", async (p) => {
  await p.fill("#rev-input", tanti(35)); await p.click("#rev-run"); await finito(p, 60000);
  assert.ok((await p.textContent("#rev-summary")).includes("Restano 5 riferimenti non ancora controllati"));
  assert.strictEqual(await p.textContent("#rev-next"), "Controlla i successivi 5"); await p.click("#rev-next");
  await p.waitForFunction(() => document.querySelectorAll("#rev-rows tr").length === 5); await finito(p);
  assert.strictEqual(await p.textContent("#rev-rows td.num"), "31"); assert.strictEqual(await p.isVisible("#rev-next"), false);
});
prova("senza rete: lo si dice subito e il testo resta", async (p) => {
  await p.fill("#rev-input", MISTO); await p.context().setOffline(true); await p.click("#rev-run");
  assert.ok((await p.textContent("#rev-status")).includes("senza connessione")); assert.strictEqual(await p.inputValue("#rev-input"), MISTO);
});
prova("articolo ritirato: etichetta \"Ritirato\", non \"Non trovato\"", async (p) => {
  await p.fill("#rev-input", "Neri, A. (1998). Uno studio annullato dalla rivista. Rivista, 3."); await p.click("#rev-run"); await finito(p);
  assert.deepStrictEqual(await esiti(p), ["Ritirato"]); assert.ok((await p.textContent("#rev-summary")).includes("0 non trovati, 1 ritirato"));
});
prova("campo vuoto e righe troppo corte", async (p) => {
  await p.click("#rev-run"); assert.ok((await p.textContent("#rev-status")).includes("Incolla almeno un riferimento"));
  await p.fill("#rev-input", "ciao"); await p.click("#rev-run"); assert.ok((await p.textContent("#rev-status")).includes("troppo corte"));
});
prova("file Word: la bibliografia finisce nel campo e si controlla", async (p) => {
  await p.setInputFiles("#rev-file", path.join(__dirname, "fixtures", "tesi-di-prova.docx"));
  await p.waitForFunction(() => /Bibliografia trovata: 4 voci/.test(document.getElementById("rev-file-status").textContent));
  await p.click("#rev-run"); await finito(p); assert.strictEqual((await esiti(p)).length, 4);
});

(async () => {
  await new Promise((f) => server.listen(0, f));
  const base = "http://localhost:" + server.address().port + "/index.html";
  const b = await pw.chromium.launch(fs.existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {});
  let ko = 0;
  for (const [nome, fn, opz] of prove) {
    const { crossref, giu, ...ctxOpz } = opz, stato = { giu };
    const ctx = await b.newContext(ctxOpz), p = await ctx.newPage(), guai = [];
    p.on("pageerror", (e) => guai.push(e.message));
    try {
      await cataloghi(ctx, crossref ? { crossref: (r) => crossref(r, stato) } : {}); await p.goto(base); await fn(p, stato); assert.deepStrictEqual(guai, []);
      console.log("ok   " + nome);
    } catch (e) { ko++; console.log("FAIL " + nome + "\n     " + e.message.slice(0, 600)); }
    if (FOTO) await p.screenshot({ path: path.join(FOTO, prove.findIndex((x) => x[0] === nome) + ".png"), fullPage: true }).catch(() => {});
    await ctx.close();
  }
  await b.close(); server.close();
  console.log("\n" + (prove.length - ko) + "/" + prove.length + " prove superate"); process.exit(ko ? 1 : 0);
})();
