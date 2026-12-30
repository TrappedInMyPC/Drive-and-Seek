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

Players reach each other two ways at once: a direct link between browsers when their networks allow it, and otherwise free public relays that pass small messages encrypted with the lobby code.
- If somebody cannot join, both of you open check.html on the site. It shows which connections work.
- Players with a direct link can technically see each other's internet address.
- The relays are shared public services with no guarantees. For a busy game, run your own and list it in net-config.js.
- If you publish a changed version, change APP_ID in net-config.js so different versions do not mix.

Libraries: three.js (MIT), Rapier (Apache 2.0), Trystero (MIT), MQTT.js (MIT). See the licenses folder. Sound credits are in the game under Settings.
