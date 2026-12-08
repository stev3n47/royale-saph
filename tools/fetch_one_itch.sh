#!/usr/bin/env bash
# itch "user/slug" outdir
set -u
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0"
GS="$1"; OUT="$2"; mkdir -p "$OUT"
BASE="https://$GS"; JAR="/tmp/ck_$(echo "$GS"|tr '/.' '__').txt"; rm -f "$JAR"
P=/tmp/itch_p.html; D=/tmp/itch_d.html
curl -sf -c "$JAR" -A "$UA" "$BASE" -o "$P" || { echo "page fail"; exit 1; }
CSRF=$(grep -o 'csrf_token" value="[^"]*' "$P" | head -1 | sed 's/.*value="//')
DL=$(curl -sf -b "$JAR" -A "$UA" -X POST -H "Referer: $BASE" --data-urlencode "csrf_token=$CSRF" "$BASE/download_url" | sed 's/.*"url":"//;s/"}.*//;s/\\\//\//g')
echo "dl url: $DL"
curl -sf -b "$JAR" -A "$UA" "$DL" -o "$D" || { echo "dlpage fail"; exit 1; }
CSRF2=$(grep -o 'csrf_token" value="[^"]*' "$D" | head -1 | sed 's/.*value="//')
n=0
for uid in $(grep -o 'data-upload_id="[0-9]*"' "$D" | sed 's/[^0-9]//g' | sort -u); do
  n=$((n+1))
  FURL=$(curl -sf -b "$JAR" -A "$UA" -X POST -H "Referer: $BASE/download" -H "X-Requested-With: XMLHttpRequest" --data-urlencode "csrf_token=$CSRF2" "$BASE/file/$uid" | sed 's/.*"url":"//;s/".*//;s/\\\//\//g')
  [ -z "$FURL" ] && { echo "no url for $uid"; continue; }
  curl -sfL -A "$UA" -o "$OUT/$(echo "$GS"|tr '/' '-')-$n.bin" "$FURL" && echo "ok $OUT upload $n"
done
ls -la "$OUT"