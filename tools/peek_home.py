import asyncio, re, json
import nodriver as uc

async def main():
    browser = await uc.start()
    try:
        tab = await browser.get("https://models.spriters-resource.com/nintendo_switch/pokemonhome/")
        await asyncio.sleep(8)
        html = await tab.get_content()
        print("home index:", len(html))
        open(r"C:\Users\steve\projects\royale-saph\tools\home_index.html", "w", encoding="utf-8").write(html)
        items = re.findall(r'href="(/nintendo_switch/pokemonhome/asset/(\d+)/)"[^>]*>.*?title="([^"]+)"', html, re.S)
        print(len(items), "assets")
        want = ["pikachu","charizard","bulbasaur","squirtle","lucario","gengar","eevee","snorlax"]
        for href, aid, name in items:
            base = re.sub(r'^#\d+\s*', '', name).strip().lower()
            if base in want:
                print(base, '|', name, '|', href)
    finally:
        browser.stop()

asyncio.run(main())
