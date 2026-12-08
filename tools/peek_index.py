import asyncio, re
import nodriver as uc

async def main():
    browser = await uc.start()
    try:
        tab = await browser.get("https://models.spriters-resource.com/mobile/pokemonunite/")
        await asyncio.sleep(8)
        html = await tab.get_content()
        open(r"C:\Users\steve\projects\royale-saph\tools\unite_index.html", "w", encoding="utf-8").write(html)
        print("saved", len(html))
        # show asset link patterns
        for m in re.finditer(r'asset/\d+', html):
            s = html[max(0, m.start()-80):m.end()+120].replace('\n', ' ')
            print(s[:220]); break
        print("---name contexts---")
        for m in list(re.finditer(r'/mobile/pokemonunite/asset/\d+/', html))[:5]:
            s = html[max(0, m.start()-60):m.end()+160].replace('\n', ' ')
            print(s[:230], '\n')
    finally:
        browser.stop()

asyncio.run(main())
