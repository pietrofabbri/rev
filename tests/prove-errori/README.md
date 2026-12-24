# Prova su bibliografie con errori noti · 24 dicembre 2026

> **Aggiornamento, 24 dicembre: la proposta è approvata e fatta (D-29).** I 12 verdi sbagliati restano verdi, ma 10 hanno ora la nota "Dati diversi dal catalogo"; nessuna nota sui riferimenti giusti. Sui 93 articoli la nota esce sempre per anno, autori e pagine, mai per il convegno; i 9 verdi di R-60 sono diventati rossi. Quello che segue descrive lo strumento **prima** della correzione. 

> **Prova con i cataloghi veri: fatta il 24 dicembre dal cloud, e la sera dal sito.** Risultati in [`../dal-vivo/2026-12-24-prove-errori.md`](../dal-vivo/2026-12-24-prove-errori.md). In breve: negli articoli anno, autori e pagine sbagliati sono segnalati; Crossref ha le pagine sbagliate per un intero convegno e dà falsi allarmi; i libri trovati solo in Open Library non hanno la nota. La sera è stata fatta anche la prova dal sito, con Google Libri. Dopo, lo strumento è stato reso più severo (D-30): gli esiti attesi qui sotto sono quelli nuovi. Mancano i minuti umani.

**In breve.** Il verde dice che l'opera esiste, non che i suoi dati sono giusti. Su 16 riferimenti sbagliati apposta, 12 sono usciti verdi: tutti con anno, autori, pagine, convegno o titolo sbagliati. Le fonti inventate e i DOI sbagliati invece non passano.

**È un effetto della simulazione? No, per gli errori nei dati.** Dipende da come è scritto il codice: lo strumento non confronta quei dati (dimostrazione sotto). La simulazione lascia aperta un'altra domanda: quante volte i cataloghi veri *trovano* l'opera. Per questo serve la prova dal vivo, pronta in fondo.

**Perché conta.** La procedura a pagamento ricontrolla solo 1 verde su 10: così com'è, lascerebbe passare la maggior parte di questi errori. Con la garanzia sul verde, ognuno può diventare un rimborso.

**12 su 16 non è una percentuale da citare.** Gli errori li abbiamo scelti noi, uno per tipo. In una tesi vera la proporzione sarà diversa. Il risultato solido è un altro: nessuno di questi tipi di errore, da solo, toglie il verde.

## Come è stata fatta
- Tre gruppi, 32 riferimenti: 13 giusti e 19 con un errore messo da noi. Più un gruppo di 8 libri, aggiunto nella revisione e contato a parte.
- I dati degli articoli vengono dall'ACL Anthology (atti di convegni di linguistica computazionale, licenza CC BY 4.0). **Gli originali sono corretti: gli errori sono nostri.** "Bianchi" e "Ferri" sono nomi inventati.
- Le opere esistono: 8 riferimenti su 32, presi a campione, ritrovati con una ricerca sul web (A1, A9, B1, B8, B11, C2, C3, C7). Gli altri vengono dalla stessa raccolta, ma non sono stati riaperti uno per uno.
- Il codice è quello del sito. Le risposte di Crossref sono simulate con i dati veri, perché dalla sessione in cloud i cataloghi non si raggiungono.

| Gruppo | Stile | Giusti | Con errore |
|---|---|---|---|
| A | APA con DOI | 4 | 8 |
| B | APA senza DOI | 4 | 8 |
| C | "COGNOME, Nome, «Titolo», in Atti…", atti senza DOI nella fonte | 5 | 3 |
| L (libri) | italiano, senza ISBN | 3 | 5 |

## Risultati, gruppi A e B

| Errore inserito | Con DOI | Senza DOI |
|---|---|---|
| Anno sbagliato di 1 | verde | verde |
| Anno sbagliato di 6 | verde | verde |
| Primo autore sostituito | verde | verde |
| Ultimo autore tolto | verde | – |
| Tutti gli autori sostituiti | – | verde |
| Pagine sbagliate | verde | verde |
| Convegno sbagliato | verde | – |
| Sottotitolo tagliato | – | verde |
| Autori e anno sostituiti | – | **rosso** |
| DOI di un altro articolo | **giallo** | – |
| DOI inesistente | **rosso** | – |
| Riferimento inventato | – | **rosso** |

- Con errore: **12 verdi, 1 giallo, 3 rossi** su 16. Tutti gli 8 riferimenti giusti sono verdi.
- Il sottotitolo tagliato può non essere un errore: dipende dalla definizione, e `docs/02` non lo dice. Senza quel caso sono 11 verdi su 15.
- **Un aiuto c'è già, ma non è un avviso:** accanto al verde lo strumento scrive l'anno del catalogo (per i libri anche autori ed editore). Chi legge con attenzione può vedere la differenza. Autori e pagine degli articoli non compaiono.
- **Il sito promette di più.** La legenda in `index.html` dice che "Da controllare" vuol dire "autore, titolo o anno diversi da quelli registrati". Con un anno sbagliato, invece, esce "Trovato". Anche `docs/10` si aspetta "giallo o verde con nota".

