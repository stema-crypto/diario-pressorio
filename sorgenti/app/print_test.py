import asyncio, json
from playwright.async_api import async_playwright
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent  # cartella diario-pressorio
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page()
        await pg.goto((ROOT/'app'/'dist'/'index.html').as_uri())
        GT = [json.loads(l.strip().rstrip(',')) for l in open(ROOT/'ocr'/'test.js').read().split('const GT = [')[1].split('];')[0].strip().splitlines()]
        ms = [dict(id=f"m{i}", date="2026-11-%02d" % int(g[0].split('/')[0]), ora=("0"+g[1])[-5:], sys=g[2], dia=g[3], freq=g[4], timing=g[5], meal=g[6], src="foto") for i,g in enumerate(GT)]
        await pg.evaluate('m=>{localStorage.setItem("dp.misure",JSON.stringify(m));localStorage.setItem("dp.impostazioni",JSON.stringify({nome:"Prova"}))}', ms)
        await pg.reload(); await pg.click('nav button[data-v=altro]')
        await pg.evaluate('window.print=()=>{}'); await pg.select_option('#x_per','0'); await pg.click('button[onclick="bellaCopia()"]')  # pulsante "Stampa"
        await pg.pdf(path=str(ROOT/'app'/'bella_copia_prova.pdf'), format='A4')
        await b.close()
asyncio.run(main())
