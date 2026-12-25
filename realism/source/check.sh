#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
node_modules/.bin/tsc --checkJs --allowJs --noEmit --target es2022 --lib es2022,dom,dom.iterable \
  --module esnext --moduleResolution bundler --skipLibCheck --noUnusedLocals --noUnusedParameters --allowUnreachableCode false realism/source/viewer.mjs
for file in realism/source/*.mjs; do node --check "$file"; done
node realism/source/check_audio.mjs
node realism/source/check_rounds.mjs
node realism/source/check_input.mjs
node realism/source/check_mobile.mjs
node realism/source/check_action.mjs
node realism/source/check_showcase.mjs
node realism/source/check_cast.mjs Red Indigo Champion BlueChampion
node realism/source/check_contacts.mjs
node realism/source/check_spray.mjs
node realism/source/check_crowd.mjs realism/assets/Crowd.glb
node realism/source/verify_assets.mjs realism/assets/{Red,Indigo,Champion,BlueChampion,CrimsonDance,EmeraldDance,Landscape,Pavilion}.glb