## Risultati, gruppo C
Tutti e 8 rossi, giusti e sbagliati. Qui il risultato **dipende dalla simulazione**: la fonte non riporta DOI, quindi abbiamo supposto che Crossref non li conosca. Da verificare dal vivo.

## Risultati, gruppo L (libri)
I 3 giusti sono verdi. Dei 5 sbagliati, 3 restano verdi: anno sbagliato di 1, anno sbagliato di 8, città ed editore sbagliati. L'autore sostituito e il libro inventato escono rossi: per i libri lo strumento cerca titolo *e* cognome, e con un altro cognome il libro non si trova. Dal vivo l'autore sostituito potrebbe uscire diverso, per esempio se Crossref ha una recensione con lo stesso titolo.

## Dimostrazione: perché non dipende dai cataloghi
Che cosa guarda il codice (`assets/checker.js`) prima di dare il verde:

| Caso | Funzione | Guarda | Non guarda mai |
|---|---|---|---|
| Con DOI | `checkCrossrefDOI` | parole del titolo, articolo ritirato | autori, anno, pagine, atti |
| Con DOI non Crossref | `checkDataCite` | parole del titolo | autori, anno |
| Senza DOI, e libri | `judge` | titolo, più **uno** tra autore e anno | pagine, atti, editore, città; se autore o anno torna, l'altro non conta |

In più, l'anno "torna" anche se è sbagliato di 1, e basta **un** autore giusto su tutti.

Gli altri cataloghi non possono rimediare: `pick` tiene l'esito migliore, quindi un verde vince sempre. Fa eccezione solo l'ISBN di un altro titolo.

`node tests/prove-errori/tutti-gli-errori.js` ripete la prova senza scegliere i casi: 93 articoli veri, ogni errore su ognuno.

| Errore | Con DOI | Senza DOI |
|---|---|---|
| Anno di 1, anno di 6, primo autore, tutti gli autori, pagine, convegno (uno alla volta) | 93 verdi su 93 | 93 verdi su 93 |
| Tutti gli autori **e** l'anno | 93 verdi su 93 | 9 verdi, 84 rossi |

- **Con DOI** il risultato è certo: se Crossref risponde e il DOI è registrato con quel titolo, esce verde (salvo articoli ritirati). Nessun altro dato del catalogo può cambiarlo.
- **Senza DOI** serve che la ricerca di Crossref trovi l'articolo tra i primi 3. Se non lo trova, l'esito è rosso **anche per i riferimenti giusti**: l'errore non è scoperto, manca solo l'opera.
- **I 9 verdi dell'ultima riga sono un difetto nuovo** (R-60): lo strumento cerca il cognome anche dentro altre parole. "Lin" viene trovato in "Linguistics", "Han" in "mechanism".

## Proposta (approvata, D-29)
Mostrare le differenze che il catalogo già permette di vedere: "Trovato, ma l'anno nel catalogo è 2025". In `prova.js` c'è un confronto di prova su anno, cognomi e pagine:

