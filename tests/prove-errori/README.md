# Prova su bibliografie con errori noti · 24 dicembre 2026

**In breve.** Lo strumento dice se un'opera esiste, non se i suoi dati sono giusti. Su 16 riferimenti sbagliati apposta, 12 sono usciti verdi. La procedura a pagamento ricontrolla solo 1 verde su 10: così come è scritta, lascerebbe passare quasi tutti questi errori. Con la garanzia sul verde, ognuno può diventare un rimborso.

## Come è stata fatta
- Tre bibliografie, 32 riferimenti: 13 giusti e 19 con un errore messo da noi.
- I dati veri vengono dall'ACL Anthology (atti di convegni di linguistica computazionale, licenza CC BY 4.0). **Gli articoli originali sono corretti: gli errori sono nostri.** "Bianchi" e "Ferri" sono nomi inventati.
- Il codice è quello del sito. Le risposte di Crossref sono simulate con i dati veri di 4.145 articoli, perché dalla sessione in cloud i cataloghi non si raggiungono.
- Si ripete con `node tests/prove-errori/prova.js` (con `-v` si leggono i messaggi).

| Gruppo | Stile | Giusti | Con errore |
|---|---|---|---|
| A | APA con DOI | 4 | 8 |
| B | APA senza DOI | 4 | 8 |
| C | "COGNOME, Nome, «Titolo», in Atti…", atti senza DOI | 5 | 3 |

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
| Autori e anno sostituiti | – | rosso |
| DOI di un altro articolo | **giallo** | – |
| DOI inesistente | **rosso** | – |
| Riferimento inventato | – | **rosso** |

- Con errore: **12 verdi, 1 giallo, 3 rossi** su 16. Tutti gli 8 riferimenti giusti sono verdi.
- Le fonti false o scambiate si trovano. I dati sbagliati no.
- Il verde non mente: il sito scrive "l'opera è nei cataloghi". Ma il servizio a pagamento promette anche "esattezza dei dati bibliografici" (`docs/03`, punto 2), e anno, autori e pagine sbagliati contano come errore.
- Il sottotitolo tagliato può non essere un errore: dipende dalla definizione. `docs/02` non lo dice.

## Risultati, gruppo C
Tutti e 8 rossi, giusti e sbagliati. È l'effetto atteso: questi atti non hanno DOI nella fonte, quindi nella simulazione Crossref non li conosce. Da verificare con i cataloghi veri. Per lavori così lo strumento non toglie lavoro alla persona.

## Perché succede
- **Con DOI** (`checkCrossrefDOI`): si confronta solo il titolo. Autori, anno e pagine arrivano dal catalogo ma non si guardano.
- **Senza DOI** (`judge`): basta il titolo più **uno** tra autore e anno. Se l'altro è sbagliato, resta verde.

## Proposta, da approvare
Mostrare le differenze che il catalogo già permette di vedere: "Trovato, ma l'anno nel catalogo è 2025". In `prova.js` c'è un confronto di prova su anno, cognomi e pagine:

- segnala **10 dei 12** errori rimasti verdi (non vede il convegno sbagliato e il sottotitolo tagliato);
- nessun falso allarme sugli 8 giusti. Il dato è ottimista: riferimenti e catalogo vengono dalla stessa fonte. Nella realtà l'anno online e quello a stampa spesso differiscono di uno.

Finché non c'è, nella procedura la persona dovrebbe confrontare autore, anno e pagine di **tutti** i verdi, non di 1 su 10. Il tempo in più non è misurato: va contato nel passo 4 di `docs/18`. Se cambia molto i minuti, tocca al promotore decidere sul listino, che qui non si modifica.

## Che cosa questa prova non dice
- **Nessun minuto umano misurato.** La tabella del cronometro in `docs/04` resta vuota.
- **Cataloghi simulati.** Il Crossref vero può ordinare i risultati in un altro modo. Google Libri e Open Library sono stati fatti rispondere "niente".
- **Niente libri né quotidiani**, che pesano di più nelle tesi umanistiche. Per i libri resta valida la prova del 19 novembre.
- **Controllo fonte-frase non provato:** chi scrive i casi non può anche giudicarli.

## Per rifarla dal vivo
1. Copiare i riferimenti di `casi.json` (campo `riferimento`), un gruppo alla volta, nel controllo gratuito del sito.
2. Confrontare gli esiti con le tabelle qui sopra.
3. Far controllare gialli, rossi e verdi a una persona con il cronometro, senza mostrarle il campo `errore`.
