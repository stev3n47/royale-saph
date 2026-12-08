import asyncio, os, re, base64, json, sys
import nodriver as uc

OUT = r"C:\Users\steve\projects\royale-saph\raw-assets"
TOOLS = r"C:\Users\steve\projects\royale-saph\tools"
TARGETS_FILE = sys.argv[1] if len(sys.argv) > 1 else "sv_want.json"
DEFAULT_OUTDIR = sys.argv[2] if len(sys.argv) > 2 else "models-pokemon"
TARGETS = json.load(open(os.path.join(TOOLS, TARGETS_FILE)))
if TARGETS_FILE == "sv_want.json":
    TARGETS["poke-balls"] = "/nintendo_switch/pokemonswordshield/asset/315467/"
OUTDIR = {"poke-balls": "models-pokeballs"}

async def main():
    for d in (DEFAULT_OUTDIR, "models-pokeballs"):
        os.makedirs(f"{OUT}/{d}", exist_ok=True)
    browser = await uc.start()
    try:
        # warm up CF clearance; poll until a real page (iconheader) shows
        for _ in range(12):
            tab = await browser.get("https://models.spriters-resource.com/nintendo_switch/pokemonscarletviolet/")
            await asyncio.sleep(8)
            html = await tab.get_content()
            if "iconheader" in html:
                break
            print("warmup challenged:", len(html))
        print("index ok:", len(html), "bytes")
        for name, path in TARGETS.items():
            outdir = f"{OUT}/{OUTDIR.get(name, DEFAULT_OUTDIR)}"
            existing = [f for f in os.listdir(outdir) if f.startswith(name + ".")]
            if existing:
                print("skip", name); continue
            m = None
            for _ in range(10):  # poll until CF challenge resolves and media link appears
                await tab.get("https://models.spriters-resource.com" + path)
                await asyncio.sleep(6)
                h = await tab.get_content()
                m = re.search(r'(/media/assets/[^"]+\.(?:zip|glb|fbx|7z|rar))', h, re.I)
                if m:
                    break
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
