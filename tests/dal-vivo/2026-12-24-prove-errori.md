# Prova dal vivo sugli errori noti · 24 dicembre 2026

**In breve.** Con le schede vere di Crossref lo strumento segnala anno, autori e pagine sbagliati proprio come nella simulazione. Ci sono però tre cose che la simulazione non mostrava:
1. **Falsi allarmi sulle pagine.** Crossref ha le pagine sbagliate per un intero convegno. Su 93 articoli citati giusti, 30 ricevono la nota "Dati diversi dal catalogo".
2. **Libri senza nota.** Se un libro è trovato solo in Open Library, l'anno sbagliato non viene segnalato.
3. **Google Libri non ha risposto** dal terminale. La sera abbiamo rifatto quei casi **dal sito**, dove risponde: vedi "Seconda prova", in fondo.

**I minuti umani mancano.** Da qui non si possono misurare. La tabella del cronometro in `docs/04` resta vuota.

## Come è stata fatta
- Eseguita da Claude dal cloud, con lo strumento di `main` (versione a0c6dcd, quella con la nota sui dati diversi). Non dal browser.
- I 40 riferimenti di `tests/prove-errori/`: 32 articoli e 8 libri, con gli errori messi da noi.
- Comando: `node tests/prove-errori/prova.js --vivo --salva FILE`. Richieste una alla volta, con pause. Crossref ha risposto spesso "troppe richieste": ogni volta abbiamo aspettato di più, senza forzare.
- Le risposte sono salvate. Si può rifare il conto senza rete: `node tests/prove-errori/prova.js --rileggi tests/dal-vivo/2026-12-24-risposte.json`

| Catalogo | Ha risposto? | Conseguenza |
|---|---|---|
| Crossref | sì | articoli controllati davvero |
| Open Library | sì | libri controllati davvero |
| Google Libri | no: quota esaurita per chi chiede senza chiave (429) | chi non è negli altri due esce "non verificato" invece di rosso |
| DataCite | no: sito non raggiungibile dal cloud | il DOI inesistente (A12) esce "non verificato" invece di rosso |
| OpenAlex (articoli ritirati) | no: sito non raggiungibile dal cloud | ritiri non controllati |

La chiave di Google Libri vale solo dal sito e non è stata usata.

## Confronto con la simulazione

| | Simulazione | Dal vivo |
|---|---|---|
| Errori segnalati, su 24 | 21 | 13 |
| Errori sfuggiti (verde senza nota) | 3 (A10, B11, L5) | 3 (L4, L5, L7) |
| Errori senza esito | 0 | 8 (A12, B9, B12, C6, C7, C8, L6, L8) |
| Giusti con falso allarme, su 16 | 0 | 3 (A2, B1, B4) |
| Giusti non trovati | 5 (gruppo C) | nessun rosso, ma gli stessi 5 senza esito |

**Due dei 13 sono fortuna.** In A10 l'errore è il convegno, in B11 il titolo tagliato. Lo strumento non li vede. La nota è uscita solo perché le pagine di Crossref sono sbagliate. Gli errori riconosciuti per il motivo giusto sono 11.

**I 13 senza esito.** Crossref e Open Library hanno risposto e non danno una corrispondenza valida. Se anche Google Libri non trova nulla, e DataCite non conosce il DOI di A12, escono tutti rossi. Lo abbiamo controllato con il codice, mettendo al loro posto risposte vuote. È un'ipotesi, non un risultato.

### Articoli con DOI (gruppo A)
- I 4 giusti sono verdi, uno con falso allarme sulle pagine.
- Anno, autori, pagine sbagliati: tutti segnalati (5 su 5).
- DOI di un altro articolo: giallo, come previsto.

### Articoli senza DOI (gruppo B)
- **La ricerca vera funziona.** I 4 giusti sono trovati, tutti come primo risultato. Due hanno un falso allarme sulle pagine.
- Anno, autori, pagine sbagliati: tutti segnalati (5 su 5).
- **B9, autori e anno sbagliati insieme.** Crossref mette l'articolo giusto al primo posto, ma lo strumento lo scarta. Chi legge vede "non trovato" e non sa che esiste un'opera con lo stesso titolo.
- Riferimento inventato (B12): nessun falso verde.

### Atti senza DOI (gruppo C)
La ricerca di Crossref non trova nessuno di questi articoli, giusti o sbagliati, tra i primi tre risultati. La simulazione l'aveva solo supposto. Per questi atti lo strumento non aiuta: vanno cercati a mano.

