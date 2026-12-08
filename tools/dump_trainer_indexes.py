import asyncio, os
import nodriver as uc

OUT = r"C:\Users\steve\projects\royale-saph\tools"
PAGES = {
    "masters": "https://models.spriters-resource.com/mobile/pokemonmasters/",
    "sunmoon": "https://models.spriters-resource.com/3ds/pokemonsunmoon/",
    "smash": "https://models.spriters-resource.com/nintendo_switch/supersmashbrosultimate/",
}

async def main():
    browser = await uc.start()
    try:
        tab = await browser.get("https://models.spriters-resource.com/nintendo_switch/pokemonscarletviolet/")
        await asyncio.sleep(10)  # warm up CF clearance on a known-good page
        for k, url in PAGES.items():
            for attempt in range(3):
                await tab.get(url)
                await asyncio.sleep(12)
                html = await tab.get_content()
                if "iconheader" in html:
                    break
                print(k, "attempt", attempt+1, "challenged", len(html))
                await asyncio.sleep(6)
            p = f"{OUT}/{k}_index.html"
            open(p, "w", encoding="utf-8").write(html)
            print(k, len(html), "bytes ->", p)
    finally:
        browser.stop()

asyncio.run(main())