- segnala **10 dei 12** errori rimasti verdi nei gruppi A e B (non vede il convegno sbagliato e il sottotitolo tagliato), e 2 dei 3 nei libri (non vede l'editore);
- nessun falso allarme sugli 8 giusti. **Il dato è ottimista:** riferimenti e catalogo vengono dalla stessa fonte. Nella ricerca sul web, 3 delle 8 opere a campione hanno pagine diverse da una scheda all'altra (A9, B11, C3). Per questo conviene una nota accanto al verde, non un giallo.

Finché non c'è, nella procedura la persona dovrebbe confrontare autore, anno e pagine di **tutti** i verdi, non di 1 su 10. Il tempo in più non è misurato: va contato nel passo 4 di `docs/18`. Se cambia molto i minuti, tocca al promotore decidere sul listino, che qui non si modifica.

## Che cosa questa prova non dice
- **Quanto trovano i cataloghi veri**, soprattutto senza DOI.
- **Quanti errori così ci sono in una tesi vera.** Gli articoli sono tutti del 2025, in inglese e di un solo settore. Mancano riviste, saggi in volume e quotidiani.
- **Nessun minuto umano misurato.** La tabella del cronometro in `docs/04` resta vuota.
- **Controllo fonte-frase non provato:** chi scrive i casi non può anche giudicarli.

## Per rifarla con i cataloghi veri
Servono un computer con internet normale e Chrome. La prova 1 basta da sola. La prova 2 è un controllo in più.

### Prova 1, dal sito (Pietro, o Claude sul Mac con Chrome)
1. Aprire https://pietrofabbri.github.io/rev/
2. Aprire in un'altra scheda [gruppo-A.txt](https://github.com/pietrofabbri/rev/blob/main/tests/prove-errori/gruppo-A.txt) e copiare tutto il testo (pulsante "Copy raw file").
3. Incollare nella casella "Un riferimento per riga" e premere **Controlla le fonti**. Aspettare "Fatto.".
4. Premere **Copia il risultato** e incollarlo in un file di testo, sotto il titolo "Gruppo A".
5. Premere **Svuota** e ripetere i passi 2-4 con [gruppo-B.txt](https://github.com/pietrofabbri/rev/blob/main/tests/prove-errori/gruppo-B.txt), [gruppo-C.txt](https://github.com/pietrofabbri/rev/blob/main/tests/prove-errori/gruppo-C.txt) e [gruppo-L.txt](https://github.com/pietrofabbri/rev/blob/main/tests/prove-errori/gruppo-L.txt). Un gruppo alla volta: il massimo è 30 righe.
6. Se una riga dice "Non lo sappiamo" perché un catalogo non ha risposto, rifare quel gruppo dopo qualche minuto.
7. Confrontare con la tabella qui sotto. La riga 1 del gruppo A è A1, la riga 2 è A2 e così via. "Trovato" = verde, "Da controllare" = giallo, "Non trovato" = rosso. Accanto ai verdi, guardare anche se compare "Dati diversi dal catalogo" (nella tabella: "nota").

| Gruppo | Righe giuste | Esito atteso delle righe sbagliate |
|---|---|---|
| A | 1-4, verdi; 2 con nota sulle pagine | 5-10 verdi con nota, 11 e 12 gialli |
| B | 1-4, verdi; 1 e 4 con nota sulle pagine | 5-7, 10 e 11 verdi con nota; 8 e 9 gialli; 12 rosso |
| C | 1-5, rossi | 6-8 rossi |
| L | 1-3, verdi | 4, 5 e 7 verdi; 6 e 8 rossi |

Per A e B la tabella tiene conto della prova dal vivo del 24 dicembre. Le note su A2, A10, B1, B4 e B11 vengono da pagine sbagliate in Crossref: se il catalogo le corregge, spariscono. Per L 4 e 7 la nota sull'anno è uscita la sera del 24 dicembre, dal sito, con Google Libri. "Non lo sappiamo" fino al 24 dicembre si chiamava "Non verificato".

### Prova 2, dal terminale (Claude sul Mac; serve Node 18 o successivo)
```
git clone https://github.com/pietrofabbri/rev.git rev-prove
cd rev-prove
node tests/prove-errori/prova.js --vivo --salva ~/Desktop/rev-risposte.json | tee ~/Desktop/rev-prova-vivo.txt
```
Dura circa un quarto d'ora: le richieste sono lente apposta e, se Crossref dice "troppe richieste", lo strumento aspetta. Stampa la simulazione, poi gli stessi casi con i cataloghi veri, e segna con `<--` ogni esito diverso. Se Crossref non si raggiunge, si ferma e lo dice. Google Libri qui è interrogato senza la chiave del sito, che vale solo dal sito. Se rifiuta, i riferimenti non trovati danno "errore" invece di rosso (B9, B12, C e L): lì fa fede la prova 1. Con `--rileggi FILE` si rifà il conto sulle risposte salvate, senza rete.

### Come leggere il risultato
- **A, righe 5-10 verdi:** conclusione confermata. Se una non è verde, copiare il messaggio: vuol dire che il DOI o il titolo registrato è diverso da quello che pensiamo.
- **B, righe 1-4:** contano quante opere giuste trova la ricerca vera. Se una esce rossa, il problema è trovare l'opera, non controllarne i dati.
- **C e L:** qualunque esito è una notizia, perché la simulazione qui è solo un'ipotesi.
- **Un riferimento inventato (B12, C8, L8) verde** sarebbe il risultato più grave: segnalarlo subito.

Poi salvare il testo in `tests/dal-vivo/AAAA-MM-GG-prove-errori.md` con data, browser e differenze, su un branch.

### Per misurare anche i minuti
Una persona che **non** ha letto questa pagina né `casi.json` riceve i file `gruppo-*.txt` e gli esiti dello strumento. Controlla prima gialli, rossi e 1 verde su 10, con il cronometro; poi autori, anno e pagine di tutti gli altri verdi, con un secondo cronometro. I due tempi e gli errori trovati vanno in `docs/04`.

## File
- `prova.js`: la prova, simulata o dal vivo (`--vivo`); con `-v` si leggono i messaggi.
- `tutti-gli-errori.js`: la dimostrazione su 93 articoli.
- `schede-vere.js`: falsi allarmi ed errori segnalati su 93 articoli, con le schede vere di Crossref salvate.
- `rete-lenta.js`: richieste lente ai cataloghi, con le risposte salvate.
- `casi.json`, `casi-libri.json`: riferimenti, errore inserito, dati veri del catalogo.
- `gruppo-A.txt`, `gruppo-B.txt`, `gruppo-C.txt`, `gruppo-L.txt`: gli stessi riferimenti, da incollare.
