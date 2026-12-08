import asyncio
import nodriver as uc

OUT = r"C:\Users\steve\projects\royale-saph\tools"
PAGES = {
    "unite_index.html": "https://models.spriters-resource.com/mobile/pokemonunite/",
    "swsh_index.html": "https://models.spriters-resource.com/nintendo_switch/pokemonswordshield/",
}

async def main():
    browser = await uc.start()
    try:
        for fname, url in PAGES.items():
            tab = await browser.get(url)
            await asyncio.sleep(8)
            html = await tab.get_content()
            open(f"{OUT}/{fname}", "w", encoding="utf-8").write(html)
            print(fname, len(html), "bytes")
    finally:
        browser.stop()

asyncio.run(main())
