import asyncio
import nodriver as uc

T = r"C:\Users\steve\projects\royale-saph\tools"
PAGES = {
    "bdsp_index.html": "https://models.spriters-resource.com/nintendo_switch/pokemonbrilliantdiamondshiningpearl/",
    "snap_index.html": "https://models.spriters-resource.com/nintendo_switch/newpokemonsnap/",
    "lgpe_index.html": "https://models.spriters-resource.com/nintendo_switch/pokemonletsgopikachueevee/",
    "mdx_index.html": "https://models.spriters-resource.com/nintendo_switch/pokemonmysterydungeonrescueteamdx/",
}

async def main():
    b = await uc.start()
    try:
        for fname, url in PAGES.items():
            t = await b.get(url)
            await asyncio.sleep(7)
            h = await t.get_content()
            open(f"{T}/{fname}", "w", encoding="utf-8").write(h)
            print(fname, len(h))
    finally:
        b.stop()

asyncio.run(main())
