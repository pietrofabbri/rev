// Test del motore di controllo, senza rete: i cataloghi sono simulati.
// Uso: node tests/run.js
"use strict";
const assert = require("assert");
const path = require("path");

globalThis.REV_CONFIG = {
  maxRefs: 30, concurrency: 2, retryDelayMs: 0,
  localCatalogs: [{ label: "Catalogo degli editori aderenti", url: "data/catalogo-editori.csv" }]
};

let calls = [];
let routes = {};
function reply(status, body){
  return { status, ok: status >= 200 && status < 300,
    json: async () => body, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
}
globalThis.fetch = async (url) => {
  calls.push(url);
  for (const key of Object.keys(routes)) if (url.includes(key)) {
    const r = routes[key];
    return typeof r === "function" ? r(url) : r;
  }
  return reply(200, {});
};

const X = require(path.join(__dirname, "..", "assets", "checker.js"));
globalThis.REV_CHECKER = X;
const E = require(path.join(__dirname, "..", "assets", "estrai.js"));
const fs = require("fs");
const LK = require(path.join(__dirname, "..", "assets", "link.js"));
const tests = [];
function test(name, fn){ tests.push([name, fn]); }
function setup(r){ calls = []; routes = r; X._resetCatalogs(); }

const EMPTY = {
  "catalogo-editori.csv": reply(200, "isbn,autore,titolo,anno,editore,link\n"),
  "api.crossref.org/works?": reply(200, { message: { items: [] } }),
  "googleapis.com/books": reply(200, {}),
  "openlibrary.org": reply(200, { docs: [] }),
  "openalex.org": reply(200, { is_retracted: false })
};

// ---- funzioni pure ----
test("ISBN-13 valido e non valido", () => {
  assert.strictEqual(X.extractISBN("Libro, ISBN 978-0-306-40615-7."), "9780306406157");
  assert.strictEqual(X.extractISBN("Libro, ISBN 978-0-306-40615-8."), null);
  assert.strictEqual(X.extractISBN("Libro 9780306406157 senza prefisso"), "9780306406157");
});
test("ISBN-10 valido", () => {
  assert.strictEqual(X.extractISBN("ISBN 0-306-40615-2"), "0306406152");
});
test("DOI e anno", () => {
  assert.strictEqual(X.extractDOI("Rossi (2020). Titolo. doi:10.1000/xyz123."), "10.1000/xyz123");
  assert.strictEqual(X.extractYear("Eco, U. (1977). Come si fa una tesi"), 1977);
});
test("CSV con virgolette e virgole", () => {
  const rows = X.parseCSV('isbn,autore,titolo,anno,editore,link\n123,"Eco, Umberto","Titolo, con virgola",1980,Bompiani,http://x\n');
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].autore, "Eco, Umberto");
  assert.strictEqual(rows[0].titolo, "Titolo, con virgola");
});
test("divisione dei riferimenti e numerazione", () => {
  const r = X.splitRefs("1. Eco, U. (1977). Come si fa una tesi di laurea.\n\ncorto\n[2] Calvino, I. (1988). Lezioni americane. Garzanti.");
  assert.deepStrictEqual(r.length, 2);
  assert.ok(r[0].startsWith("Eco"));
});

test("link di ricerca manuale", () => {
  assert.strictEqual(X.firstSurname("Eco, U. (1977). Come si fa una tesi."), "Eco");
  assert.strictEqual(X.firstSurname("Umberto Eco, Come si fa una tesi, Bompiani 1977"), "Eco");
  const l = X.searchLinks("Eco, U. (1977). Come si fa una tesi.");
  assert.ok(l[0][1].startsWith("https://opac.sbn.it/") && l[0][1].includes("fieldvalue%5B1%5D=Eco%20come%20tesi") && l[0][1].includes("Keywords"));
  assert.strictEqual(l.length, 3);
});

// ---- orchestrazione ----
test("DOI registrato: verde", async () => {
  setup({ ...EMPTY, "api.crossref.org/works/10.": reply(200, { message: { title: ["Attention Is All You Need"], issued: { "date-parts": [[2017]] } } }) });
  const r = await X.checkOne("Vaswani, A. (2017). Attention Is All You Need. NeurIPS. https://doi.org/10.5555/3295222.3295349");
  assert.strictEqual(r.state, "verde");
});
test("DOI ritirato: rosso", async () => {
  setup({ ...EMPTY, "api.crossref.org/works/10.": reply(200, { message: { title: ["Studio ritirato"], issued: { "date-parts": [[2019]] } } }),
    "openalex.org": reply(200, { is_retracted: true }) });
  const r = await X.checkOne("Bianchi (2019). Studio ritirato. doi:10.1234/abc");
  assert.strictEqual(r.state, "rosso");
  assert.ok(r.found.includes("ritirato"));
});
test("DOI con Crossref giù: non verificato, mai rosso", async () => {
  setup({ ...EMPTY, "api.crossref.org/works/10.": reply(503, {}) });
  const r = await X.checkOne("Bianchi (2019). Studio. doi:10.1234/abc");
  assert.strictEqual(r.state, "errore");
});
test("Catalogo aderenti: verde senza interrogare la rete", async () => {
  setup({ ...EMPTY, "catalogo-editori.csv": reply(200,
    'isbn,autore,titolo,anno,editore,link\n9780306406157,"Verdi, Anna",Storia minima della tipografia veneta,2019,Edizioni Esempio,https://example.org/libro\n') });
  const r = await X.checkOne("Verdi, A. (2019). Storia minima della tipografia veneta. Venezia: Edizioni Esempio.");
  assert.strictEqual(r.state, "verde");
  assert.ok(r.found.includes("editori aderenti"));
  assert.ok(!calls.some(u => u.includes("crossref") || u.includes("googleapis")));
});
test("Libro italiano trovato da Google Libri", async () => {
  setup({ ...EMPTY, "googleapis.com/books": reply(200, { items: [{ volumeInfo: {
    title: "Come si fa una tesi di laurea", authors: ["Umberto Eco"], publishedDate: "1977", publisher: "Bompiani", infoLink: "https://books.google.it/x" } }] }) });
  const r = await X.checkOne("Eco, U. (1977). Come si fa una tesi di laurea. Milano: Bompiani.");
  assert.strictEqual(r.state, "verde");
  assert.ok(r.found.includes("Google Libri"));
});
test("ISBN di un altro libro: da controllare", async () => {
  setup({ ...EMPTY, "googleapis.com/books": reply(200, { items: [{ volumeInfo: {
    title: "Manuale di giardinaggio", authors: ["Mario Neri"], publishedDate: "2010" } }] }) });
  const r = await X.checkOne("Eco, U. (1977). Come si fa una tesi di laurea. ISBN 978-0-306-40615-7.");
  assert.strictEqual(r.state, "giallo");
  assert.ok(r.found.includes("titolo diverso"));
});
test("Riferimento inventato: non trovato", async () => {
  setup({ ...EMPTY });
  const r = await X.checkOne("Rossi, M. (2021). Un libro che forse non esiste affatto. Roma: Editore Immaginario.");
  assert.strictEqual(r.state, "rosso");
  assert.ok(r.found.includes("controllato a mano"));
});
test("Un catalogo giù e nessun risultato: non verificato", async () => {
  setup({ ...EMPTY, "api.crossref.org/works?": reply(429, {}) });
  const r = await X.checkOne("Rossi, M. (2021). Un libro che forse non esiste affatto. Roma: Editore Immaginario.");
  assert.strictEqual(r.state, "errore");
});
test("Un catalogo giù ma un altro trova: verde", async () => {
  setup({ ...EMPTY, "api.crossref.org/works?": reply(500, {}), "googleapis.com/books": reply(200, { items: [{ volumeInfo: {
    title: "Lezioni americane", authors: ["Italo Calvino"], publishedDate: "1988", publisher: "Garzanti" } }] }) });
  const r = await X.checkOne("Calvino, I. (1988). Lezioni americane. Milano: Garzanti.");
  assert.strictEqual(r.state, "verde");
});
test("checkAll rispetta il limite e l'ordine", async () => {
  setup({ ...EMPTY });
  const refs = Array.from({ length: 35 }, (_, i) => "Autore" + i + ", A. (2001). Titolo inventato numero " + i + ". Editore.");
  const out = await X.checkAll(refs);
  assert.strictEqual(out.list.length, 30);
  assert.strictEqual(out.results.length, 30);
  assert.ok(out.results.every(r => r && r.state === "rosso"));
});

