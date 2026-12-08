import asyncio, re
import nodriver as uc

SLUGS = [
    "pokemonbrilliantdiamondshiningpearl",
    "pokemonbrilliantdiamondandshiningpearl",
    "newpokemonsnap",
    "pokemonsnap",
    "pokemonmysterydungeonrescueteamdx",
    "pokemonletsgopikachupokemonletsgoeevee",
    "pokemonletsgopikachueevee",
    "pokemondetectivepikachu",
    "pokemonquest",
]

async def main():
    b = await uc.start()
    try:
        for slug in SLUGS:
            for section in ("nintendo_switch", "mobile"):
                t = await b.get(f"https://models.spriters-resource.com/{section}/{slug}/")
                await asyncio.sleep(3)
                h = await t.get_content()
                m = re.search(r"<title>([^<]*)</title>", h)
                title = m.group(1) if m else "?"
                ok = "404" not in title and "not found" not in title.lower()
                print(f"{'HIT ' if ok else '    '}{section}/{slug}: {title.strip()[:70]}")
    finally:
        b.stop()

asyncio.run(main())
