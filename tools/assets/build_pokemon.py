#!/usr/bin/env python3
"""Build the pokemon[] manifest fragment from PMDCollab SpriteCollab (pinned
master SHA) + PokeAPI cries. Emits tools/assets/out/pokemon_fragment.json and
prints a per-species report. All sprite/cry srcs stay remote https:// URLs.

Also renders tools/assets/out/pikachu_dirs.png (the 8 direction rows of
Pikachu's Walk sheet) for pmd8 order verification.
"""
import io
import json
import struct
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

SHA = "ca26ed565df2e591af54a6722c49903966b4d27d"
REPO_BASE = f"https://raw.githubusercontent.com/PMDCollab/SpriteCollab/{SHA}"
BASE = f"{REPO_BASE}/sprite"
CRY = "https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon/latest"
OUT = Path(__file__).resolve().parent / "out"
OUT.mkdir(parents=True, exist_ok=True)

# dex, slug, name, types, role, evolvesTo
ROSTER = [
    (1, "bulbasaur", "Bulbasaur", ["grass", "poison"], "starter", [{"dex": 2, "level": 16}]),
    (4, "charmander", "Charmander", ["fire"], "starter", [{"dex": 5, "level": 16}]),
    (7, "squirtle", "Squirtle", ["water"], "starter", [{"dex": 8, "level": 16}]),
    (25, "pikachu", "Pikachu", ["electric"], "starter", [{"dex": 26, "item": "thunder-stone"}]),
    (2, "ivysaur", "Ivysaur", ["grass", "poison"], "wild", [{"dex": 3, "level": 32}]),
    (3, "venusaur", "Venusaur", ["grass", "poison"], "wild", []),
    (5, "charmeleon", "Charmeleon", ["fire"], "wild", [{"dex": 6, "level": 36}]),
    (6, "charizard", "Charizard", ["fire", "flying"], "wild", []),
    (8, "wartortle", "Wartortle", ["water"], "wild", [{"dex": 9, "level": 36}]),
    (9, "blastoise", "Blastoise", ["water"], "wild", []),
    (16, "pidgey", "Pidgey", ["normal", "flying"], "wild", [{"dex": 17, "level": 18}]),
    (17, "pidgeotto", "Pidgeotto", ["normal", "flying"], "wild", [{"dex": 18, "level": 36}]),
    (18, "pidgeot", "Pidgeot", ["normal", "flying"], "wild", []),
    (19, "rattata", "Rattata", ["normal"], "wild", [{"dex": 20, "level": 20}]),
    (20, "raticate", "Raticate", ["normal"], "wild", []),
    (26, "raichu", "Raichu", ["electric"], "wild", []),
    (41, "zubat", "Zubat", ["poison", "flying"], "wild", [{"dex": 42, "level": 22}]),
    (42, "golbat", "Golbat", ["poison", "flying"], "wild", []),
    (63, "abra", "Abra", ["psychic"], "wild", [{"dex": 64, "level": 16}]),
    (64, "kadabra", "Kadabra", ["psychic"], "wild", [{"dex": 65, "item": "linking-cord"}]),
    (65, "alakazam", "Alakazam", ["psychic"], "wild", []),
    (74, "geodude", "Geodude", ["rock", "ground"], "wild", [{"dex": 75, "level": 25}]),
    (75, "graveler", "Graveler", ["rock", "ground"], "wild", [{"dex": 76, "item": "linking-cord"}]),
    (76, "golem", "Golem", ["rock", "ground"], "wild", []),
    (133, "eevee", "Eevee", ["normal"], "wild",
     [{"dex": 134, "item": "water-stone"}, {"dex": 135, "item": "thunder-stone"}, {"dex": 136, "item": "fire-stone"}]),
    (134, "vaporeon", "Vaporeon", ["water"], "wild", []),
    (135, "jolteon", "Jolteon", ["electric"], "wild", []),
    (136, "flareon", "Flareon", ["fire"], "wild", []),
    (147, "dratini", "Dratini", ["dragon"], "wild", [{"dex": 148, "level": 30}]),
    (148, "dragonair", "Dragonair", ["dragon"], "wild", [{"dex": 149, "level": 55}]),
    (149, "dragonite", "Dragonite", ["dragon", "flying"], "wild", []),
    (144, "articuno", "Articuno", ["ice", "flying"], "boss", []),
    (145, "zapdos", "Zapdos", ["electric", "flying"], "boss", []),
    (146, "moltres", "Moltres", ["fire", "flying"], "boss", []),
]
WANTED = ["Walk", "Idle", "Attack", "Hurt", "Sleep"]
UA = {"User-Agent": "royale-saph-asset-build/1.0 (non-commercial fan game)"}


def fetch(url, rng=None):
    req = urllib.request.Request(url, headers={**UA, **({"Range": f"bytes={rng}"} if rng else {})})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read(), r.status
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None, 404
            if attempt == 2:
                raise
            time.sleep(1)
    return None, -1


