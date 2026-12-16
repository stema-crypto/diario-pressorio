# Scostamenti impostabili (Altro) e mappa "Giorno per giorno" con battiti alti + differenza ridotta.
# Dati inventati. Uso: python3 scost_test.py  (dopo build.py)
import asyncio, json
from playwright.async_api import async_playwright
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
def misure():
    out = []; i = 0
    for g in range(1, 15):
        for ora, meal in (("08:00", "colazione"), ("20:00", "cena")):
            i += 1; sys_, dia, fr = 130, 80, 70
            if g == 12 and meal == "colazione": sys_, dia, fr = 110, 90, 92   # battiti +22, differenza 20
            if g == 13 and meal == "cena": fr = 88                               # battiti +18
            if g == 14 and meal == "colazione": sys_, dia = 100, 78              # differenza 22, massima -30
            out.append({"id": f"m{i}", "date": f"2026-11-{g:02d}", "ora": ora, "sys": sys_, "dia": dia, "freq": fr,
                        "timing": "prima", "meal": meal, "src": "manuale", "foglio": None, "riga": None})
    return out
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 400, 'height': 860}, device_scale_factor=2)
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        url = (ROOT/'app'/'dist'/'index.html').as_uri()
        await pg.goto(url)
        await pg.evaluate("""m => { localStorage.clear(); localStorage.setItem('dp.profili', JSON.stringify([{id:'p1',nome:'Prova'}]));
            localStorage.setItem('dp.attivo', '"p1"'); localStorage.setItem('dp.misure.p1', JSON.stringify(m)); }""", misure())
        await pg.reload()
        async def conta():
            await pg.click('nav button[data-v=analisi]'); await pg.wait_for_timeout(300)
            return await pg.evaluate("""() => ({fb: document.querySelectorAll('.mappa .m.fb').length,
                df: document.querySelectorAll('.mappa .m.df').length, both: document.querySelectorAll('.mappa .m.fb.df').length})""")
        a = await conta(); print('default 15/15/25', a)
        assert a == {'fb': 2, 'df': 2, 'both': 1}, a
        await pg.click('nav button[data-v=altro]')
        vals = await pg.evaluate("() => ['s_dFreq','s_dSys','s_diffMin'].map(i => document.getElementById(i).value)")
        assert vals == ['15', '15', '25'], vals
        await pg.fill('#s_dFreq', '20'); await pg.fill('#s_diffMin', '20')
        await pg.click('text=Salva impostazioni')
        imp = await pg.evaluate("() => JSON.parse(localStorage.getItem('dp.impostazioni.p1'))")
        assert (imp['dFreq'], imp['dSys'], imp['diffMin']) == (20, 15, 20), imp
        a = await conta(); print('20/15/20', a)
        assert a == {'fb': 1, 'df': 1, 'both': 1}, a
        await pg.reload(); await pg.click('nav button[data-v=altro]')
        await pg.click('text=Rimetti i valori di partenza'); await pg.click('text=Salva impostazioni')
        a = await conta(); print('rimessi 15/15/25', a)
        assert a == {'fb': 2, 'df': 2, 'both': 1}, a
        print('errori', errs); assert not errs
        await b.close()
asyncio.run(main())