// ---- casi reali del test dal vivo del 19 nov 2026 (tests/dal-vivo/2026-11-19.md) ----
const CARTER = "Nick Carter, Britain, Ireland and the Italian Risorgimento, Londra, Palgrave Macmillan, 2015, ISBN 978-1-137-29771-6.";
const CURATOLO = "Giacomo Emilio Curatolo, Garibaldi, Vittorio Emanuele, Cavour nei fasti della Patria – Documenti inediti, Bologna, Zanichelli, MCMXI.";
const GARIBALDI = "Giuseppe Garibaldi, I Mille, Torino, Tip. e Lit. Camilla e Bertolero, 1874.";
const BANTI = "Alberto Mario Banti, Il Risorgimento italiano, Roma-Bari, Laterza, 2008, ISBN 9788842085744.";
test("lettura dello stile italiano: titoli con virgole e anno romano", () => {
  assert.strictEqual(X.parseRef(CARTER).title, "Britain, Ireland and the Italian Risorgimento");
  assert.strictEqual(X.parseRef(CARTER).year, 2015);
  assert.strictEqual(X.parseRef(CURATOLO).title, "Garibaldi, Vittorio Emanuele, Cavour nei fasti della Patria – Documenti inediti");
  assert.strictEqual(X.parseRef("Harold Acton, Gli ultimi Borboni di Napoli (1825-1861), Firenze, Giunti Editore, 1997, ISBN 88-09-21256-8.").title, "Gli ultimi Borboni di Napoli (1825-1861)");
  assert.strictEqual(X.mainTitle("Gli ultimi Borboni di Napoli (1825-1861)"), "Gli ultimi Borboni di Napoli");
  assert.strictEqual(X.parseRef("Eco, U. (1977). Come si fa una tesi di laurea. Milano: Bompiani.").title, "Come si fa una tesi di laurea");
});
test("cognomi composti", () => {
  assert.strictEqual(X.surnameOf("Denis Mack Smith"), "Mack Smith");
  assert.strictEqual(X.surnameOf("Raffaele de Cesare"), "de Cesare");
  assert.strictEqual(X.surnameOf("Gigi Di Fiore"), "Di Fiore");
  assert.strictEqual(X.surnameOf("Giuseppe Cesare Abba"), "Abba");
  assert.strictEqual(X.surnameOf("Alexandre Dumas (padre)"), "Dumas");
  assert.ok(X.searchLinks("Denis Mack Smith, I Savoia re d'Italia, Milano, Rizzoli, 1990.")[0][1].includes("fieldvalue%5B1%5D=Mack%20Smith%20savoia"));
  assert.ok(X.searchLinks("FOFI, Goffredo, Il ’68 senza Lenin, Roma, e/o, 1998.")[0][1].includes("fieldvalue%5B1%5D=Fofi%20senza%20lenin"));
});
test("titolo corto di Crossref non combacia con tutto", async () => {
  setup({ ...EMPTY, "api.crossref.org/works?": reply(200, { message: { items: [
    { DOI: "10.4135/x", title: ["Garibaldi, Giuseppe"], author: [], issued: { "date-parts": [[2013]] } },
    { DOI: "10.1163/y", title: ["Documenti"], issued: { "date-parts": [[1973]] } } ] } }) });
  const r = await X.checkOne(GARIBALDI);
  assert.strictEqual(r.state, "rosso");
});
test("Open Library cercato per titolo e autore", async () => {
  setup({ ...EMPTY, "openlibrary.org": (url) => url.includes("title=") && url.includes("author=Banti")
    ? reply(200, { docs: [{ title: "Il Risorgimento italiano", author_name: ["Alberto Mario Banti"], first_publish_year: 2004, key: "/works/OL1W" }] })
    : reply(200, { docs: [] }) });
  const r = await X.checkOne(BANTI);
  assert.strictEqual(r.state, "verde");
  assert.ok(r.found.includes("Open Library"));
});
test("stesso ISBN in due righe: da controllare, con avviso", async () => {
  setup({ ...EMPTY, "openlibrary.org": reply(200, { docs: [
    { title: "La fine di un regno", author_name: ["Raffaele de Cesare"], first_publish_year: 1900, key: "/works/OL2W" },
    { title: "I Savoia re d'Italia", author_name: ["Denis Mack Smith"], first_publish_year: 1990, key: "/works/OL3W" } ] }) });
  const out = await X.checkAll([
    "Raffaele de Cesare, La Fine di un regno - vol.II, Città di Castello, S. Lapi tipografo editore, 1900, ISBN 88-17-33601-7.",
    "Denis Mack Smith, I Savoia re d'Italia, Milano, Rizzoli, 1990, ISBN 88-17-33601-7."]);
  assert.ok(out.results.every(r => r.state === "giallo" && r.found.includes("Lo stesso ISBN")));
});
test("ISBN di un altro libro: il verde del titolo non basta", async () => {
  setup({ ...EMPTY, "openlibrary.org": (url) => url.includes("isbn=")
    ? reply(200, { docs: [{ title: "Borbonia felix", author_name: ["Renata De Lorenzo"], key: "/works/OL9W" }] })
    : reply(200, { docs: [{ title: "Il Risorgimento italiano", author_name: ["Alberto Mario Banti"], first_publish_year: 2004, key: "/works/OL1W" }] }) });
  const r = await X.checkOne("Alberto Mario Banti, Il Risorgimento italiano, Roma-Bari, Laterza, 2008, ISBN 978-88-8402-830-3.");
  assert.strictEqual(r.state, "giallo");
  assert.ok(r.found.includes("titolo diverso") && r.found.includes("Borbonia felix"));
});
test("ISBN giusto confermato da Open Library: verde", async () => {
  setup({ ...EMPTY, "openlibrary.org": (url) => url.includes("isbn=")
    ? reply(200, { docs: [{ title: "Il Risorgimento italiano (Economica Laterza) (Italian Edition)", author_name: ["Alberto M. Banti"], key: "/works/OL1W" }] })
    : reply(200, { docs: [{ title: "Il Risorgimento italiano (Economica Laterza) (Italian Edition)", author_name: ["Alberto Mario Banti"], first_publish_year: 2004, key: "/works/OL1W" }] }) });
  const r = await X.checkOne(BANTI);
  assert.strictEqual(r.state, "verde");
});
// ---- casi reali della prova a secco del 19 nov (articolo di storia con 104 note) ----
test("stile COGNOME, Nome", () => {
  const a = X.parseRef("FANTONI, Gianluca, Italy through the Red Lens, Londra, Palgrave, 2019.");
  assert.strictEqual(a.surname, "Fantoni"); assert.strictEqual(a.title, "Italy through the Red Lens"); assert.strictEqual(a.year, 2019);
  const b = X.parseRef("MASONI, Tullio, VECCHI, Paolo, Cinenotizie in poesia e prosa. Zavattini e la non-fiction, Torino, Lindau, 2000, p. 3.");
  assert.strictEqual(b.surname, "Masoni"); assert.strictEqual(b.title, "Cinenotizie in poesia e prosa. Zavattini e la non-fiction"); assert.strictEqual(b.year, 2000);
  const c = X.parseRef("BARLETTA, Luigi (a cura di), Scritti scostumati per uno zibaldone gregorettiano, Napoli, Guida, 2012, p. 14.");
  assert.strictEqual(c.title, "Scritti scostumati per uno zibaldone gregorettiano");
  const d = X.parseRef("BRUNETTA, Gian Piero, Cent’anni di cinema italiano. Dal 1945 ai giorni nostri, vol. 2, Roma-Bari, Laterza, 2004.");
  assert.strictEqual(d.surname, "Brunetta"); assert.ok(d.title.startsWith("Cent’anni di cinema italiano"));
  const e = X.parseRef("DELLA CASA, Stefano, «Il cinema militante», in CANOVA, Gianni (ed.), Storia del cinema italiano, Venezia, Marsilio, 2002, pp. 3-9.");
  assert.strictEqual(e.surname, "Della Casa"); assert.strictEqual(e.title, "Il cinema militante");
});
test("articolo di quotidiano: mai rosso", async () => {
  setup({ ...EMPTY });
  const ref = "CRESPI, Alberto, «Gregoretti: “Nel ’69 l’Italia era nel futuro”», in l’Unità, 21 novembre 1999, p. 4.";
  assert.ok(X.isNewspaper(ref));
  const r = await X.checkOne(ref);
  assert.strictEqual(r.state, "errore"); assert.ok(r.found.includes("Articolo di giornale"));
  assert.ok(!X.isNewspaper("DELLA CASA, Stefano, «Il cinema militante», in Storia del cinema italiano, Venezia, Marsilio, 2002."));
});
// ---- lettura dei file e note/bibliografia ----
test("Word: bibliografia finale e note a piè di pagina", async () => {
  const buf = fs.readFileSync(path.join(__dirname, "fixtures", "tesi-di-prova.docx"));
  const doc = await E.readDocx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.strictEqual(doc.notes.length, 6);
  const bib = E.findBibliography(doc.paragraphs);
  assert.strictEqual(bib.length, 4);
  assert.ok(bib[0].startsWith("CRAINZ"));
  assert.ok(!bib.some(b => b.includes("Grazie")));
  const r = E.analyzeNotes(doc.notes, bib);
  assert.strictEqual(r.rinvii, 1);
  assert.strictEqual(r.abbreviate, 2);
  assert.strictEqual(r.commento, 1);
  assert.deepStrictEqual(r.mancanti, ["GINSBORG"]);
  assert.strictEqual(r.nonCitate.length, 1);
  assert.ok(r.nonCitate[0].startsWith("BRUNETTA"));
});
test("Word: riquadri, spostamenti, trattini e caratteri scritti a numero", () => {
  const t = (s) => "<w:r><w:t>" + s + "</w:t></w:r>", legge = (x) => E.paragraphs(x).map((p) => p.text);
  const box = "<w:txbxContent><w:p>" + t("Riquadro.") + "</w:p></w:txbxContent>";
  assert.deepStrictEqual(legge("<w:p>" + t("Prima. ") + '<w:r><mc:AlternateContent><mc:Choice Requires="wps">' + box + "</mc:Choice><mc:Fallback>" + box + "</mc:Fallback></mc:AlternateContent></w:r>" + t("Dopo.") + "</w:p>"), ["Prima. Dopo.", "Riquadro."]);
  assert.deepStrictEqual(legge('<w:p w:rsidR="1"/><w:p><w:moveFrom w:id="1">' + t("Spostata.") + "</w:moveFrom>" + t("Resta.") + '</w:p><w:p><w:moveTo w:id="2">' + t("Spostata.") + "</w:moveTo></w:p>"), ["Resta.", "Spostata."]);
  assert.deepStrictEqual(legge("<w:p>" + t("1939") + "<w:r><w:noBreakHyphen/></w:r>" + t("1945, l&#8217;et&#xE0; &#60;b&#62; &amp;lt;") + "</w:p>"), ["1939-1945, l’età <b> &lt;"]);
});
test("Testo semplice: codifiche vecchie, e parole spezzate nei PDF", () => {
  const testo = "Perché l’età è così.";
  for (const b of [Buffer.from(testo), Buffer.from("\ufeff" + testo), Buffer.from("\ufeff" + testo, "utf16le"), Buffer.from([80,101,114,99,104,233,32,108,146,101,116,224,32,232,32,99,111,115,236,46])]) assert.strictEqual(E.decodeText(b), testo);
  assert.strictEqual(E.joinPdfLines(["La responsabi-", "lità dal 1939-", "1945 è nota"])[0].text, "La responsabilità dal 1939-1945 è nota");
});
test("PDF: via numeri di pagina e testatine, resta il testo", () => {
  const pagina = (n) => ["Capitolo primo", "Testo uno di pagina " + n + ".", "Altra riga " + "abc"[n - 1] + ".", "Nel 1950 finì.", "Riga quarta " + "xyz"[n - 1] + ".", String(n)];
  const r = E.stripRunning([1, 2, 3].map(pagina));
  assert.ok(!r.includes("Capitolo primo") && !r.includes("2")); assert.strictEqual(r.filter((l) => l === "Nel 1950 finì.").length, 3);
  assert.deepStrictEqual(E.stripRunning([["Titolo", "1950"]]), ["Titolo", "1950"]);
});
test("Ibidem nella prima nota", () => {
  const r = E.analyzeNotes(["Ibidem, p. 3.", "FOFI, Goffredo, Il ’68 senza Lenin, Roma, e/o, 1998.", "a", "b", "c"], ["FOFI, Goffredo, Il ’68 senza Lenin, Roma, e/o, 1998."]);
  assert.strictEqual(r.rinvioIniziale, true);
});
test("PDF: righe a capo riunite in una voce", () => {
  const p = E.joinPdfLines(["Bibliografia", "CRAINZ, Guido, Il paese mancato. Dal miracolo", "economico agli anni Ottanta, Roma, Donzelli, 2003.", "FOFI, Goffredo, Il ’68 senza Lenin, Roma, e/o, 1998."]);
  const bib = E.findBibliography(p);
  assert.strictEqual(bib.length, 2);
  assert.ok(bib[0].endsWith("Donzelli, 2003."));
});
// ---- esportazione ----
test("autori e editore letti dal riferimento", () => {
  const a = X.parseRef("MASONI, Tullio, VECCHI, Paolo, Cinenotizie in poesia e prosa, Torino, Lindau, 2000, p. 3.");
  assert.deepStrictEqual(a.authors, ["Masoni, Tullio", "Vecchi, Paolo"]);
  assert.strictEqual(a.publisher, "Lindau"); assert.strictEqual(a.city, "Torino");
  const b = X.parseRef("Eco, U. (1977). Come si fa una tesi di laurea. Milano: Bompiani.");
  assert.deepStrictEqual(b.authors, ["Eco, U."]); assert.strictEqual(b.publisher, "Bompiani"); assert.strictEqual(b.city, "Milano");
  assert.strictEqual(X.lastFirst("Denis Mack Smith"), "Mack Smith, Denis");
  const c = X.parseRef("DELLA CASA, Stefano, «Il cinema militante», in Storia del cinema italiano, Venezia, Marsilio, 2002.");
  assert.deepStrictEqual(c.authors, ["Della Casa, Stefano"]); assert.strictEqual(c.container, "Storia del cinema italiano");
});
test("RIS e BibTeX: dati del catalogo, edizione del riferimento, esito in nota", () => {
  const list = ["Eco, U. (1977). Come si fa una tesi di laurea. Milano: Bompiani.",
    "Rossi, M. (2021). Un libro che forse non esiste. Roma: Editore Immaginario."];
  const results = [
    { state: "verde", found: "Libro in Google Libri", meta: { source: "Google Libri", type: "book", title: "Come si fa una tesi di laurea", authors: ["Eco, Umberto"], year: 2017, publisher: "La nave di Teseo", isbn: "9788893442312" } },
    { state: "rosso", found: "Non trovato nei cataloghi consultati." }];
  const recs = X.buildRecords(list, results, new Date(2026, 10, 19));
  assert.strictEqual(recs[0].year, 1977);                 // edizione citata, non quella del catalogo
  assert.strictEqual(recs[0].publisher, "Bompiani");
  assert.deepStrictEqual(recs[0].authors, ["Eco, Umberto"]);
  const ris = X.toRIS(recs);
  assert.ok(ris.includes("TY  - BOOK\r\nAU  - Eco, Umberto\r\nTI  - Come si fa una tesi di laurea"));
  assert.ok(ris.includes("N1  - REV, controllo automatico del 19/11/2026: non trovato nei cataloghi."));
  assert.strictEqual((ris.match(/ER  - /g) || []).length, 2);
  const bib = X.toBibTeX(recs);
  assert.ok(bib.startsWith("@book{eco1977,"));
  assert.ok(bib.includes("author = {Eco, Umberto}") && bib.includes("publisher = {Bompiani}"));
  assert.ok(bib.includes("@book{rossi2021,") || bib.includes("@misc{rossi2021,"));
});
test("DOI di DataCite (arXiv): non è rosso", async () => {
  setup({ ...EMPTY, "api.crossref.org/works/10.": reply(404, {}),
    "api.datacite.org/dois/": reply(200, { data: { attributes: { titles: [{ title: "Attention Is All You Need" }], publicationYear: 2017,
      creators: [{ familyName: "Vaswani", givenName: "Ashish" }] } } }) });
  const r = await X.checkOne("Vaswani, A., Shazeer, N. et al. (2017). Attention Is All You Need. https://doi.org/10.48550/arXiv.1706.03762");
  assert.strictEqual(r.state, "verde"); assert.ok(r.found.includes("DataCite"));
  assert.deepStrictEqual(X.parseRef("Vaswani, A., Shazeer, N. et al. (2017). Attention Is All You Need.").authors, ["Vaswani, A.", "Shazeer, N."]);
});
test("DOI assente da Crossref e da DataCite: rosso", async () => {
  setup({ ...EMPTY, "api.crossref.org/works/10.": reply(404, {}), "api.datacite.org/dois/": reply(404, {}) });
  const r = await X.checkOne("Bianchi (2019). Studio inventato. doi:10.1234/nonesiste");
  assert.strictEqual(r.state, "rosso");
});
// ---- link citati ----
test("link e data di consultazione letti dal riferimento", () => {
  const r = "«Addio a Gregoretti», in Collettiva, 5 luglio 2019, URL: < https://www.collettiva.it/archivio/addio-a-gregoretti > (consultato il 12/3/2021).";
  assert.deepStrictEqual(LK.extractURLs(r), ["https://www.collettiva.it/archivio/addio-a-gregoretti"]);
  assert.strictEqual(LK.accessDate(r), "20210312");
  assert.strictEqual(LK.accessDate("Sito, https://x.it (ultima consultazione: 3 marzo 2022)."), "20220303");
  assert.deepStrictEqual(LK.extractURLs("Vaswani (2017). Attention. https://doi.org/10.48550/arXiv.1706.03762"), []);
});
test("sito che non risponde, copia d'archivio vicina alla data", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (url.startsWith("https://archive.org/wayback/available")) {
      assert.ok(url.includes("timestamp=20210312"));
      return reply(200, { archived_snapshots: { closest: { available: true, url: "http://web.archive.org/web/20210310/https://sito-chiuso.it/p", timestamp: "20210310120000", status: "200" } } });
    }
    if (url.startsWith("https://sito-chiuso.it")) throw new TypeError("Failed to fetch");
    return reply(200, {});
  };
  try {
    const r = await LK.checkLink("https://sito-chiuso.it/p", "20210312");
    assert.strictEqual(r.live, "non risponde");
    assert.strictEqual(r.archive.ts, "20210310120000");
    assert.ok(r.archive.url.startsWith("https://web.archive.org/"));
    const h = await LK.checkLink("http://vecchio.it/p", null);
    assert.strictEqual(h.live, "http");
  } finally { globalThis.fetch = saved; }
});
test("errore temporaneo: secondo tentativo", async () => {
  let n = 0;
  setup({ ...EMPTY, "api.crossref.org/works/10.": () => (++n === 1 ? reply(503, {}) :
    reply(200, { message: { title: ["Attention Is All You Need"], issued: { "date-parts": [[2017]] } } })) });
  const r = await X.checkOne("Vaswani, A. (2017). Attention Is All You Need. doi:10.5555/3295222.3295349");
  assert.strictEqual(r.state, "verde");
  assert.strictEqual(n, 2);
});

