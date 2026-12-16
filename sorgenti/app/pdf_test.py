import asyncio, json, base64
from playwright.async_api import async_playwright
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent  # cartella diario-pressorio
GT = [json.loads(l.strip().rstrip(',')) for l in open(ROOT/'ocr'/'test.js').read().split('const GT = [')[1].split('];')[0].strip().splitlines()]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(accept_downloads=True)
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto((ROOT/'app'/'dist'/'index.html').as_uri())
        ms = [dict(id=f"m{i}", date="2026-11-%02d" % int(g[0].split('/')[0]), ora=("0"+g[1])[-5:], sys=g[2], dia=g[3], freq=g[4], timing=g[5], meal=g[6], src="foto") for i,g in enumerate(GT)]
        await pg.evaluate('m=>{localStorage.setItem("dp.misure.p1",JSON.stringify(m));localStorage.setItem("dp.profili",JSON.stringify([{id:"p1",nome:"Lina Rossi"}]))}', ms)
        await pg.reload(); await pg.click('nav button[data-v=altro]'); await pg.select_option('#x_per','0')
        async with pg.expect_download() as d: await pg.click('text=Condividi PDF')
        dl = await d.value; await dl.save_as(str(ROOT/'app'/'bella_copia.pdf')); print('file', dl.suggested_filename, 'errori', errs)
        await b.close()
asyncio.run(main())
