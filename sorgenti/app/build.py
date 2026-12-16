import json, os, shutil
from PIL import Image, ImageDraw
os.chdir(os.path.dirname(os.path.abspath(__file__)))  # funziona da qualsiasi cartella
os.makedirs('dist', exist_ok=True)
html = open('src/app.html').read()
core = open('../ocr/dp-core.js').read()
w = open('../ocr/weights.json').read()
html = html.replace('__CORE__', core).replace('__WEIGHTS__', w).replace('__ANALISI__', open('src/dp-analisi.js').read()).replace('__FONT__', __import__('base64').b64encode(open('src/source-sans-3.woff2','rb').read()).decode()).replace('__MODULO__', __import__('base64').b64encode(open('src/modulo.pdf','rb').read()).decode())
open('dist/index.html', 'w').write(html)
json.dump({"name": "Diario pressorio", "short_name": "Pressione", "start_url": "./", "display": "standalone",
           "background_color": "#f6f4ef", "theme_color": "#1f3b4d", "lang": "it",
           # Android: l'app compare nel menu Condividi (file di dati da un altro telefono, risposta dell'AI)
           "share_target": {"action": "./?condividi=1", "method": "POST", "enctype": "multipart/form-data",
                            "params": {"title": "title", "text": "text", "url": "url",
                                       "files": [{"name": "file", "accept": ["application/json", ".json", "text/plain", ".txt", "application/octet-stream"]}]}},
           "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
                     {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}]},
          open('dist/manifest.webmanifest', 'w'), indent=1)
open('dist/sw.js', 'w').write("""const C='dp-v12';const F=['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)));self.skipWaiting();});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C&&x.startsWith('dp-v')).map(x=>caches.delete(x)))));self.clients.claim();});
self.addEventListener('fetch',e=>{if(e.request.method==='POST'&&new URL(e.request.url).searchParams.has('condividi')){e.respondWith((async()=>{try{const d=await e.request.formData();const c=await caches.open('dp-ricevuti');const t=[d.get('title'),d.get('text'),d.get('url')].filter(Boolean).join('\n');if(t)await c.put('./ricevuto-testo',new Response(t));const f=d.get('file');if(f&&f.size)await c.put('./ricevuto-file',new Response(f));}catch(x){}return Response.redirect('./?ricevuto=1',303);})());return;}if(e.request.method!=='GET')return;e.respondWith(fetch(e.request.url,{cache:'no-cache'}).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r;}).catch(()=>caches.match(e.request)));});
""")
for s in (192, 512):
    im = Image.new('RGB', (s, s), '#1f3b4d'); d = ImageDraw.Draw(im); u = s / 24
    # foglio stilizzato con righe e tracciato
    d.rounded_rectangle((6*u, 4*u, 18*u, 20*u), radius=1.5*u, fill='#f4f2ee')
    for y in (8, 11, 14):
        d.line((8*u, y*u, 16*u, y*u), fill='#b9c4cb', width=max(1, int(0.6*u)))
    d.line([(7.5*u, 16.5*u), (10*u, 13*u), (12.5*u, 15*u), (16.5*u, 9.5*u)], fill='#f47230', width=int(1.3*u), joint='curve')
    im.save(f'dist/icon-{s}.png')
print('ok', os.path.getsize('dist/index.html'))