// ---- dati diversi dal catalogo (R-55) e cognomi interi (R-60) ----
const ARTICOLO = { type: "journal-article", title: "Un titolo qualunque di prova", year: 2020, years: [2020, 2019],
  authors: ["Sørensen, Anna", "De Vries, Jan", "Li, Wei"], pages: "123-130" };
const campi = (ref, m) => X.differences(ref, m || ARTICOLO).map((d) => d.field).join(",");
test("differenze: nessuna nota se i dati tornano", () => {
  const t = "Un titolo qualunque di prova";
  assert.strictEqual(campi(`Sorensen, A., De Vries, J., & Li, W. (2020). ${t}. Rivista, 12(3), 123-130.`), "");
  assert.strictEqual(campi(`Sørensen, A., De Vries, J., & Li, W. (2019). ${t}. Rivista, 12(3), 123–30.`), "", "anno online, pagine abbreviate");
  assert.strictEqual(campi(`Sørensen, A. et al. (2020). ${t}. Rivista, 12.`), "", "et al., senza pagine");
  assert.strictEqual(campi(`Anna Sørensen, Jan De Vries, Wei Li, «${t}», in Rivista, 12 (2020), pp. 123-130`), "", "stile italiano");
});
test("differenze: anno, autori e pagine", () => {
  const t = "Un titolo qualunque di prova";
  assert.strictEqual(campi(`Sørensen, A., De Vries, J., & Li, W. (2014). ${t}. Rivista, 12(3), 123-130.`), "anno");
  assert.strictEqual(campi(`Bianchi, L., De Vries, J., & Li, W. (2020). ${t}. Rivista, 12(3), 123-130.`), "autori");
  assert.strictEqual(campi(`Bianchi, L. et al. (2020). ${t}. Rivista, 12(3), 123-130.`), "autori");
  assert.strictEqual(campi(`Sørensen, A., De Vries, J., & Li, W. (2020). ${t}. Rivista, 12(3), 200-210.`), "pagine");
  assert.strictEqual(campi(`Anna Sørensen, Jan De Vries, Wei Li, «${t}», in Rivista, 12 (2014), pp. 9-20`), "anno,pagine");
});
test("differenze: DOI, ISBN e anni nel titolo non confondono", () => {
  const m = { type: "journal-article", title: "L'Italia del 1945", year: 2003, authors: ["Rossi, Mario"], pages: "1-20" };
  assert.strictEqual(campi("Mario Rossi, «L'Italia del 1945», in Rivista, 12 (2003), pp. 1-20, https://doi.org/10.1000/1999-2001", m), "");
  assert.strictEqual(campi("Mario Rossi, «L'Italia del 1945», in Rivista, 12 (2008), pp. 1-20", m), "anno");
  const b = { type: "book", title: "Come si fa una tesi", year: 1977, authors: ["Eco, Umberto", "Neri, Carla"], pages: "" };
  assert.strictEqual(campi("Umberto Eco, Come si fa una tesi, Milano, Bompiani, 1977, ISBN 978-88-452-0000-1", b), "", "traduttore o curatore in più");
});
test("cognomi: parole intere", () => {
  assert.ok(!X.authorMatch(["Lin"], "Bianchi, L. (2019). Computational Linguistics today."));
  assert.ok(!X.authorMatch(["Long"], "Bianchi, L. (2019). Titolo. In Proceedings (Long Papers)."));
  assert.ok(X.authorMatch(["Lin"], "Lin, C. (2019). Computational Linguistics today."));
});
test("anno sbagliato con DOI: verde con nota, anche in Zotero", async () => {
  setup({ ...EMPTY, "api.crossref.org/works/10.": reply(200, { message: { title: ["Attention Is All You Need"], type: "journal-article",
    author: [{ family: "Vaswani", given: "Ashish" }], issued: { "date-parts": [[2017]] } } }) });
  const ref = "Vaswani, A. (2011). Attention Is All You Need. doi:10.5555/3295222.3295349";
  const r = await X.checkOne(ref);
  assert.strictEqual(r.state, "verde");
  assert.ok(r.found.includes("anno 2017 nel catalogo, 2011 nel riferimento"));
  assert.ok(X.toRIS(X.buildRecords([ref], [r])).includes("Dati diversi dal catalogo"));
});
test("tra due verdi vince quello senza differenze", async () => {
  setup({ ...EMPTY,
    "api.crossref.org/works?": reply(200, { message: { items: [{ DOI: "10.1/r", type: "journal-article", title: ["Lezioni americane"], author: [{ family: "Neri", given: "C." }], issued: { "date-parts": [[1988]] } }] } }),
    "googleapis.com/books": reply(200, { items: [{ volumeInfo: { title: "Lezioni americane", authors: ["Italo Calvino"], publishedDate: "1988", publisher: "Garzanti" } }] }) });
  const r = await X.checkOne("Italo Calvino, Lezioni americane, Milano, Garzanti, 1988");
  assert.strictEqual(r.source, "googlebooks");
  assert.ok(!r.diff);
});