### Libri (gruppo L)
- **I 3 giusti sono verdi**, trovati in Open Library. Crossref trova solo recensioni e altri libri, e lo strumento le scarta bene.
- **L4 e L7, anno sbagliato: verdi senza nota.** Per Open Library lo strumento non fa il confronto. Scrive solo "prima ed. 2007" accanto al verde. Con Google Libri attivo la nota può comparire: da provare dal sito.
- Una nota automatica sull'anno di Open Library non basterebbe: quell'anno non è affidabile. Per il libro di Eco dice "prima ed. 1989", ma il riferimento, giusto, è del 1977.
- L5, editore e città sbagliati: verde. È un limite già noto.
- L6, autore sostituito, e L8, inventato: nessun falso verde.

## Pagine sbagliate in Crossref: la prova su 93 articoli
I casi giusti erano pochi. Abbiamo quindi chiesto a Crossref le schede dei 93 articoli veri di `casi.json`, e ripetuto la prova: `node tests/prove-errori/schede-vere.js`

| | Risultato su 93 |
|---|---|
| Articoli presenti in Crossref | 93 |
| Citati giusti, senza nota | 63 |
| **Citati giusti, con falso allarme** | **30, tutti sulle pagine** |
| Falsi allarmi su anno o autori | 0 |
| Anno sbagliato di 1: segnalato | 93 |
| Primo autore, o tutti gli autori, sostituiti: segnalato | 93 |
| Pagine sbagliate: segnalato | 93 |

**I 30 falsi allarmi vengono tutti da un solo volume,** gli atti di EMNLP 2025 (30 articoli su 35). Le pagine sono spostate in blocco: 11 in più per 16 articoli, 12 in meno per 14. Negli altri tre volumi (58 articoli) non c'è nessun falso allarme.

**Chi ha ragione?** Il riferimento. Abbiamo aperto due PDF dell'editore, uno per tipo di spostamento: le pagine stampate sono quelle dell'ACL Anthology.

| Articolo | Pagine stampate sul PDF | Pagine in Crossref |
|---|---|---|
| 2025.emnlp-main.973 | 19286-19304 | 19297-19315 |
| 2025.emnlp-main.1564 | 30727-30746 | 30715-30734 |

**30 su 93 non è una percentuale da citare.** Dipende da quel volume. Il risultato solido è un altro: un errore del catalogo può colpire molti riferimenti giusti insieme.

## Che cosa ne segue
- **Nella verifica a pagamento** una differenza di pagine non è un errore finché non si guarda la prima pagina dell'articolo. Se più riferimenti dello stesso volume hanno lo stesso spostamento, il sospetto è il catalogo.
- **Aver scelto una nota e non un giallo (D-29) è confermato.** Con il giallo, 30 riferimenti giusti sarebbero finiti tra quelli "da controllare".
- **Tre proposte per il promotore** (`docs/18`, R-61, R-62, R-63). Il codice del sito non è stato cambiato.

## Seconda prova, la sera, dal sito
Sito pubblico, browser Chromium comandato da Claude, 19 riferimenti: gruppi L e C, più A12, B9, B12. Google Libri ha sempre risposto. DataCite e OpenAlex no: bloccati dalla rete del cloud.

| Righe | Esito |
|---|---|
| L1-L3, giusti | verdi. L1 con falso allarme sull'anno: Google ha l'edizione 1983, il riferimento è del 1977 |
| L4 e L7, anno sbagliato | verdi **con nota sull'anno**: segnalati |
| L5, editore e città sbagliati | verde: limite noto |
| L6, autore sostituito; L8, inventato | rossi |
| C1-C8 | 6 rossi, 2 senza esito perché Crossref ha rifiutato la richiesta. Conferma: per questi atti serve la ricerca a mano |
| B9, autori e anno sbagliati; B12, inventato | rossi |
| A12, DOI inesistente | senza esito: DataCite bloccato |

Con Google Libri attivo, quindi, i libri vanno come nella simulazione, più un falso allarme.

## Dopo le correzioni (branch `cantiere/impeccabile`)
Rileggendo le stesse risposte con lo strumento corretto (`prova.js --rileggi`):
- errori scoperti da 13 a **16**, contando come scoperti anche L4 e L7, dove ora è scritto "anno non controllato"; sfuggiti da 3 a **1** (L5, l'editore);
- A10 resta scoperto per caso: la nota esce per le pagine sbagliate di Crossref, non per il convegno;
- falsi allarmi da 3 a 4: su L1 lo strumento dice che l'anno non è stato controllato.

## Che cosa manca
- **Provare dal sito A12**: servono DataCite e doi.org, che dal cloud non si raggiungono.
- **I minuti umani.**
- **Il link "Cerca a mano" di OPAC SBN.** Dal cloud OPAC chiede una verifica "non sono un robot". Ci siamo fermati lì.
- Riviste, saggi in volume e quotidiani non sono nel campione. I libri sono solo 8.

## File
- `2026-12-24-risposte.json`: risposte dei cataloghi per i 40 riferimenti.
- `2026-12-24-crossref-93.json`: schede di Crossref dei 93 articoli.
