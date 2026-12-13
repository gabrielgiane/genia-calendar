# Stato delle migrazioni Supabase

Il progetto Supabase attivo registra queste migrazioni:

| Versione | Nome |
|---|---|
| 20261123135729 | add_missing_foreign_key_indexes |
| 20261125134037 | google_calendar_sync_foundation |
| 20261202100313 | safe_google_sync_origin_and_lock |
| 20261202100715 | allow_google_calendar_syncing_status |
| 20261202105518 | allow_multiple_google_events_per_genia_event |
| 20261202105644 | backup_genia_duplicate_events_round3 |
| 20261202112040 | backup_exact_event_duplicates_20261202_round5 |

## Attenzione

L'interfaccia di gestione disponibile ha restituito l'elenco delle migrazioni ma non il contenuto SQL storico. Non sono stati creati file SQL inventati né rieseguite modifiche sul database di produzione.

Prima di introdurre nuove tabelle, colonne, indici, trigger o policy:
1. ricostruire e confrontare lo schema reale con la cronologia disponibile;
2. creare una nuova migrazione SQL versionata in `supabase/migrations/`;
3. verificare la migrazione su un ambiente separato quando disponibile;
4. applicarla a produzione soltanto dopo la verifica.

Questo evita di fingere che lo schema sia già completamente riproducibile quando la cronologia SQL originale non è stata recuperata.
