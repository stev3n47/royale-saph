#!/usr/bin/env bash
# Downloads all raw assets into raw-assets/. Re-runnable; skips files that exist.
set -u
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RAW="$ROOT/raw-assets"
CK="$RAW/.cookies"
mkdir -p "$RAW" "$CK"
MANUAL=()
note_manual(){ MANUAL+=("$1 -> $2"); echo "  [manual-needed] $1"; }

get(){ # url out
  [ -s "$2" ] && { echo "  skip $(basename "$2")"; return 0; }
  curl -sfL -A "$UA" --retry 2 -o "$2" "$1" && echo "  ok   $(basename "$2") ($(du -h "$2" | cut -f1))" || { echo "  FAIL $1"; return 1; }
}

# ---------- KENNEY ----------
kenney(){ # slug  outdir
  local slug="$1" out="$RAW/$2"; mkdir -p "$out"
  local page="/tmp/kenney_$slug.html"
  curl -sf -A "$UA" "https://kenney.nl/assets/$slug" -o "$page" || { note_manual "kenney.nl/assets/$slug" "$2"; return; }
  local id=$(grep -o "data-download-id='[^']*'" "$page" | head -1 | sed "s/data-download-id='//;s/'//")
  [ -z "$id" ] && { note_manual "kenney.nl/assets/$slug (no download-id)" "$2"; return; }
  local url=$(curl -sf -A "$UA" -H "Referer: https://kenney.nl/assets/$slug" "https://kenney.nl/download-link/$id" | grep -o '"url":"[^"]*' | sed 's/.*"url":"//;s/\\\//\//g')
  [ -z "$url" ] && { note_manual "kenney.nl/assets/$slug (no signed url)" "$2"; return; }
  get "$url" "$out/kenney-$slug.zip" || note_manual "kenney.nl/assets/$slug" "$2"
}

# ---------- ITCH.IO ----------
itch(){ # user/slug  outdir
  local gs="$1" out="$RAW/$2"; mkdir -p "$out"
  local base="https://$gs" jar="$CK/$(echo "$gs" | tr '/.' '__').txt"
  local page="/tmp/itch_$(echo "$gs"|tr '/' '_').html" dlpage="/tmp/itchdl_$(echo "$gs"|tr '/' '_').html"
  rm -f "$jar"
  curl -sf -c "$jar" -A "$UA" "$base" -o "$page" || { note_manual "$base" "$2"; return; }
  local csrf=$(grep -o 'csrf_token" value="[^"]*' "$page" | head -1 | sed 's/.*value="//')
  [ -z "$csrf" ] && { note_manual "$base (no csrf)" "$2"; return; }
  local resp=$(curl -sf -b "$jar" -A "$UA" -X POST -H "Referer: $base" --data-urlencode "csrf_token=$csrf" "$base/download_url")
  local dlurl=$(echo "$resp" | grep -o '"url":"[^"]*' | sed 's/.*"url":"//;s/\\\//\//g')
  [ -z "$dlurl" ] && { note_manual "$base (no download url)" "$2"; return; }
  curl -sf -b "$jar" -A "$UA" "$dlurl" -o "$dlpage" || { note_manual "$dlurl" "$2"; return; }
  local csrf2=$(grep -o 'csrf_token" value="[^"]*' "$dlpage" | head -1 | sed 's/.*value="//')
  local n=0
  for uid in $(grep -o 'data-upload_id="[0-9]*"' "$dlpage" | sed 's/[^0-9]//g' | sort -u); do
    n=$((n+1))
    local fresp=$(curl -sf -b "$jar" -A "$UA" -X POST -H "Referer: $base/download" -H "X-Requested-With: XMLHttpRequest" --data-urlencode "csrf_token=$csrf2" "$base/file/$uid")
    local furl=$(echo "$fresp" | grep -o '"url":"[^"]*' | sed 's/.*"url":"//;s/\\\//\//g')
    [ -z "$furl" ] && { echo "  ! upload $uid no url"; continue; }
    local fname="$(echo "$gs" | tr '/' '-')-$n"
    # guess extension via content-disposition probe
    local cd=$(curl -sfI -A "$UA" -o /dev/null -w '%{header_json}' "$furl" | grep -o '"content-disposition":\[[^]]*\]' | grep -o 'filename="[^"]*' | sed 's/filename="//' | head -1)
    [ -n "$cd" ] && fname="$cd" || fname="$fname.zip"
    get "$furl" "$out/$fname"
  done
  [ "$n" -eq 0 ] && note_manual "$base (0 uploads found)" "$2"
}

# ---------- GITHUB (KayKit) ----------
ghrepo(){ # repo  outdir
  mkdir -p "$RAW/$2"
  get "https://codeload.github.com/KayKit-Game-Assets/$1/zip/refs/heads/main" "$RAW/$2/$1.zip" || note_manual "github.com/KayKit-Game-Assets/$1" "$2"
}

echo "=== KENNEY ==="
kenney nature-kit          kenney-nature
kenney fantasy-town-kit    kenney-fantasy-town
kenney interface-sounds    kenney-interface-sounds
kenney digital-audio       kenney-digital-audio

echo "=== ITCH.IO ==="
itch kaylousberg.itch.io/kaykit-forest                       kaykit-forest
itch kaylousberg.itch.io/resource-bits                       kaykit-resource-bits
itch kaylousberg.itch.io/kaykit-character-animations         kaykit-character-animations
itch quaternius.itch.io/stylized-nature-megakit              quaternius-stylized-nature
itch quaternius.itch.io/150-lowpoly-nature-models            quaternius-150-nature
itch alkakrab.itch.io/fantasy-rpg-soundtrack-music           audio-fantasy-rpg
itch alkakrab.itch.io/free-6-dark-fantasy-boss-battle-tracks audio-dark-boss
itch tallbeard.itch.io/three-red-hearts-prepare-to-dev       audio-three-red-hearts
itch icemaan.itch.io/pixel-vfx-essentials                    vfx-picel-essentials

echo "=== GITHUB KayKit ==="
ghrepo KayKit-Character-Pack-Adventures-1.0 kaykit-adventurers
ghrepo KayKit-Dungeon-Remastered-1.0        kaykit-dungeon

echo "=== DONE ==="
if [ ${#MANUAL[@]} -gt 0 ]; then
  echo "Manual downloads needed:"
  printf '  %s\n' "${MANUAL[@]}"
fi