// ---- servizio impeccabile (24 dic 2026): ogni difetto trovato ha qui la sua prova ----
const art = (t, a, y, o) => ({ DOI: "10.1/x", type: "journal-article", title: t ? [t] : [], author: a.map((f) => ({ family: f, given: "A." })), issued: { "date-parts": [[y]] }, ...o });
const cerca = (...items) => ({ ...EMPTY, "api.crossref.org/works?": reply(200, { message: { items } }) });
const conDOI = (it, altro) => ({ ...EMPTY, ...altro, "api.crossref.org/works/10.": reply(200, { message: it }) });
const olib = (d) => ({ ...EMPTY, "openlibrary.org": reply(200, { docs: [{ key: "/works/OL1W", ...d }] }) });
const testo = (r) => r.found.replace(/<[^>]+>/g, "");

test("mai verde: stesso titolo e anno, ma tutti altri autori", async () => {
  setup(cerca(art("Machine learning in medicine", ["Rajkomar", "Dean"], 2019)));
  const r = await X.checkOne("Bianchi, L. (2019). Machine learning in medicine. Rivista, 3, 1-9.");
  assert.strictEqual(r.state, "giallo"); assert.ok(r.found.includes("altri autori") && r.found.includes("Rajkomar"));
});
test("titolo giusto con autori e anno sbagliati: giallo, non \"non trovato\" (R-63)", async () => {
  setup(cerca(art("Attention is all you need", ["Vaswani"], 2017)));
  assert.strictEqual((await X.checkOne("Bianchi, L. (2009). Attention is all you need. NeurIPS.")).state, "giallo");
});
test("titolo di una parola uguale per caso: nessun abbinamento", async () => {
  setup(cerca(art("Memoria", ["Neri"], 2004)));
  assert.strictEqual((await X.checkOne("Bianchi, L. (2019). Memoria. Torino: Einaudi.")).state, "rosso");
});
test("mai verde: DOI senza titolo nel catalogo", async () => {
  setup(conDOI(art("", ["Neri"], 2019)));
  const r = await X.checkOne("Neri, L. (2019). Un titolo qualsiasi. doi:10.1234/abc");
  assert.strictEqual(r.state, "giallo"); assert.ok(r.found.includes("non riporta il titolo"));
});
test("mai verde: DOI di un titolo generico contenuto nel riferimento", async () => {
  setup(conDOI(art("Introduction", ["Neri"], 2019)));
  assert.strictEqual((await X.checkOne("Neri, L. (2019). Introduction to quantum cooking for students. doi:10.1234/abc")).state, "giallo");
});
test("mai verde: una parola del titolo sostituita", async () => {
  setup(cerca(art("Deep learning models for early detection of lung cancer in smokers", ["Neri"], 2019)));
  const r = await X.checkOne("Neri, A. (2019). Deep learning models for early detection of liver cancer in smokers. Rivista.");
  assert.strictEqual(r.state, "giallo"); assert.ok(r.found.includes("lung cancer"));
});
test("mai verde: un \"not\" tolto, un numero cambiato, una riga illeggibile con titolo di una parola", async () => {
  setup(cerca(art("Coffee does not reduce mortality in adults with diabetes", ["Neri"], 2019)));
  assert.strictEqual((await X.checkOne("Neri, A. (2019). Coffee does reduce mortality in adults with diabetes. Rivista.")).state, "giallo");
  setup(cerca(art("Effects of vitamin D in phase 2 trials of asthma", ["Neri"], 2019)));
  assert.strictEqual((await X.checkOne("Neri, A. (2019). Effects of vitamin D in phase 3 trials of asthma. Rivista.")).state, "giallo");
  setup(conDOI(art("Memoria", ["Neri"], 2019)));
  assert.strictEqual((await X.checkOne("Memoria e altre cose 2019 doi:10.1234/abc")).state, "giallo");
});
test("alfabeti non latini: si confrontano, e se non si trova nulla \"non lo sappiamo\"", async () => {
  setup({ ...EMPTY }); let r = await X.checkOne("Иванов, И. (2015). История русской библиографии. Москва: Наука.");
  assert.strictEqual(r.state, "errore"); assert.ok(r.found.includes("alfabeto non latino"));
  setup(conDOI(art("История русской библиографии", ["Иванов"], 2015)));
  assert.strictEqual((await X.checkOne("Иванов, И. (2015). История русской библиографии. Москва: Наука. doi:10.1234/abc")).state, "verde");
});
test("sottotitolo mancante: verde con nota sul titolo", async () => {
  setup(cerca(art("Il paese degli archivi: storia di una rivoluzione silenziosa", ["Neri"], 2019)));
  const r = await X.checkOne("Neri, A. (2019). Il paese degli archivi. Rivista, 3.");
  assert.strictEqual(r.state, "verde"); assert.deepStrictEqual(r.diff.map((d) => d.field), ["titolo"]);
});
test("l'autore non si cerca nel titolo", async () => {
  setup(cerca(art("Vita di Garibaldi", ["Garibaldi"], 1998)));
  assert.notStrictEqual((await X.checkOne("Mario Rossi, Vita di Garibaldi, Torino, Einaudi, 1998")).state, "verde");
});
test("articolo ritirato riconosciuto dal titolo; se non si può sapere, lo si dice", async () => {
  setup(conDOI(art("RETRACTED: Attention is all you need", ["Vaswani"], 2017), { "openalex.org": reply(500, {}) }));
  assert.strictEqual((await X.checkOne("Vaswani, A. (2017). Attention is all you need. doi:10.1234/abc")).state, "rosso");
  setup(conDOI(art("Attention is all you need", ["Vaswani"], 2017), { "openalex.org": reply(500, {}) }));
  const r = await X.checkOne("Vaswani, A. (2017). Attention is all you need. doi:10.1234/abc");
  assert.strictEqual(r.state, "verde"); assert.ok(testo(r).includes("Non controllato: se l&#39;articolo") || testo(r).includes("Non controllato: se l'articolo"));
  assert.strictEqual(r.limits.length, 1);
});
test("ISBN impossibile: da controllare", async () => {
  setup(olib({ title: "Lezioni americane", author_name: ["Italo Calvino"], first_publish_year: 1988, publish_year: [1988] }));
  const r = await X.checkOne("Italo Calvino, Lezioni americane, Milano, Garzanti, 1988, ISBN 978-88-04-31118-0");
  assert.strictEqual(r.state, "giallo"); assert.ok(r.found.includes("non è valido"));
});
test("ISBN valido che nessuno conosce, o catalogo muto: lo si dice", async () => {
  const libro = { title: "Lezioni americane", author_name: ["Italo Calvino"], first_publish_year: 1988, publish_year: [1988], key: "/w" };
  const ref = "Italo Calvino, Lezioni americane, Milano, Garzanti, 1988, ISBN 9780306406157";
  setup({ ...EMPTY, "openlibrary.org": (u) => reply(200, { docs: u.includes("isbn=") ? [] : [libro] }) });
  let r = await X.checkOne(ref); assert.strictEqual(r.state, "verde"); assert.ok(r.found.includes("nessun catalogo consultato lo conosce"));
  setup({ ...EMPTY, "openlibrary.org": (u) => (u.includes("isbn=") ? reply(500, {}) : reply(200, { docs: [libro] })) });
  r = await X.checkOne(ref); assert.strictEqual(r.state, "verde"); assert.ok(r.found.includes("un catalogo non ha risposto"));
});
test("ISBN sconosciuto a Google: si cerca il titolo", async () => {
  setup({ ...EMPTY, "googleapis.com/books": (u) => reply(200, u.includes("isbn%3A") ? {} : { items: [{ volumeInfo: { title: "Lezioni americane", authors: ["Italo Calvino"], publishedDate: "1988" } }] }) });
  assert.strictEqual((await X.checkOne("Italo Calvino, Lezioni americane, Milano, Garzanti, 1988, ISBN 9780306406157")).state, "verde");
});
test("Open Library: anno tra le edizioni note, nessun avviso; altrimenti \"non controllato\" (R-62)", async () => {
  const libro = { title: "Il paese mancato", author_name: ["Guido Crainz"], first_publish_year: 2003, publish_year: [2003, 2005] };
  setup(olib(libro)); let r = await X.checkOne("Guido Crainz, Il paese mancato, Roma, Donzelli, 2005");
  assert.strictEqual(r.state, "verde"); assert.strictEqual(r.limits.length, 0);
  setup(olib(libro)); r = await X.checkOne("Guido Crainz, Il paese mancato, Roma, Donzelli, 1995");
  assert.strictEqual(r.state, "verde"); assert.ok(!r.diff); assert.ok(r.limits[0].includes("l'anno 1995"));
});
test("libro: Google ha un'altra edizione, Open Library conosce quella citata: nessun falso allarme", async () => {
  const google = { items: [{ volumeInfo: { title: "Come si fa una tesi di laurea", authors: ["Umberto Eco"], publishedDate: "1983" } }] };
  const ol = (anni) => reply(200, { docs: [{ title: "Come si fa una tesi di laurea", author_name: ["Umberto Eco"], first_publish_year: anni[0], publish_year: anni, key: "/w" }] });
  const ref = "Umberto Eco, Come si fa una tesi di laurea, Milano, Bompiani, 1977";
  setup({ ...EMPTY, "googleapis.com/books": reply(200, google), "openlibrary.org": ol([1977, 1983]) });
  let r = await X.checkOne(ref); assert.strictEqual(r.source, "openlibrary"); assert.ok(!r.diff);
  setup({ ...EMPTY, "googleapis.com/books": reply(200, google), "openlibrary.org": ol([1989]) });
  r = await X.checkOne(ref); assert.strictEqual(r.source, "googlebooks"); assert.strictEqual(r.diff[0].field, "anno");
});
test("libro abbinato a una sua recensione: i dati della recensione non contano (R-70)", async () => {
  const rec = art("Le città invisibili", ["Ricciardelli", "Calvino"], 1973, { page: "542", "container-title": ["Books Abroad"] });
  const ref = "Calvino, I. (1972). Le città invisibili. Torino: Einaudi.";
  const libro = { title: "Le città invisibili", author_name: ["Italo Calvino"], first_publish_year: 1972, publish_year: [1972], key: "/w" };
  setup(cerca(rec)); let r = await X.checkOne(ref);
  assert.strictEqual(r.state, "verde"); assert.ok(!r.diff); assert.ok(r.found.includes("recensione") && r.limits[0].includes("anno"));
  setup({ ...cerca(rec), "openlibrary.org": reply(200, { docs: [libro] }) });
  assert.strictEqual((await X.checkOne(ref)).source, "openlibrary");
  // Un libro con l'anno sbagliato non si nasconde dietro la recensione.
  setup({ ...cerca(rec), "googleapis.com/books": reply(200, { items: [{ volumeInfo: { title: "Le città invisibili", authors: ["Italo Calvino"], publishedDate: "1972" } }] }) });
  r = await X.checkOne("Calvino, I. (1962). Le città invisibili. Torino: Einaudi."); assert.strictEqual(r.source, "googlebooks"); assert.strictEqual(r.diff[0].field, "anno");
  setup(cerca(rec)); assert.notStrictEqual((await X.checkOne("Moravia, A. (1972). Le città invisibili. Torino: Einaudi.")).state, "verde");
  // Un articolo vero resta confrontato come prima.
  setup(cerca(rec)); assert.ok((await X.checkOne("Ricciardelli, M., Calvino, I. (1983). Le città invisibili. Books Abroad, 47(3), 542.")).diff);
});
test("solo le pagine non tornano: la nota avvisa che può sbagliare il catalogo (R-61)", async () => {
  setup(cerca(art("Il paese degli archivi", ["Neri"], 2019, { page: "11-20" })));
  assert.ok((await X.checkOne("Neri, A. (2019). Il paese degli archivi. Rivista, 3, 1-10.")).found.includes("guarda la prima pagina"));
});
test("DOI inesistente ma opera vera: da controllare, con l'opera trovata", async () => {
  setup({ ...cerca(art("Attention is all you need", ["Vaswani"], 2017)), "api.crossref.org/works/10.": reply(404, {}), "api.datacite.org": reply(404, {}), "doi.org/api/handles": reply(404, {}) });
  const r = await X.checkOne("Vaswani, A. (2017). Attention is all you need. doi:10.1234/sbagliato");
  assert.strictEqual(r.state, "giallo"); assert.ok(r.found.includes("non esiste") && r.found.includes("10.1/x"));
});
test("DOI di un'altra agenzia (mEDRA), o doi.org muto: non lo sappiamo, mai \"non trovato\"", async () => {
  const no = { ...EMPTY, "api.crossref.org/works/10.": reply(404, {}), "api.datacite.org": reply(404, {}) };
  const ref = "Rossi, M. (2012). La nascita del catasto. Studi storici. doi:10.1447/12345";
  setup({ ...no, "doi.org/api/handles": reply(200, { responseCode: 1 }) });
  let r = await X.checkOne(ref); assert.strictEqual(r.state, "errore"); assert.ok(r.found.includes("agenzia"));
  setup({ ...no, "doi.org/api/handles": () => { throw new TypeError("Failed to fetch"); } });
  r = await X.checkOne(ref); assert.strictEqual(r.state, "errore"); assert.ok(r.retry);
});
test("DOI copiati male", () => {
  const d = (s) => X.extractDOI(s);
  assert.strictEqual(d("https://doi.org/10.1016/S0140-6736(97)11096-0)."), "10.1016/S0140-6736(97)11096-0");
  assert.strictEqual(d("doi 10.1002/abc(12)"), "10.1002/abc(12)");
  assert.strictEqual(d("https://doi.org/10.1016%2Fj.cell.2010.01.001"), "10.1016/j.cell.2010.01.001");
  assert.strictEqual(d("DOI: 10.1016/ j.cell.2010.01.001"), "10.1016/j.cell.2010.01.001");
  assert.strictEqual(d("<https://doi.org/10.1000/abc>"), "10.1000/abc");
  assert.strictEqual(d("«…», doi:10.1000/abc»"), "10.1000/abc");
});
test("risposta senza i campi attesi, o pagina HTML: guasto, non \"non trovato\"", async () => {
  const ref = "Rossi, M. (2021). Un libro che forse non esiste affatto. Roma: Editore.";
  for (const b of [reply(200, { status: "ok" }), { status: 200, ok: true, json: async () => { throw new Error("<html>"); } }]) {
    setup({ ...EMPTY, "api.crossref.org/works?": b });
    const r = await X.checkOne(ref); assert.strictEqual(r.state, "errore"); assert.ok(r.retry && r.found.includes("Crossref"));
  }
});
test("429: si aspetta e si riprova; Crossref bloccato dal browser è trattato allo stesso modo", async () => {
  for (const guasto of [() => reply(429, {}), () => { throw new TypeError("Failed to fetch"); }]) {
    let n = 0; const ok = reply(200, { message: { items: [art("Attention is all you need", ["Vaswani"], 2017)] } });
    setup({ ...EMPTY, "api.crossref.org/works?": () => (++n < 3 ? guasto() : ok) });
    assert.strictEqual((await X.checkOne("Vaswani, A. (2017). Attention is all you need. NeurIPS.")).state, "verde");
    assert.strictEqual(n, 3);
  }
});
test("429 che insiste: dopo quattro tentativi il catalogo non si interroga più", async () => {
  let n = 0;
  setup({ ...EMPTY, "api.crossref.org/works?": () => { n++; return reply(429, {}); } });
  const out = await X.checkAll(Array.from({ length: 8 }, (_, i) => "Rossi, M. (2001). Titolo inventato numero " + i + ". Editore."));
  assert.strictEqual(n, 4); assert.ok(out.results.every((r) => r.state === "errore" && r.retry));
});
test("Google Libri con quota finita: una sola richiesta", async () => {
  let n = 0;
  setup({ ...EMPTY, "googleapis.com/books": () => { n++; return reply(429, {}); } });
  await X.checkAll(Array.from({ length: 5 }, (_, i) => "Rossi, M. (2001). Titolo inventato numero " + i + ". Editore."));
  assert.ok(n <= 2, "richieste: " + n);
});
test("riprova solo le righe senza risposta", async () => {
  let giu = true; const trovato = reply(200, { message: { items: [art("Attention is all you need", ["Vaswani"], 2017)] } });
  setup({ ...EMPTY, "api.crossref.org/works?": () => (giu ? reply(500, {}) : trovato),
    "googleapis.com/books": (u) => reply(200, u.includes("Lezioni") ? { items: [{ volumeInfo: { title: "Lezioni americane", authors: ["Italo Calvino"], publishedDate: "1988" } }] } : {}) });
  const refs = ["Italo Calvino, Lezioni americane, Milano, Garzanti, 1988", "Vaswani, A. (2017). Attention is all you need. NeurIPS."];
  const a = await X.checkAll(refs); assert.deepStrictEqual(a.results.map((r) => r.state), ["verde", "errore"]);
  giu = false; calls = [];
  const b = await X.checkAll(refs, null, { previous: a.raw });
  assert.deepStrictEqual(b.results.map((r) => r.state), ["verde", "verde"]);
  assert.ok(!calls.some((u) => u.includes("Lezioni")));
});
test("interruzione: le righe non raggiunte sono dichiarate, non \"non trovate\"", async () => {
  let n = 0;
  setup({ ...EMPTY, "api.crossref.org/works?": () => { if (++n === 3) X.stop(); return reply(200, { message: { items: [] } }); } });
  const out = await X.checkAll(Array.from({ length: 12 }, (_, i) => "Rossi, M. (2001). Titolo inventato numero " + i + ". Editore."));
  assert.ok(out.stopped); assert.strictEqual(out.results.filter((r) => r.state === "rosso").length < 4, true);
  assert.ok(out.results[11].found.includes("interrotto"));
});
test("una riga che manda in errore il programma non ferma le altre", async () => {
  setup({ ...EMPTY, "api.crossref.org/works?": reply(200, { message: { items: [{ title: 5, author: 7 }] } }) });
  const out = await X.checkAll(["Rossi, M. (2001). Un titolo inventato. Editore.", "Bianchi, M. (2001). Altro titolo inventato. Editore."]);
  assert.ok(out.results.every((r) => r && r.state === "errore"));
});
test("giornali, leggi, siti, tesi, rinvii e righe enormi: \"non lo sappiamo\", con il perché", async () => {
  for (const [ref, dice] of [
    ["Legge 7 agosto 1990, n. 241, Nuove norme in materia di procedimento amministrativo", "Normattiva"],
    ["Cass., sez. un., 11 novembre 2008, n. 26972, in Foro it., 2009", "Legge o sentenza"],
    ["ISTAT, Rapporto annuale, https://www.istat.it/rapporto (consultato il 3/3/2024)", "Pagina web"],
    ["Mario Rossi, Il catasto a Ferrara, tesi di laurea, Università di Bologna, a.a. 2010/2011", "Tesi di laurea"],
    ["P. Bianchi, «Il voto in piazza», la Repubblica, 12 marzo 2008, p. 5", "Articolo di giornale"],
    ["Eco, Come si fa una tesi, op. cit., p. 33.", "rinvio"],
    ["Rossi, M. (2001). " + "Un titolo che non finisce mai. ".repeat(40), "troppo lunga"]]) {
    setup({ ...EMPTY }); const r = await X.checkOne(ref);
    assert.strictEqual(r.state, "errore", ref); assert.ok(r.found.includes(dice), ref + " -> " + r.found);
  }
});
test("dieci modi di scrivere lo stesso libro", () => {
  for (const ref of ["Umberto Eco, Come si fa una tesi di laurea, Milano, Bompiani, 1977", "U. Eco, Come si fa una tesi di laurea, Bompiani, Milano 1977.",
    "Eco, Umberto. Come si fa una tesi di laurea. Bompiani, 1977.", "Eco, Umberto. 1977. Come si fa una tesi di laurea. Milano: Bompiani.",
    "Eco U., Come si fa una tesi di laurea, Milano, Bompiani, 1977", "ECO U. (1977), Come si fa una tesi di laurea, Bompiani, Milano.",
    "ECO, Umberto, Come si fa una tesi di laurea, Milano, Bompiani, 1977", "Eco, Umberto, Come si fa una tesi di laurea, Milano, Bompiani, 1977",
    "Eco, U. 1977, Come si fa una tesi di laurea, Bompiani, Milano.", "Eco, U. (1977). Come si fa una tesi di laurea. Milano: Bompiani."]) {
    const p = X.parseRef(ref);
    assert.deepStrictEqual([p.surname.toLowerCase(), p.title, p.year], ["eco", "Come si fa una tesi di laurea", 1977], ref);
  }
  const t = X.parseRef("Storia della scuola italiana, a cura di Mario Rossi, Torino, Einaudi, 1998.");
  assert.deepStrictEqual([t.surname, t.title, t.publisher], ["Rossi", "Storia della scuola italiana", "Einaudi"]);
  const r = X.parseRef("M. Rossi, La nascita del catasto, in «Studi storici», XII, 2008, 3, pp. 1-20.");
  assert.deepStrictEqual([r.title, r.container, r.year], ["La nascita del catasto", "Studi storici", 2008]);
  assert.strictEqual(X.parseRef("AA.VV., Storia della scuola, Laterza, Roma-Bari 1998.").surname, "");
});
test("casi particolari di lettura", () => {
  const p = (r) => { const x = X.parseRef(r); return [x.surname, x.title, x.year, x.publisher, x.city].join("|"); };
  assert.strictEqual(p("Orwell, George. 1984. Milano: Mondadori, 1950."), "Orwell|1984|1950|Mondadori|Milano");
  assert.strictEqual(p("Butler, J. (2004/1990). Gender Trouble. New York: Routledge."), "Butler|Gender Trouble|2004|Routledge|New York");
  assert.strictEqual(p("BRAUDEL F., Civiltà e imperi del Mediterraneo, 2 voll., Torino, Einaudi, 1953"), "BRAUDEL|Civiltà e imperi del Mediterraneo|1953|Einaudi|Torino");
  assert.strictEqual(p("Le Goff, J., La nascita del Purgatorio, Einaudi, Torino, 1982."), "Le Goff|La nascita del Purgatorio|1982|Einaudi|Torino");
  assert.strictEqual(X.parseRef("Smith J, van der Berg K. A trial of something. BMJ 2011;342:d549.").title, "A trial of something");
});
test("bibliografia incollata da un PDF: a capo, sillabazione, titoli, numeri di pagina, \"———\"", () => {
  const info = {}, r = X.splitRefs("Riferimenti bibliografici\n\nRossi, M. (2020). La nascita del catasto nel mezzo-\ngiorno d’Italia. Studi storici, 12,\n1-20.\n47\nEco, U. (1977). Come si fa una tesi. Bompiani.\n———, Il nome della rosa, Milano, Bompiani, 1980.\nciao ciao\n", info);
  assert.strictEqual(r.length, 3); assert.ok(r[0].includes("mezzogiorno d’Italia. Studi storici, 12, 1-20."));
  assert.ok(r[2].startsWith("Eco, U., Il nome della rosa"));
  assert.strictEqual(X.splitRefs("Umberto Eco, Come si fa una tesi, Milano, Bompiani, 1977\nItalo Calvino, Lezioni americane, Milano, Garzanti, 1988\nStoria della scuola italiana, a cura di Mario Rossi, Torino, Einaudi, 1998").length, 3);
  const c = {}; X.splitRefs("• corto\n• Eco, U. (1977). Come si fa una tesi. Bompiani.", c); assert.strictEqual(c.saltate, 1);
});
test("indirizzi strani dai cataloghi: nessun link pericoloso", async () => {
  setup({ ...EMPTY, "googleapis.com/books": reply(200, { items: [{ volumeInfo: { title: "Lezioni <img src=x onerror=alert(1)> americane", authors: ["Italo Calvino"], publishedDate: "1988", infoLink: "javascript:alert(1)" } }] }) });
  const r = await X.checkOne("Italo Calvino, Lezioni americane, Milano, Garzanti, 1988");
  assert.ok(!/<img|href="javascript/.test(r.found));
});

test("voce a capo prima dell'anno, con la riga nuova che sembra un'altra voce", () => {
  const r = X.splitRefs("CRAINZ, Guido, Il paese mancato. Dal miracolo economico agli anni\nOttanta, Roma, Donzelli, 2003.\nCalvino, Italo. Lezioni americane. Garzanti, 1988.");
  assert.strictEqual(r.length, 2); assert.ok(r[0].includes("anni Ottanta, Roma"));
});
test("catalogo dei ritiri irraggiungibile: due tentativi, poi basta", async () => {
  let n = 0;
  setup({ ...conDOI(art("Attention is all you need", ["Vaswani"], 2017)), "openalex.org": () => { n++; throw new TypeError("Failed to fetch"); } });
  await X.checkAll(Array(4).fill("Vaswani, A. (2017). Attention is all you need. doi:10.1234/abc")); assert.strictEqual(n, 2);
});
test("articolo ritirato con titolo corto, cercato senza DOI; \"Retraction\" come argomento non è un ritiro", async () => {
  setup(cerca(art("RETRACTED ARTICLE: Uno studio annullato", ["Neri"], 1998)));
  assert.ok((await X.checkOne("Neri, A. (1998). Uno studio annullato. Rivista, 3.")).retracted);
  setup(cerca(art("Retraction rates in science", ["Neri"], 1998)));
  assert.strictEqual((await X.checkOne("Neri, A. (1998). Retraction rates in science. Rivista, 3.")).state, "verde");
});
test("articolo ritirato: nell'esportazione è \"ritirato\", non \"non trovato\"", async () => {
  setup(conDOI(art("RETRACTED: Attention is all you need", ["Vaswani"], 2017)));
  const ref = "Vaswani, A. (2017). Attention is all you need. doi:10.1234/abc", r = await X.checkOne(ref);
  assert.ok(X.toRIS(X.buildRecords([ref], [r])).includes("articolo ritirato"));
});

(async () => {
  let fail = 0;
  for (const [name, fn] of tests){
    try { await fn(); console.log("ok   " + name); }
    catch (e){ fail++; console.log("FAIL " + name + "\n     " + e.message); }
  }
  console.log(`\n${tests.length - fail}/${tests.length} test superati`);
  process.exit(fail ? 1 : 0);
})();
