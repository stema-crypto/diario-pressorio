import asyncio, json
from playwright.async_api import async_playwright
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent  # cartella diario-pressorio
GT = [json.loads(l.strip().rstrip(',')) for l in open(ROOT/'ocr'/'test.js').read().split('const GT = [')[1].split('];')[0].strip().splitlines()]
async def leggi(pg):
    await pg.click('nav button[data-v=scansiona]')
    await pg.set_input_files('#fileGal', str(ROOT/'test'/'foglio-prova.jpg'))
    await pg.wait_for_selector('#v_save', timeout=90000)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 400, 'height': 860})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto((ROOT/'app'/'dist'/'index.html').as_uri())
        # profilo nuovo
        await pg.click('#hprof'); await pg.fill('#np_nome', 'Prova'); await pg.click('#np_ok')
        print('profili', await pg.evaluate('localStorage.getItem("dp.profili")'))
        await leggi(pg)
        print('foglio letto:', await pg.input_value('#v_foglio'))
        await pg.fill('#v_foglio', '1'); await pg.dispatch_event('#v_foglio', 'change')
        # metà foglio: solo le prime 12 righe, ora senza due punti, data con il punto
        for i, g in enumerate(GT):
            if i >= 12:
                await pg.click(f'#rv{i} .rvhead button'); continue
            vals = [g[0].replace('/', '.'), g[1].replace(':', ''), g[2], g[3], g[4]]
            for k, v in zip(['date','ora','sys','dia','freq'], vals):
                await pg.fill(f'input[data-i="{i}"][data-k="{k}"]', str(v))
        await pg.click('#v_save'); await pg.wait_for_selector('#toast', timeout=40000)
        print('1°:', await pg.text_content('#toast'))
        ms = await pg.evaluate('Object.keys(localStorage).filter(k=>k.startsWith("dp.misure.")).map(k=>[k,JSON.parse(localStorage[k]).length])')
        print('misure', ms, 'ore', await pg.evaluate('JSON.parse(localStorage[Object.keys(localStorage).find(k=>k.startsWith("dp.misure.p")&&k!=="dp.misure.p1")]).slice(0,3).map(m=>m.date+" "+m.ora)'))
        # seconda lettura dello stesso foglio
        await leggi(pg)
        await pg.fill('#v_foglio', '1'); await pg.dispatch_event('#v_foglio', 'change')
        print('2°:', (await pg.text_content('.card p.muted')))
        await pg.screenshot(path='shot_rilettura.png')
        print('errori', errs)
        await b.close()
asyncio.run(main())
