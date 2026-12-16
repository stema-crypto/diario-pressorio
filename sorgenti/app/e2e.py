import asyncio, sys
from playwright.async_api import async_playwright
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent  # cartella diario-pressorio
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 400, 'height': 860}, device_scale_factor=2)
        errs = []
        pg.on('console', lambda m: errs.append(m.text) if m.type in ('error','warning') else None)
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto((ROOT/'app'/'dist'/'index.html').as_uri())
        await pg.click('nav button[data-v=scansiona]')
        await pg.set_input_files('#fileGal', str(ROOT/'test'/'foglio-prova.jpg'))
        await pg.wait_for_selector('#v_save', timeout=90000)
        await pg.screenshot(path='shot_verifica.png')
        n = await pg.eval_on_selector_all('input.dubbio', 'e=>e.length')
        print('dubbi', n)
        # inserisce i valori veri come farebbe l'utente e salva
        GT = [l for l in open(ROOT/'ocr'/'test.js').read().split('const GT = [')[1].split('];')[0].strip().splitlines()]
        import json
        GT = [json.loads(l.strip().rstrip(',')) for l in GT]
        for i, g in enumerate(GT):
            for k, v in zip(['date', 'ora', 'sys', 'dia', 'freq'], g[:5]):
                await pg.fill(f'input[data-i="{i}"][data-k="{k}"]', str(v))
        await pg.click('#v_save')
        await pg.wait_for_selector('#toast', timeout=40000)
        print('toast', await pg.evaluate('(document.getElementById("toast")||{}).textContent'))
        await pg.screenshot(path='shot_diario.png')
        await pg.click('nav button[data-v=analisi]')
        await pg.wait_for_timeout(500)
        await pg.screenshot(path='shot_analisi.png', full_page=True)
        # dati salvati per profilo: dp.misure.<id>, dp.grafia.<id>
        att = await pg.evaluate('JSON.parse(localStorage.getItem("dp.attivo"))')
        g = await pg.evaluate(f'JSON.parse(localStorage.getItem("dp.grafia.{att}")||"[]").length')
        m = await pg.evaluate(f'JSON.parse(localStorage.getItem("dp.misure.{att}")||"[]").length')
        print('misure', m, 'campioni', g)
        print('errori', errs[:5])
        await b.close()
asyncio.run(main())
