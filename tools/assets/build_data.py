#!/usr/bin/env python3
"""Trim Pokémon Showdown data feeds (play.pokemonshowdown.com/data/*.json,
smogon/pokemon-showdown MIT) into public/assets/data/ for the 34-species
roster, and emit evolvesTo entries for the manifest pokemon fragment.

Outputs: public/assets/data/{pokedex,moves,typechart,loot_table}.json
         tools/assets/out/evolutions.json   (dex -> evolvesTo[] for manifest)
"""
import io
import json
import re
from pathlib import Path

BASE = Path(__file__).parent
RAW = BASE / "raw" / "showdown"
OUT = BASE.parent.parent / "public" / "assets" / "data"
FRAG = BASE / "out" / "pokemon_fragment.json"

TYPES = ["Bug", "Dark", "Dragon", "Electric", "Fairy", "Fighting", "Fire",
         "Flying", "Ghost", "Grass", "Ground", "Ice", "Normal", "Poison",
         "Psychic", "Rock", "Steel", "Water"]
ITEM_SLUG = {"Water Stone": "water-stone", "Thunder Stone": "thunder-stone",
             "Fire Stone": "fire-stone", "Linking Cord": "linking-cord"}
# per-species status-move preferences (authentic learnset picks)
STATUS_PREF = ["thunderwave", "sleeppowder", "stunspore", "willowisp",
               "swordsdance", "dragondance", "nastyplot", "agility",
               "leechseed", "roost", "recover", "screech", "leer", "growl",
               "tailwhip", "defensecurl", "harden"]


def load(name):
    return json.load(io.open(RAW / name, encoding="utf8"))


