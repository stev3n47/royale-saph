import asyncio, os, re, base64, json
import nodriver as uc

OUT = r"C:\Users\steve\projects\royale-saph\raw-assets"
TOOLS = r"C:\Users\steve\projects\royale-saph\tools"
TARGETS = json.load(open(os.path.join(TOOLS, "sv_want.json")))
TARGETS["poke-balls"] = "/nintendo_switch/pokemonswordshield/asset/315467/"
OUTDIR = {"poke-balls": "models-pokeballs"}

async def main():
    for d in ("models-pokemon", "models-pokeballs"):
        os.makedirs(f"{OUT}/{d}", exist_ok=True)
    browser = await uc.start()
    try:
        tab = await browser.get("https://models.spriters-resource.com/nintendo_switch/pokemonscarletviolet/")
        await asyncio.sleep(8)
        html = await tab.get_content()
        print("index ok:", len(html), "bytes")
        for name, path in TARGETS.items():
            outdir = f"{OUT}/{OUTDIR.get(name, 'models-pokemon')}"
            existing = [f for f in os.listdir(outdir) if f.startswith(name + ".")]
            if existing:
                print("skip", name); continue
            await tab.get("https://models.spriters-resource.com" + path)
            await asyncio.sleep(3)
            h = await tab.get_content()
            m = re.search(r'(/media/assets/[^"]+\.(?:zip|glb|fbx|7z|rar))', h, re.I)
            if not m:
                print("NO MEDIA", name); continue
            murl = "https://models.spriters-resource.com" + m.group(1).split('?')[0]
            ext = m.group(1).split('?')[0].rsplit('.', 1)[-1].lower()
            dest = os.path.join(outdir, f"{name}.{ext}")
            for attempt in range(3):
                try:
                    r = await tab.evaluate(f'''fetch("{murl}", {{credentials:"include"}}).then(r=>r.arrayBuffer()).then(b=>{{
                        let s=""; const u=new Uint8Array(b); const c=32768;
                        for(let i=0;i<u.length;i+=c) s+=String.fromCharCode.apply(null,u.subarray(i,Math.min(i+c,u.length)));
                        return btoa(s);
                    }})''', await_promise=True)
                    open(dest, 'wb').write(base64.b64decode(r))
                    print("ok", name, os.path.getsize(dest)//1024, "KB")
                    break
                except Exception as e:
                    print(f"retry {attempt+1} {name}: {type(e).__name__}")
                    await asyncio.sleep(3)
            else:
                print("FAILED", name)
    finally:
        browser.stop()

asyncio.run(main())
