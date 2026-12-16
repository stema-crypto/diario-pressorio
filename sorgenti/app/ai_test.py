# "Leggi con un'AI" e invio/ricezione dei dati tra telefoni. Dati inventati (foglio di prova).
# Uso: python3 ai_test.py  (dopo build.py)
import asyncio, json, threading, http.server, functools
from playwright.async_api import async_playwright
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
GT = [json.loads(l.strip().rstrip(',')) for l in open(ROOT/'ocr'/'test.js').read().split('const GT = [')[1].split('];')[0].strip().splitlines()]
def serve():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT/'app'/'dist'))
    h.func.log_message = lambda *a: None
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), h); threading.Thread(target=s.serve_forever, daemon=True).start(); return s
async def main():
    srv = serve(); url = f'http://127.0.0.1:{srv.server_port}/index.html'
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 400, 'height': 860})
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(url); await pg.evaluate('localStorage.clear()'); await pg.reload()
        # risposta dell'AI: tutto giusto tranne la riga 2 (massima 111 invece di 110), con contorno di testo e ```
        righe = [f"{i+1};{g[0]};{g[1]};{g[2] if i != 1 else 111};{g[3]};{g[4]};{g[5]};{g[6]}" for i, g in enumerate(GT)]
        testo = "Ecco la trascrizione:\n```\nFOGLIO;7\n" + "\n".join(righe) + "\n```"
        await pg.click('nav button[data-v=scansiona]')
        await pg.set_input_files('#fileAI', str(ROOT/'test'/'foglio-prova.jpg'))
        await pg.wait_for_selector('#ai_share'); await pg.evaluate('navigator.canShare=()=>false'); await pg.click('#ai_share')
        await pg.fill('#ai_txt', testo); await pg.click('#ai_usa')
        await pg.wait_for_selector('#v_save', timeout=90000)
        st = await pg.evaluate('''() => ({foglio: lettura.foglio, n: lettura.rows.length, noLearn: lettura.noLearn,
            r2: [lettura.rows[1].sys, lettura.rows[1].sysConf], r1: [lettura.rows[0].sys, lettura.rows[0].ora],
            dub: lettura.rows.reduce((s,x)=>s+["date","ora","sys","dia","freq"].filter(k=>x[k+"Conf"]<0.5).length,0)})''')
        print('AI con foto', st)
        assert st['foglio'] == '7' and st['n'] == 21 and not st['noLearn'] and st['r2'][0] == '111' and st['r2'][1] < 0.5 and st['r1'] == ['120', '7:45'], st
        await pg.wait_for_timeout(3500); await pg.click('#v_save'); await pg.wait_for_function('vista === "diario"', timeout=60000)
        n = await pg.evaluate("JSON.parse(localStorage.getItem('dp.misure.'+JSON.parse(localStorage.getItem('dp.attivo')))).length"); print('salvate', n); assert n == 21
        # invio dei dati: contenuto del file
        dati = json.loads(await pg.evaluate("fileDati().text()"))
        assert len(dati['misure']) == 21 and dati['app'] == 'diario-pressorio'
        # secondo telefono: riceve il file (share target simulato), crea il profilo, poi lo riceve di nuovo senza doppioni
        pg2 = await (await b.new_context(viewport={'width': 400, 'height': 860})).new_page()
        pg2.on('pageerror', lambda e: errs.append(str(e)))
        await pg2.goto(url); await pg2.evaluate("localStorage.clear()")
        dati['nome'] = 'Nonna'; dati['misure'] = dati['misure'][:15]
        put = "async j => { const c = await caches.open('dp-ricevuti'); await c.put('./ricevuto-file', new Response(j)); }"
        await pg2.evaluate(put, json.dumps(dati)); await pg2.goto(url + '?ricevuto=1')
        await pg2.click('#im_new'); await pg2.wait_for_timeout(500)
        st2 = await pg2.evaluate("({prof: JSON.parse(localStorage.getItem('dp.profili')).map(p=>p.nome), att: JSON.parse(localStorage.getItem('dp.attivo'))})")
        n2 = await pg2.evaluate("JSON.parse(localStorage.getItem('dp.misure.'+JSON.parse(localStorage.getItem('dp.attivo')))).length")
        print('telefono 2', st2, n2); assert 'Nonna' in st2['prof'] and n2 == 15
        dati['misure'] = json.loads(await pg.evaluate("fileDati().text()"))['misure']
        await pg2.evaluate(put, json.dumps(dati)); await pg2.goto(url + '?ricevuto=1')
        await pg2.click('#im_om'); await pg2.wait_for_timeout(500)
        n2 = await pg2.evaluate("JSON.parse(localStorage.getItem('dp.misure.'+JSON.parse(localStorage.getItem('dp.attivo')))).length")
        print('dopo la seconda ricezione', n2); assert n2 == 21
        # risposta dell'AI ricevuta senza foto: niente ritagli, niente apprendimento, valori da controllare
        await pg2.evaluate("async t => { const c = await caches.open('dp-ricevuti'); await c.put('./ricevuto-testo', new Response(t)); }", "FOGLIO;8\n1;20/11;8:00;130;80;70;prima;colazione")
        await pg2.goto(url + '?ricevuto=1'); await pg2.wait_for_selector('#v_save', timeout=30000)
        st3 = await pg2.evaluate("({n: lettura.rows.length, noLearn: lettura.noLearn, conf: lettura.rows[0].sysConf, f: lettura.foglio})")
        print('AI senza foto', st3); assert st3['n'] == 1 and st3['noLearn'] and st3['conf'] < 0.5 and st3['f'] == '8'
        print('errori', errs); assert not errs
        await b.close()
    srv.shutdown()
asyncio.run(main())
