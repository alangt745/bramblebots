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
| Open the tablet menu | B or Y | Hold thumb and middle finger together |
| Throw sap (Sap Fight) | Hold grip, swing, let go | Make a fist, swing, open |

## Modes

Free Roam, Tag, Rust (infection), Hunt, and Sap Fight (team throwing battle). All but Free Roam need two players.

## Recording video

On a computer, open `https://your-address/?watch=CODE` for a smooth third-person camera. Click to change player.

## Voice

Voice goes directly between headsets. If some players can't hear each other, their network blocks that: set `TURN_URL`, `TURN_USER` and `TURN_PASS` for a TURN relay service.

## Changing things

- Movement feel: `TUNING` in `public/shared/locomotion.js`
- Maps: `public/shared/maps.js`, then run `npm run bake`
- Cosmetics and prices: `public/shared/game.js`; shapes in `public/src/avatar.js`
- Round lengths: `RULES` in `server/room.js`
- Tests: `npm test`

Uses three.js (MIT, licence in `public/vendor`) and ws (MIT).
