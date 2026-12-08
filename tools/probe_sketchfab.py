import asyncio
import nodriver as uc

URL = "https://sketchfab.com/3d-models/pokemon-trainer-may-e24245ba96914ff8a08acbf68f8f18d0"
UID = "e24245ba96914ff8a08acbf68f8f18d0"

async def ev(tab, js):
    return await tab.evaluate(js, await_promise=True)

async def main():
    browser = await uc.start(user_data_dir=r"C:\Users\steve\.nd-profile")
    try:
        tab = await browser.get(URL)
        await asyncio.sleep(8)
        print(await ev(tab, f'''fetch("https://sketchfab.com/i/archives/latest?archiveType=gltf&model={UID}",{{credentials:"include"}}).then(async r=>JSON.stringify({{status:r.status, ct:r.headers.get("content-type"), body:(await r.text()).slice(0,300)}}))'''))
    finally:
        browser.stop()

asyncio.run(main())
