import asyncio, os, base64
import nodriver as uc

OUT = r"C:\Users\steve\projects\royale-saph\raw-assets\models-trainers"
MODELS = {
    "trainer-may":    "e24245ba96914ff8a08acbf68f8f18d0",
    "trainer-bea":    "0a0e1e5335e444bb9d2d230bd9098b85",
    "trainer-tierno": "27b899ca977140349d5508f7e7bb8a1b",
    "trainer-brock":  "926aa1e1d7bd48b0b2b0d498c8049faa",
    "trainer-willow": "b8de3a7771614c0482619eb5e3f2bea7",
}

async def ev(tab, js):
    return await tab.evaluate(js, await_promise=True)

async def main():
    os.makedirs(OUT, exist_ok=True)
    browser = await uc.start(user_data_dir=r"C:\Users\steve\.nd-profile")  # visible, persistent profile
    try:
        tab = await browser.get("https://sketchfab.com/login")
        print(">> LOG IN: sign into sketchfab in the opened window (NOT your normal browser)", flush=True)
        probe_uid = next(iter(MODELS.values()))
        ok = False
        for i in range(240):            # up to ~20 min for the user to log in
            await asyncio.sleep(5)
            try:
                st = await ev(tab, f'fetch("https://sketchfab.com/i/archives/latest?archiveType=gltf&model={probe_uid}",{{credentials:"include"}}).then(r=>String(r.status))')
            except Exception as e:
                st = type(e).__name__
            if st == "200":
                ok = True; break
            if i % 4 == 3:
                print(">> waiting for login, probe:", st, flush=True)
        if not ok:
            print("login timed out"); return
        print(">> session authorized for downloads", flush=True)

        for name, uid in MODELS.items():
            dest = os.path.join(OUT, name + ".zip")
            if os.path.isfile(dest) and os.path.getsize(dest) > 0:
                print("skip", name, flush=True); continue
            try:
                url = await ev(tab, f'''fetch("https://sketchfab.com/i/archives/latest?archiveType=gltf&model={uid}",{{credentials:"include"}}).then(r=>r.ok?r.json():Promise.resolve(null)).then(j=>j&&j.url?j.url:"NODL")''')
            except Exception as e:
                print("DL ERR", name, type(e).__name__, flush=True); continue
            if not isinstance(url, str) or not url.startswith("http"):
                print("NO DL", name, url, flush=True); continue
            try:
                b64 = await ev(tab, f'''fetch("{url}").then(r=>r.arrayBuffer()).then(b=>{{
                    let s=""; const u=new Uint8Array(b); const c=32768;
                    for(let i=0;i<u.length;i+=c) s+=String.fromCharCode.apply(null,u.subarray(i,Math.min(i+c,u.length)));
                    return btoa(s);
                }})''')
            except Exception as e:
                print("GET ERR", name, type(e).__name__, flush=True); continue
            open(dest, "wb").write(base64.b64decode(b64))
            print("ok", name, os.path.getsize(dest)//1024, "KB", flush=True)
        print(">> sketchfab done", flush=True)

        # ---- spriters-resource: same warmed session, CF via cf_verify ----
        import json, re
        SR = json.load(open(r"C:\Users\steve\projects\royale-saph\tools\trainer_want.json"))
        for name, path in SR.items():
            dest = os.path.join(OUT, name + ".zip")
            if os.path.isfile(dest) and os.path.getsize(dest) > 0:
                print("skip", name, flush=True); continue
            m = None
            for _ in range(8):
                await tab.get("https://models.spriters-resource.com" + path)
                await asyncio.sleep(6)
                h = await tab.get_content()
                m = re.search(r'(/media/assets/[^"]+\.(?:zip|glb|fbx|7z|rar))', h, re.I)
                if m:
                    break
                try:
                    await tab.cf_verify()       # click the CF turnstile checkbox
                except Exception:
                    pass
                await asyncio.sleep(4)
            if not m:
                print("NO MEDIA", name, flush=True); continue
            murl = "https://models.spriters-resource.com" + m.group(1).split('?')[0]
            try:
                b64 = await ev(tab, f'''fetch("{murl}",{{credentials:"include"}}).then(r=>r.arrayBuffer()).then(b=>{{
                    let s=""; const u=new Uint8Array(b); const c=32768;
                    for(let i=0;i<u.length;i+=c) s+=String.fromCharCode.apply(null,u.subarray(i,Math.min(i+c,u.length)));
                    return btoa(s);
                }})''')
                open(dest, "wb").write(base64.b64decode(b64))
                print("ok", name, os.path.getsize(dest)//1024, "KB", flush=True)
            except Exception as e:
                print("GET ERR", name, type(e).__name__, flush=True)
        print(">> all done", flush=True)
    finally:
        browser.stop()

asyncio.run(main())