def png_dims(data):
    """Width/height from PNG IHDR (bytes 16..24)."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    return struct.unpack(">II", data[16:24])


def head_status(url):
    req = urllib.request.Request(url, method="HEAD", headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def resolve(anims, name, depth=0):
    """Resolve CopyOf chains. Returns (target_name, element, resolved_from) or None."""
    if name not in anims or depth > 6:
        return None
    el = anims[name]
    copyof = el.findtext("CopyOf")
    if copyof:
        tgt = resolve(anims, copyof, depth + 1)
        if tgt is None:
            return None
        # store the first alias in the chain as resolvedFrom
        return (tgt[0], tgt[1], copyof if depth == 0 else name)
    return (name, el, None)


def load_credit_names():
    """discord mention (e.g. '<@!123>' or '<@123>') -> display name."""
    data, status = fetch(f"{REPO_BASE}/credit_names.txt")
    if status != 200:
        return {}
    m = {}
    for line in data.decode("utf-8", "replace").splitlines()[1:]:
        parts = line.split("\t")
        if len(parts) >= 2 and parts[0] and parts[1]:
            m[parts[1].strip()] = parts[0].strip()
            if parts[1].startswith("<@!"):
                m["<@" + parts[1][3:]] = parts[0].strip()
    return m


def author_name(raw, names):
    raw = raw.strip()
    if raw.startswith("<@"):
        return names.get(raw, raw)
    return raw


def main():
    species_out = []
    problems = []
    credit_names = load_credit_names()
    for dex, slug, name, types, role, evolves_to in ROSTER:
        d4 = f"{dex:04d}"
        xml_data, status = fetch(f"{BASE}/{d4}/AnimData.xml")
        if status != 200:
            problems.append(f"{name}: AnimData.xml HTTP {status}")
            continue
        root = ET.fromstring(xml_data)
        anims = {}
        for a in root.iter("Anim"):
            anims[a.findtext("Name")] = a

        entry_anims = {}
        for want in WANTED:
            res = resolve(anims, want)
            if res is None:
                continue
            target_name, el, resolved_from = res
            fw = int(el.findtext("FrameWidth"))
            fh = int(el.findtext("FrameHeight"))
            durations = [int(d.text) for d in el.find("Durations")]
            png_url = f"{BASE}/{d4}/{target_name}-Anim.png"
            head, status = fetch(png_url, rng="0-32")
            if status not in (200, 206):
                problems.append(f"{name}.{want}: {png_url} HTTP {status}")
                continue
            dims = png_dims(head)
            if not dims:
                problems.append(f"{name}.{want}: bad PNG header")
                continue
            w, h = dims
            if h % fh != 0:
                problems.append(f"{name}.{want}: png h {h} not multiple of fh {fh}")
                continue
            nrows = h // fh
            if nrows not in (1, 8):
                problems.append(f"{name}.{want}: rows={nrows} not in (1,8)")
                continue
            anim = {"src": png_url, "frameWidth": fw, "frameHeight": fh,
                    "durations": durations, "rows": nrows}
            if resolved_from:
                anim["resolvedFrom"] = resolved_from
            entry_anims[want] = anim

        if "Walk" not in entry_anims:
            problems.append(f"{name}: no Walk after CopyOf resolution")
            continue

        # credits
        cred, status = fetch(f"{BASE}/{d4}/credits.txt")
        authors = []
        if status == 200:
            for line in cred.decode("utf-8", "replace").splitlines():
                parts = line.split("\t")
                if len(parts) >= 2 and parts[1] and parts[1] != "Name":
                    authors.append(author_name(parts[1], credit_names))
        authors = list(dict.fromkeys(authors)) or ["Unknown"]

        cry_url = f"{CRY}/{dex}.ogg"
        cry_status = head_status(cry_url)
        if cry_status != 200:
            problems.append(f"{name}: cry HTTP {cry_status}")

        shadow = root.findtext("ShadowSize")
        species = {
            "dex": dex,
            "id": slug,
            "name": name,
            "types": types,
            "role": role,
            "evolvesTo": evolves_to,
            "anims": entry_anims,
            "cry": {"ogg": cry_url if cry_status == 200 else None, "m4a": None},
            "credit": {
                "source": f"https://github.com/PMDCollab/SpriteCollab/tree/{SHA}/sprite/{d4}",
                "license": "CC BY-NC 4.0",
                "authors": authors,
            },
        }
        if shadow is not None:
            species["shadowSize"] = int(shadow)
        species_out.append(species)
        print(f"{name:12s} dex {dex:3d} anims {sorted(entry_anims)} "
              f"rows {sorted({a['rows'] for a in entry_anims.values()})} authors {authors[:3]}")

    (OUT / "pokemon_fragment.json").write_text(json.dumps(species_out, indent=2))
    print(f"\nwrote {OUT/'pokemon_fragment.json'}: {len(species_out)} species")
    if problems:
        print("PROBLEMS:")
        for p in problems:
            print("  x", p)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
