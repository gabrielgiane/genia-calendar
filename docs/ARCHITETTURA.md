# Architettura di Giemia

## Struttura attuale

- `index.html`: struttura HTML, stili e caricamento dell'applicazione.
- `app.js`: logica applicativa web principale. È caricato come script classico, dopo il client Supabase, per mantenere l'ordine e il comportamento attuali.
- `sw.js`: service worker e notifiche web.
- `android-widget/`: contenitore Android nativo, WebView, selezione file/contatti, notifiche e ascolto vocale.
- `supabase/functions/<nome>/index.ts`: sorgenti versionate delle Edge Functions attive.
- `supabase/config.toml`: impostazioni del progetto e verifica JWT delle funzioni.

## Regola fondamentale

Il codice server non deve vivere soltanto nel pannello Supabase. Prima di distribuire una modifica a una Edge Function, la versione sorgente deve essere aggiornata anche in questo repository. In questo modo è possibile ricostruire, confrontare e ripristinare il codice.

## Controlli automatici

La workflow **Giemia stability checks** esegue:
1. controllo sintattico di ogni script JavaScript inline e locale;
2. controllo sintattico del service worker;
3. validazione del manifest JSON e di alcuni riferimenti essenziali;
4. compilazione Java dell'app Android;
5. type-check Deno di tutte le Edge Functions.

La workflow si avvia quando cambiano i file dell'applicazione, Android, Supabase o i controlli stessi.

## Come aggiungere una funzione senza compromettere le altre

1. Creare un branch dedicato; non lavorare direttamente su `main`.
2. Modificare una sola area funzionale alla volta.
3. Per la logica web, evitare di aggiungere altra logica all'HTML: mantenere la logica in `app.js` e, quando possibile, estrarre funzioni pure testabili in moduli dedicati.
4. Per il backend, modificare prima il file in `supabase/functions/`; distribuire esattamente quella versione.
5. Se cambia il database, aggiungere una migrazione SQL versionata in `supabase/migrations/` prima di distribuire il codice che la usa.
6. Aprire una pull request e correggere tutti i controlli falliti.
7. Verificare il comportamento della funzione modificata prima del rilascio.

## Limiti attuali

La logica web è stata separata dall'HTML, ma `app.js` è ancora un file grande e contiene più aree funzionali. I controlli automatici intercettano errori di sintassi, file mancanti e problemi di compilazione; non possono garantire da soli che ogni flusso utente funzioni. La suddivisione in moduli e i test di comportamento vanno completati progressivamente, senza riscrivere tutto in un'unica modifica rischiosa.
