# Giemia Calendario — widget Android

L'app installata si presenta come **Giemia Calendario**, con icona calendario professionale: fondo blu notte, fascia teal, griglia dei giorni, un giorno evidenziato in oro e segno G integrato.

Componente Android separato dal calendario Giemia. Non modifica Supabase, Google Calendar o la sincronizzazione.

## Build

Il workflow GitHub Actions di build Android produce l'APK di Giemia Calendario.

## Installazione e aggiunta alla Home

1. Scarica `app-debug.apk` dagli Artifacts dell'esecuzione completata del workflow.
2. Installalo sul telefono Android (potrebbe essere necessario autorizzare temporaneamente l'installazione da questa fonte).
3. Tieni premuto uno spazio vuoto nella schermata Home Samsung.
4. Apri **Widget**, cerca **Giemia** e trascinalo sulla Home.
5. Ridimensionalo a piacere.

I pulsanti **Scrivi** e **Parla** aprono l'assistente Giemia nell'app già esistente. L'accesso avviene con il normale account Giemia nel browser/PWA; nessuna password o chiave segreta è memorizzata nel widget.

Nota: Android limita le interfacce dei widget. La finestra mostra un messaggio di benvenuto e offre pulsanti per aprire direttamente la chat o la modalità vocale nell'app Giemia. La conversazione completa avviene nella schermata Giemia, non dentro la superficie del widget.
