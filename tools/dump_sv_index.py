import asyncio, os
import nodriver as uc

OUT = r"C:\Users\steve\projects\royale-saph\tools\sv_index.html"

async def main():
    browser = await uc.start()
    try:
        tab = await browser.get("https://models.spriters-resource.com/nintendo_switch/pokemonscarletviolet/")
        await asyncio.sleep(8)
        html = await tab.get_content()
        open(OUT, "w", encoding="utf-8").write(html)
        print("saved", len(html), "bytes ->", OUT)
    finally:
        browser.stop()

asyncio.run(main())
