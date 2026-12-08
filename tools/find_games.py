import asyncio, re
import nodriver as uc

T = r"C:\Users\steve\projects\royale-saph\tools"

async def main():
    b = await uc.start()
    try:
        t = await b.get("https://models.spriters-resource.com/nintendo_switch/")
        await asyncio.sleep(8)
        h = await t.get_content()
        games = re.findall(r'href="(/nintendo_switch/[a-z0-9]+/)"[^>]*>([^<]*[Pp]ok[^<]*)<', h)
        seen = set()
        for url, name in games:
            if url in seen: continue
            seen.add(url)
            print(url, "|", name.strip()[:60])
    finally:
        b.stop()

asyncio.run(main())
