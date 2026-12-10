#!/usr/bin/env python3
"""Assemble public/assets/manifest.json (schemaVersion 1.0.0) from the
fragments produced by build_pokemon.py, clean_sprites.py, build_env.py plus
the committed items/, vfx/ and data/ directories."""
import json
from pathlib import Path

from PIL import Image

BASE = Path(__file__).parent
PUB = BASE.parent.parent / "public" / "assets"
OUT = BASE / "out"

EEVEE_CREDIT = {
    "source": "Eevee Expo 'ULTIMATE Gen 4 Overworlds Pack' (eeveeexpo.com/resources/609)",
    "license": "Authentic Gen 4 rips (c) Game Freak/Nintendo — non-commercial fan use",
    "authors": ["PurpleZaffre"],
}
SD_CREDIT = {
    "source": "https://play.pokemonshowdown.com/sprites/trainers/",
    "license": "Authentic trainer sprites (c) Game Freak/Nintendo — non-commercial fan use",
}
FRLG_CREDIT = {
    "source": "github.com/pret/pokefirered data/tilesets/primary/general",
    "license": "Authentic FRLG tileset art (c) Game Freak/Nintendo — non-commercial fan use",
    "authors": ["Game Freak"],
}
POKEAPI_CREDIT = {
    "source": "github.com/PokeAPI/sprites (item sprites)",
    "license": "Authentic item art (c) Game Freak/Nintendo — non-commercial fan use",
}
KENNEY_CREDIT = {
    "source": "https://kenney.nl/assets/particle-pack",
    "license": "CC0",
    "authors": ["Kenney"],
}
NAMES = {
    "ace_trainer_m": "Ace Trainer (M)", "ace_trainer_f": "Ace Trainer (F)",
    "youngster": "Youngster", "lass": "Lass", "bug_catcher": "Bug Catcher",
    "camper": "Camper", "picnicker": "Picnicker", "hiker": "Hiker",
    "swimmer_m": "Swimmer (M)", "swimmer_f": "Swimmer (F)", "sailor": "Sailor",
    "fisherman": "Fisherman", "beauty": "Beauty", "black_belt": "Black Belt",
    "battle_girl": "Battle Girl", "psychic_m": "Psychic (M)",
    "scientist_m": "Scientist (M)", "school_kid_m": "School Kid (M)",
    "biker": "Biker", "gentleman": "Gentleman", "rich_boy": "Rich Boy",
    "rocket_grunt_m": "Rocket Grunt (M)", "rocket_grunt_f": "Rocket Grunt (F)",
    "bird_keeper": "Bird Keeper",
}
ITEM_CATEGORY = {
    "poke-ball": "ball", "great-ball": "ball", "ultra-ball": "ball",
    "master-ball": "ball", "potion": "heal", "super-potion": "heal",
    "hyper-potion": "heal", "full-restore": "heal", "revive": "revive",
    "rare-candy": "xp", "fire-stone": "stone", "water-stone": "stone",
    "thunder-stone": "stone", "linking-cord": "evo",
    "charcoal": "held", "mystic-water": "held", "leftovers": "held",
    "quick-claw": "held",
}
VFX_BLEND = {"spark": "additive", "glow": "additive", "ring": "additive",
             "smoke": "normal", "slash": "additive", "star": "additive",
             "magic": "additive", "twirl": "additive"}


def main():
    pokemon = json.loads((OUT / "pokemon_fragment.json").read_text())
    tfrag = json.loads((OUT / "trainers_fragment.json").read_text())
    efrag = json.loads((OUT / "env_fragment.json").read_text())

    trainers = []
    for slug in sorted(tfrag):
        t = tfrag[slug]
        entry = {
            "id": slug, "name": NAMES[slug],
            "src": f"trainers/overworld/{slug}.png",
            "frameWidth": 32, "frameHeight": 32, "cols": 4, "rows": 4,
            "directionOrder": "trainer4",
            "walkCycle": [0, 1, 2, 3], "idleColumn": 0, "fps": 8,
            "credit": dict(EEVEE_CREDIT),
        }
        if t["portrait"]:
            p = t["portrait"]
            entry["portrait"] = {"src": p["src"], "width": p["width"],
                                 "height": p["height"], "credit": dict(SD_CREDIT)}
        else:
            entry["portrait"] = None
        trainers.append(entry)

    env = {}
    for key, meta in efrag.items():
        env[key] = {
            "src": f"env/{key}.png", "px": 32, "kind": meta["kind"],
            "width": meta["width"], "height": meta["height"],
            "credit": dict(FRLG_CREDIT),
        }

    items = {}
    for f in sorted((PUB / "items").glob("*.png")):
        slug = f.stem
        w, h = Image.open(f).size
        e = {"src": f"items/{slug}.png", "width": w, "height": h,
             "category": ITEM_CATEGORY.get(slug, "tm"),
             "credit": dict(POKEAPI_CREDIT)}
        if slug.startswith("tm-"):
            e["category"] = "tm"
            e["tmType"] = slug[3:]
        items[slug] = e

    vfx = {}
    for f in sorted((PUB / "vfx").glob("*.png")):
        s = f.stem
        vfx[s] = {"src": f"vfx/{s}.png", "size": 128,
                  "blend": VFX_BLEND[s], "credit": dict(KENNEY_CREDIT)}

    manifest = {
        "schemaVersion": "1.0.0",
        "assetsRoot": "assets/",
        "directionOrders": {
            "trainer4": ["down", "left", "right", "up"],
            "pmd8": ["down", "downRight", "right", "upRight",
                     "up", "upLeft", "left", "downLeft"],
        },
        "trainers": trainers,
        "pokemon": pokemon,
        "env": env,
        "items": items,
        "vfx": vfx,
        "data": {
            "pokedex": "data/pokedex.json",
            "moves": "data/moves.json",
            "typechart": "data/typechart.json",
            "lootTable": "data/loot_table.json",
        },
    }
    dest = PUB / "manifest.json"
    dest.write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf8")
    print(f"{dest} written: {len(trainers)} trainers, {len(pokemon)} pokemon, "
          f"{len(env)} env, {len(items)} items, {len(vfx)} vfx")


if __name__ == "__main__":
    main()
