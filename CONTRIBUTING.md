# Contribuire a Giemia

- Non aggiungere nuove funzionalità direttamente su `main`.
- Usare un branch e una pull request per ogni modifica.
- Non modificare dati reali dell'utente durante i test.
- Non inserire chiavi, token, password o file keystore nel repository.
- Non distribuire Edge Functions modificate dal solo dashboard: aggiornare prima la sorgente versionata in `supabase/functions/`.
- Le modifiche allo schema del database devono avere una migrazione SQL in `supabase/migrations/`.
- Non pubblicare APK per modifiche esclusivamente web: l'app Android carica la versione web ospitata.
- Prima del rilascio devono passare i controlli automatici e deve essere verificato il flusso funzionale toccato dalla modifica.

Vedi [docs/ARCHITETTURA.md](docs/ARCHITETTURA.md) per struttura e procedura.
