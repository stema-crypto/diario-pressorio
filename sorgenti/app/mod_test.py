import asyncio
from playwright.async_api import async_playwright
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent  # cartella diario-pressorio
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(accept_downloads=True); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto((ROOT/'app'/'dist'/'index.html').as_uri()); await pg.click('nav button[data-v=scansiona]')
        async with pg.expect_download() as d: await pg.click('text=Condividi o scarica il modulo vuoto')
        dl = await d.value; await dl.save_as(str(ROOT/'app'/'modulo_scaricato.pdf')); print(dl.suggested_filename, errs)
        await b.close()
asyncio.run(main())
