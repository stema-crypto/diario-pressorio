from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.colors import black, white, HexColor
from reportlab.pdfgen import canvas

import os
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Diario pressorio - modulo 2 settimane.pdf")
W, H = A4
GRAY = HexColor("#7a7a7a")
HEAD = HexColor("#3a3a3a")
LIGHT = HexColor("#e9e9e9")

N_ROWS = 21  # 7 giorni x 3 pasti per lato

COLS = [  # (titolo, sottotitolo, larghezza mm)
    ("Data", "giorno / mese", 28),
    ("Ora", "", 20),
    ("Sistolica", "(massima)", 26),
    ("Diastolica", "(minima)", 26),
    ("Frequenza", "cardiaca", 26),
    ("Prima", "", 11),
    ("Dopo", "", 11),
    ("Colaz.", "", 11),
    ("Pranzo", "", 11),
    ("Cena", "", 11),
]


def pagina(c, lato):
    # indicatori agli angoli
    F, M = 7 * mm, 7 * mm
    c.setFillColor(black)
    for x, y in [(M, H - M - F), (W - M - F, H - M - F), (M, M), (W - M - F, M)]:
        c.rect(x, y, F, F, stroke=0, fill=1)

    X0 = 15 * mm
    X1 = X0 + sum(w for *_, w in COLS) * mm
    top = H - 16 * mm

    c.setFont("Helvetica-Bold", 15)
    c.drawCentredString(W / 2, top - 6 * mm, "DIARIO PRESSORIO")

    c.setFont("Helvetica", 10)
    c.setFillColor(HEAD)
    righe = [
        "Effettuare le misurazioni prima dei pasti principali (colazione, pranzo e cena).",
        "Annotare la data, l'ora, la pressione sistolica (“massima”), la diastolica (“minima”) e la",
        "frequenza cardiaca. Barrare il pasto e se la misura è stata fatta prima o dopo il pasto.",
    ]
    for i, r in enumerate(righe):
        c.drawString(X0, top - 14 * mm - i * 4.6 * mm, r)

    yname = top - 32 * mm
    c.setFillColor(black)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(X0, yname, "Diario pressorio di")
    c.setLineWidth(0.6)
    c.line(X0 + 36 * mm, yname - 0.8 * mm, X1 - 52 * mm, yname - 0.8 * mm)
    c.drawRightString(X1 - 24 * mm, yname, "Foglio n.")
    c.setLineWidth(1.3)
    c.rect(X1 - 21 * mm, yname - 3.5 * mm, 21 * mm, 9.5 * mm, stroke=1, fill=0)

    # tabella
    tab_top = yname - 7 * mm
    hh = 12 * mm
    footer = 21 * mm
    row_h = (tab_top - hh - footer) / N_ROWS
    ytab = tab_top - hh

    c.setFillColor(HEAD)
    c.rect(X0, ytab, X1 - X0, hh, stroke=0, fill=1)
    c.setFillColor(white)
    x = X0
    for t, s, w in COLS:
        cx = x + w * mm / 2
        if s:
            c.setFont("Helvetica-Bold", 9.5)
            c.drawCentredString(cx, ytab + 6.6 * mm, t)
            c.setFont("Helvetica-Bold", 8.5)
            c.drawCentredString(cx, ytab + 2.6 * mm, s)
        else:
            c.setFont("Helvetica-Bold", 9.5 if w > 15 else 8.5)
            c.drawCentredString(cx, ytab + 4.6 * mm, t)
        x += w * mm

    box = 4.8 * mm
    for i in range(N_ROWS):
        yb = ytab - (i + 1) * row_h
        # leggera separazione ogni giorno (3 righe)
        x = X0
        for t, s, w in COLS:
            cx = x + w * mm / 2
            if t == "Data":
                c.setFillColor(GRAY)
                c.setFont("Helvetica", 15)
                c.drawCentredString(cx, yb + row_h / 2 - 2.6 * mm, "/")
            elif t in ("Colaz.", "Pranzo", "Cena", "Prima", "Dopo"):
                c.setStrokeColor(black)
                c.setLineWidth(0.9)
                c.setFillColor(white)
                c.rect(cx - box / 2, yb + (row_h - box) / 2, box, box, stroke=1, fill=1)
            x += w * mm

    ybot = ytab - N_ROWS * row_h
    c.setStrokeColor(black)
    c.setLineWidth(0.5)
    for i in range(N_ROWS + 1):
        c.line(X0, ytab - i * row_h, X1, ytab - i * row_h)
    x = X0
    for k, (t, s, w) in enumerate(COLS[:-1]):
        x += w * mm
        c.setLineWidth(1.6 if t in ("Frequenza", "Dopo") else 0.5)
        c.line(x, tab_top, x, ybot)
    c.setLineWidth(1.6)
    c.rect(X0, ybot, X1 - X0, tab_top - ybot, stroke=1, fill=0)

    c.setFont("Helvetica", 8.5)
    c.setFillColor(HEAD)
    c.drawString(X0, ybot - 5 * mm, "Pressione in mmHg  -  Frequenza cardiaca in battiti al minuto.")
    c.setFont("Helvetica", 7)
    c.setFillColor(GRAY)
    c.drawRightString(X1, ybot - 5 * mm, f"Modulo DP-2S v3")
    return row_h


c = canvas.Canvas(OUT, pagesize=A4)
c.setTitle("Diario pressorio - modulo 2 settimane")
for lato in ("A",):
    rh = pagina(c, lato)
    c.showPage()
c.save()
print(round(rh / mm, 1), "mm per riga")
