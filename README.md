# Bramble Bots

Arm-powered multiplayer VR tag for Meta Quest 2, 3 and 3S. It runs in the Quest browser as a full VR game.

## Put it online (needed to play with friends)

VR only starts from an `https://` address. Any host that runs Node.js works. With Render's free plan:

1. Put this folder in a new GitHub repository.
2. On render.com choose **New > Blueprint** and pick the repository. `render.yaml` holds the settings.
3. Open the `https://` address Render gives you in the browser on each Quest.

A `Dockerfile` is included for other hosts. Players' cogs and cosmetics are saved in `data/players.json`. Free hosts often wipe files on restart, so set `SAVE_FILE` to a path on a permanent disk to keep them.

## Try it on one Quest over USB

1. Install Node.js 18 or newer, then run `start-windows.bat` or `start-mac-linux.command`.
2. Turn on developer mode on the Quest and connect it by USB with Android platform tools installed.
3. Run `adb reverse tcp:8080 tcp:8080`, then open `http://localhost:8080` in the Quest browser.

## Controls

| Action | Controllers | Bare hands |
|---|---|---|
| Move | Push your hands off the ground, walls and trees | Same |
| Turn | Right stick | Turn your body |
| Use the terminal | Poke it, or point and pull the trigger | Poke it, or point and pinch |
| Open the tablet menu | B or Y (B only for the owner) | Hold thumb and middle finger together |
| Throw sap (Sap Fight) | Hold grip, swing, let go | Make a fist, swing, open |

## Modes

Free Roam, Tag, Rust (infection), Hunt, and Sap Fight (team throwing battle). All but Free Roam need two players.

## Recording video

On a computer, open `https://your-address/?watch=CODE` for a smooth third-person camera. Click to change player.

## Voice

Voice goes directly between headsets. If some players can't hear each other, their network blocks that: set `TURN_URL`, `TURN_USER` and `TURN_PASS` for a TURN relay service.

## Staff

| Rank | Code to set on the host | Name | Hammers | Unban | Every cosmetic, any room's map and mode |
|---|---|---|---|---|---|
| Owner | `OWNER_CODE` | ALAN | Yes | Yes | Yes |
| Co-owner | `CO_OWNER_CODE` | BILLYBOB | Yes | Yes | Yes |
| Admin | `ADMIN_CODE` | Their own | Yes | Yes | No |
| Moderator | `MOD_CODE` | Their own | Yes | No | No |

1. Set the codes you want as environment variables on the host. Each needs 10 or more letters and numbers, and all must be different. Never put them in these files.
2. Each staff member opens `https://your-address/#staff=THEIRCODE` once on their own headset.

Everyone with the same code has that rank. To remove someone, change the code and give the new one to the rest. `OWNER_NAME` and `CO_OWNER_NAME` change the two reserved names.

**Hammers** start switched off. Turn one on in the menu under **Staff**, then swing it at a player. It only works on lower ranks, and switches off when you change rooms. The kick hammer removes a player from that room until the room closes. The ban hammer blocks them from the whole game until someone unbans them.

Bans follow the player's browser on that headset, so clearing browser data gets round one. They are stored in the save file, so keep that on a permanent disk or they are lost when the host restarts.

## Developer menu (owner only)

Press **Y** on the left controller. Point with the right hand and pull the trigger, or poke a button. Scroll with the right stick up and down.

| Mods | Where they work |
|---|---|
| Speed, jumps, low gravity, fly, no clip, player scale, ESP, tracers, distance | Private rooms in Free Roam |
| Funny animations, dances, confetti, sounds | Any room in Free Roam |
| Colours, name, cosmetics, sky, environment, menu settings | Everywhere |

The server checks `OWNER_CODE` and the room before accepting any change that others can see. Cogs can't be collected while movement mods or a changed size are on. Settings are saved on the headset, except movement mods, which always start off.

## Changing things

- Movement feel: `TUNING` in `public/shared/locomotion.js`
- Maps: `public/shared/maps.js`, then run `npm run bake`
- Cosmetics and prices: `public/shared/game.js`; shapes in `public/src/avatar.js`
- Round lengths: `RULES` in `server/room.js`
- Tests: `npm test`

Uses three.js (MIT, licence in `public/vendor`) and ws (MIT).
