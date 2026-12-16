# Diario pressorio

Web app (PWA) per tenere il diario della pressione partendo da un **modulo cartaceo** compilato a mano.

**App:** https://stema-crypto.github.io/diario-pressorio/

- Fotografa il modulo e legge i numeri scritti a mano **sul telefono**: nessun dato viene inviato.
- Schermata di verifica con il ritaglio della foto sopra ogni campo; impara la grafia dalle correzioni.
- Storico salvato solo sul telefono (localStorage), con più profili.
- Analisi: medie, grafici, soglie, sequenze e cambiamenti rispetto ai valori abituali.
- PDF "bella copia" da condividere o stampare. Modulo vuoto da stampare incluso.

> L'app descrive i numeri, **non fa diagnosi**.

## Struttura

```
index.html, sw.js, manifest.webmanifest, icon-*.png   app pubblicata (GitHub Pages, radice di main)
sorgenti/
  app/src/app.html       interfaccia (HTML+CSS+JS); build.py sostituisce __CORE__, __WEIGHTS__, __ANALISI__, __MODULO__
  app/src/dp-analisi.js  lettura delle sequenze
  app/src/modulo.pdf     modulo vuoto incorporato
  app/src/source-sans-3.woff2   carattere Source Sans 3 (SIL OFL) incorporato nella build (__FONT__)
  app/build.py           assembla sorgenti/app/dist/ (qui il nome cache del service worker, dp-vN)
  app/*_test.py, e2e*.py test Playwright
  ocr/dp-core.js         motore di lettura (raddrizzamento, griglia, segmentazione, CNN, grafia personale)
  ocr/weights.json       pesi della CNN
  ocr/train.py           addestramento
  ocr/test.js, calib.js, personal_test.js   test e calibrazione sulla foto di prova
  modulo/genera_modulo.py   genera il modulo PDF (geometria da tenere allineata con dp-core.js)
  test/foglio-prova.jpg  foglio di prova con valori inventati
```

## Lettura

1. Raddrizzamento con i quattro quadrati, griglia, segmentazione delle celle.
2. Rete delle cifre (CNN) con 11 uscite: 0-9 e "non è una cifra", che scarta le suddivisioni sbagliate delle cifre attaccate.
3. Controlli sull'intero foglio:
   - date: niente date impossibili (31/11), sequenza attesa giorno per giorno (stesso giorno o il successivo);
   - ora: coerente con colazione/pranzo/cena; "8:00" con la cena diventa 20:00; "20,00" e "20.00" valgono come 20:00; nello stesso giorno l'ora cresce;
   - massima, minima, battiti: massima > minima + 5, preferenza debole per i valori abituali del foglio.
   Quando il contesto cambia la lettura della rete, il campo resta in arancione da controllare.
4. Grafia personale: kNN sulle cifre confermate (valide solo per la rete che le ha prodotte).

Foto di prova (`node sorgenti/ocr/test.js`): 59 valori giusti su 105 a freddo; 54/77 sulle righe 11-21 dopo aver imparato dalle 1-10.

## Build

```bash
# solo se cambia la rete
python3 sorgenti/ocr/train.py
# solo se cambia il modulo
python3 sorgenti/modulo/genera_modulo.py
cp "sorgenti/modulo/Diario pressorio - modulo 2 settimane.pdf" sorgenti/app/src/modulo.pdf
# app: prima aumentare const C='dp-vN' in build.py
python3 sorgenti/app/build.py
```

## Test

```bash
cd sorgenti/app
python3 e2e.py && python3 e2e2.py && python3 dup_test.py && python3 pdf_test.py && python3 mod_test.py && python3 print_test.py && python3 scost_test.py && python3 ai_test.py
cd ../ocr && node test.js && node personal_test.js
```

Dipendenze: Python con numpy, pillow, reportlab, playwright (`playwright install chromium`), torch solo per l'addestramento; Node con `jpeg-js` e `pngjs` nella cartella `sorgenti/ocr`.

## Pubblicazione

```bash
cp sorgenti/app/dist/* .
git add -A && git commit -m "Rilascio dp-vN" && git push
```

GitHub Pages aggiorna l'app in 1-2 minuti.

## Privacy

I dati restano sul telefono. Nel repository, nei test e nei commit **non vanno mai** dati reali di chi usa l'app.
