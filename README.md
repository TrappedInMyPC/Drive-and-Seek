# Drive & Seek

Car hide-and-seek for the browser. No accounts, no install, no game server to run.

## Put it online

The game is a plain website, but it must be served over https. Double-clicking index.html will not work.

**GitHub Pages (free, keeps its address)**
1. Make a new public repository and upload everything in this folder, with index.html at the top level.
   GitHub's website takes 100 files at a time, so upload the sounds folder first, then the rest.
2. Open Settings, then Pages. Under "Build and deployment" pick "Deploy from a branch", then the main branch and the root folder.
3. After a minute or two the game is at https://YOUR-NAME.github.io/REPOSITORY/

**itch.io (free, good for sharing games)**
Create a new project, choose HTML as the kind of project, upload the zip and tick "This file will be played in the browser".

**Netlify**
Drag the unzipped folder onto https://app.netlify.com/drop

## Playing together

Create a lobby and press "Copy invite". The link takes friends straight into it. Public lobbies also show in everybody's list.

Players connect directly to each other. Public relays (Nostr) only help them find one another.
- Players' internet addresses are visible to each other, as with any direct connection game.
- Some school, office and mobile networks block direct connections. If that affects your friends, add a TURN server in net-config.js.
- If you publish a changed version, change APP_ID in net-config.js so different versions do not mix.

Libraries: three.js (MIT), Rapier (Apache 2.0), Trystero (MIT). See the licenses folder. Sound credits are in the game under Settings.