def main():
    pokedex, moves_db, learnsets = load("pokedex.json"), load("moves.json"), load("learnsets.json")
    frag = json.loads((BASE / "out" / "pokemon_fragment.json").read_text())
    roster = {e["dex"]: e["id"] for e in frag}          # dex -> showdown id
    id2dex = {v: k for k, v in roster.items()}

    # ---- pokedex.json (trimmed) ----
    pd_out = {}
    evolutions = {}
    for dex, sid in sorted(roster.items()):
        e = pokedex[sid]
        pd_out[sid] = {
            "num": e["num"], "name": e["name"],
            "types": [t.lower() for t in e["types"]],
            "baseStats": e["baseStats"],
            "abilities": e.get("abilities", {}),
        }
        evo = []
        for target_name in e.get("evos", []):
            tid = target_name.lower().replace(" ", "").replace("-", "")
            tid = target_name.lower().replace("-", "")
            if tid not in id2dex:
                continue
            te = pokedex[tid]
            et, lv, item = te.get("evoType"), te.get("evoLevel"), te.get("evoItem")
            rec = {"dex": id2dex[tid]}
            if et == "useItem" and item in ITEM_SLUG:
                rec["item"] = ITEM_SLUG[item]
            elif et == "trade":
                rec["item"] = "linking-cord"
            elif lv:
                rec["level"] = lv
            else:
                rec["level"] = te.get("evoLevel") or 30
            evo.append(rec)
        evolutions[str(dex)] = evo

    # ---- moves.json (<=4 damaging + 1 status per species) ----
    picked = {}
    for dex, sid in sorted(roster.items()):
        ls = learnsets.get(sid, {}).get("learnset", {})
        stab = set(pd_out[sid]["types"])
        cand = []
        status = None
        for mid, codes in ls.items():
            mv = moves_db.get(mid)
            if not mv:
                continue
            bp = mv.get("basePower") or 0
            lvlup = any(re.match(r"\d+L\d+$", c) for c in codes)
            if bp > 0:
                score = bp + (40 if mv["type"].lower() in stab else 0) + (20 if lvlup else 0)
                cand.append((score, mid))
            elif mv.get("category") == "Status" and status is None:
                for pref in STATUS_PREF:
                    if mid == pref:
                        status = mid
        cand.sort(key=lambda x: -x[0])
        sel, types_seen = [], set()
        for score, mid in cand:                      # diversify types a little
            t = moves_db[mid]["type"]
            if len(sel) < 4 and (t not in types_seen or len(sel) < 2):
                sel.append(mid); types_seen.add(t)
            if len(sel) == 4:
                break
        if status:
            sel.append(status)
        picked[sid] = sel

    mv_out = {}
    for sel in picked.values():
        for mid in sel:
            m = moves_db[mid]
            mv_out[mid] = {"num": m["num"], "name": m["name"], "type": m["type"],
                           "category": m["category"], "basePower": m.get("basePower", 0),
                           "accuracy": m.get("accuracy"), "pp": m["pp"],
                           "priority": m.get("priority", 0)}

    # ---- typechart.json ----
    ts = (RAW / "typechart.ts").read_text()
    tc = {}
    for block in re.finditer(r"(\w+):\s*\{\s*damageTaken:\s*\{(.*?)\}", ts, re.S):
        dname, body = block.group(1), block.group(2)
        if dname.capitalize() not in TYPES:
            continue
        row = {}
        for k, v in re.findall(r"(\w+):\s*(\d+)", body):
            if k in TYPES:
                row[k.lower()] = {0: 1, 1: 2, 2: 0.5, 3: 0}[int(v)]
        tc[dname.lower()] = row

    # ---- loot_table.json ----
    loot = {"tiers": {
        "common":   [{"item": "poke-ball", "weight": 35},
                     {"item": "potion", "weight": 40},
                     {"item": "rare-candy", "weight": 5},
                     {"item": "tm-normal", "weight": 10},
                     {"item": "quick-claw", "weight": 10}],
        "uncommon": [{"item": "great-ball", "weight": 22},
                     {"item": "super-potion", "weight": 24},
                     {"item": "revive", "weight": 10},
                     {"item": "fire-stone", "weight": 7},
                     {"item": "water-stone", "weight": 7},
                     {"item": "thunder-stone", "weight": 7},
                     {"item": "charcoal", "weight": 8},
                     {"item": "mystic-water", "weight": 8},
                     {"item": "tm-fire", "weight": 3},
                     {"item": "tm-water", "weight": 3},
                     {"item": "tm-electric", "weight": 3}],
        "rare":     [{"item": "ultra-ball", "weight": 16},
                     {"item": "master-ball", "weight": 2},
                     {"item": "hyper-potion", "weight": 16},
                     {"item": "full-restore", "weight": 10},
                     {"item": "revive", "weight": 10},
                     {"item": "rare-candy", "weight": 12},
                     {"item": "leftovers", "weight": 8},
                     {"item": "linking-cord", "weight": 6},
                     {"item": "tm-dragon", "weight": 5},
                     {"item": "tm-fire", "weight": 5},
                     {"item": "tm-water", "weight": 5},
                     {"item": "tm-electric", "weight": 5}]}}

    OUT.mkdir(parents=True, exist_ok=True)
    for name, obj in [("pokedex", pd_out), ("moves", mv_out),
                      ("typechart", tc), ("loot_table", loot)]:
        p = OUT / f"{name}.json"
        p.write_text(json.dumps(obj, separators=(",", ":")), encoding="utf8")
        kb = p.stat().st_size / 1024
        assert kb <= 100, f"{name} too big: {kb:.0f}KB"
        print(f"{name}.json {kb:.1f}KB")
    (BASE / "out" / "evolutions.json").write_text(json.dumps(evolutions, indent=1))
    species_moves = {sid: v for sid, v in picked.items()}
    (BASE / "out" / "species_moves.json").write_text(json.dumps(species_moves, indent=1))
    print("pokemon moveset sample pikachu:", picked.get("pikachu"))
    print("evolutions sample:", {k: evolutions[k] for k in ("25", "64", "75", "133")})


if __name__ == "__main__":
    main()
