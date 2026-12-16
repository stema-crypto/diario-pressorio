import asyncio, json
from playwright.async_api import async_playwright
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent  # cartella diario-pressorio
GT = [json.loads(l.strip().rstrip(',')) for l in open(ROOT/'ocr'/'test.js').read().split('const GT = [')[1].split('];')[0].strip().splitlines()]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width':400,'height':860}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto((ROOT/'app'/'dist'/'index.html').as_uri())
        # tre misure inserite a mano: ora leggermente diversa dal foglio (righe 2, 5, 13)
        man = [dict(id="a1", date="2026-11-01", ora="19:52", sys=110, dia=62, freq=56, timing="prima", meal="cena", src="manuale"),
               dict(id="a2", date="2026-11-02", ora="20:05", sys=125, dia=82, freq=94, timing="prima", meal="cena", src="manuale"),
               dict(id="a3", date="2026-11-06", ora="19:34", sys=96, dia=83, freq=76, timing=None, meal=None, src="manuale")]
        await pg.evaluate('m=>{localStorage.setItem("dp.misure.p1",JSON.stringify(m));localStorage.setItem("dp.profili",JSON.stringify([{id:"p1",nome:"Prova"}]))}', man)
        await pg.reload(); await pg.click('nav button[data-v=scansiona]')
        await pg.set_input_files('#fileGal', str(ROOT/'test'/'foglio-prova.jpg')); await pg.wait_for_selector('#v_save', timeout=90000)
        # l'utente corregge data e ora (come farebbe) e il foglio
        for i, g in enumerate(GT):
            if await pg.locator(f'input[data-i="{i}"][data-k="date"]').count() == 0: continue
            for k, v in zip(['date','ora','sys','dia','freq'], g[:5]):
                await pg.fill(f'input[data-i="{i}"][data-k="{k}"]', str(v))
        print('prima di salvare, righe già nel diario:', await pg.locator('text=già nel diario').count())
        await pg.click('#v_save'); await pg.wait_for_selector('#toast', timeout=40000); print(await pg.text_content('#toast'))
        n = await pg.evaluate('JSON.parse(localStorage["dp.misure.p1"]).length'); print('misure totali', n, '(attese 21)'); print('errori', errs)
        await b.close()
asyncio.run(main())
