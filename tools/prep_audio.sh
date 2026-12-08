#!/usr/bin/env bash
# Audio: copy .ogg as-is, re-encode high-bitrate sources to 128k mp3 (music) / 96k ogg (sfx).
set -u
RAW=/c/Users/steve/projects/royale-saph/raw-assets/extracted
M=/c/Users/steve/projects/royale-saph/public/assets/audio/music
S=/c/Users/steve/projects/royale-saph/public/assets/audio/sfx
mkdir -p "$M" "$S"

ogg(){ cp "$1" "$2" && echo "ok $(basename "$2")"; }
mp3(){ ffmpeg -y -loglevel error -i "$1" -codec:a libmp3lame -b:a 128k "$2" && echo "ok $(basename "$2")"; }

# ---- MUSIC: 6 boss themes (already .ogg) ----
B="$RAW/alkakrab/Tracks ogg"
declare -A BOSS=(["1. Whispers of the Abyss"]=boss-whispers-of-the-abyss
["2. Shadowforge Convergence"]=boss-shadowforge-convergence
["3. Eclipsed Desolation"]=boss-eclipsed-desolation
["4. Cursed Citadel "]=boss-cursed-citadel
["5. Dread March "]=boss-dread-march
["6. Veil of Eternal Nightfall"]=boss-veil-of-eternal-nightfall)
for k in "${!BOSS[@]}"; do ogg "$B/$k.ogg" "$M/${BOSS[$k]}.ogg"; done

# ---- MUSIC: overworld/action picks from fantasy-rpg pack (mp3 -> 128k) ----
R="$RAW/alkakrab/mp3"
declare -A RPG=(["Action 1"]=battle-theme-1 ["Action 2"]=battle-theme-2 ["Action 3"]=battle-theme-3
["Ambient 1"]=overworld-1 ["Ambient 2"]=overworld-2 ["Ambient 4"]=overworld-night)
for k in "${!RPG[@]}"; do mp3 "$R/$k.mp3" "$M/${RPG[$k]}.mp3"; done

# ---- MUSIC: chiptune picks (already .ogg) ----
T="$RAW/tallbeard"
ogg "$T/Three Red Hearts - Sanctuary.ogg"           "$M/menu-theme.ogg"
ogg "$T/Three Red Hearts - Pixel War 1.ogg"         "$M/battle-chiptune.ogg"
ogg "$T/Three Red Hearts - Rumble at the Gates.ogg" "$M/boss-chiptune.ogg"

# ---- SFX: UI (kenney interface sounds, .ogg) ----
I="$RAW/interface-sounds/Audio"
for n in click_001 confirmation_001 confirmation_002 back_001 error_001 error_002 \
         close_001 open_001 select_001 select_002 toggle_001 scroll_001 bong_001 \
         question_001 drop_001 glass_001 maximize_001 minimize_001; do
  ogg "$I/$n.ogg" "$S/ui-$(echo "$n" | sed 's/_00\([0-9]\)/-\1/;s/_/-/g').ogg"
done

# ---- SFX: combat/movement/pickup (kenney digital audio, .ogg) ----
D="$RAW/digital-audio/Audio"
for n in laser1 laser2 laser3 laser4 laser5 laser6 zap1 zap2 \
         phaseJump1 phaseJump2 phaseJump3 phaserUp1 phaserDown1 \
         powerUp1 powerUp2 powerUp3 powerUp4 powerUp5 powerUp6 \
         pepSound1 pepSound2 pepSound3 spaceTrash1 spaceTrash2 \
         highUp highDown lowThreeTone; do
  ogg "$D/$n.ogg" "$S/$(echo "$n" | sed 's/\([a-z]\)\([0-9]\)$/\1-\2/;s/\([a-z]\)\([A-Z]\)/\1-\2/g' | tr 'A-Z' 'a-z').ogg"
done

echo "music: $(ls $M | wc -l)  sfx: $(ls $S | wc -l)"
du -sh $M $S