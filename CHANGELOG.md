# Unreleased

## shallot client foundation

- Added `client/`, a TypeScript shallot + Svelte client that reads the original
  Dark Ages `.dat` archives directly and renders the isometric map with shared
  palette atlases and two material draws.
- Added the unified sprite path: one R8 atlas and one material for players,
  creatures and items, with a demo paper doll, animated creatures and an item.
- Added the HEA darkness composite with ambient fallback for baked map lighting.
- Added animated EFA/EPF effects on a shared RGBA effect atlas.
- Added a live minimap rendered by a second shallot camera on its own canvas.
- Added the login/session path: WebSocket↔TCP dev relay, Dark Ages packet
  cipher and MD5 authenticator (verified against Rust golden vectors), login
  handshake and session-driven player/creature/item spawning.
- See `SHALLOT_MIGRATION.md` for the phased rewrite plan and
  `client/HANDOFF.md` for current state and gaps.

## NPC dialog rich text

NPC dialog text and menu options now support the same `{=c` colour codes as chat messages and profiles, and render bold (options bold+italic) by default.

## Escape closes windows

- Pressing Escape closes open windows one by one; with nothing open it opens the game menu.
- Modals stack above panels, dim the game behind them, and close when you click outside.

## Character creation

Characters can be created now with an interface that's close to the official client.

## More player rendering fixes

- Creature form displays the creature now, the animations aren't perfect but it's fine for now
- Invisibility is handled properly now
- Fix wrong palette for some armor

## Player idle animations

- Player idle animations are now visible on characters showing off their flashy accessories and weapons and stuff

## Make "X-ray" off similar to official

When xray is off it now acts similar to the official client. Also turned off x-ray by default.

# Version 0.1.8 (2026-05-12)

## Boards / Posts

Posts are now viewable with a much more modern interface with a list of posts on the left and their content on the right.

## Lots of player related visual issues fixed

Thanks b0b for the detailed feedback. Players should look a lot more correct now.

# Version 0.1.7 (2026-05-05)

## Message formatting

Messages and profiles now correctly show any colours inside of the color blocks (`{=bred` shows 'red' in red colour). As a bonus _italic_ text (use single `*` or `_`) and **bold** (use double `*` or `__`) formatting has been added.

## Group support (thanks @Jinori)

Full group support added! Groups can be requested, requests can be accepted/declined, members can be kicked, etc etc.

## More action bar hotkeys (and emotes)

More rows of hotkeys can be assigned to the action bar. By default the action bar will now have 3 rows of emotes in these slots with the keys bound to Ctrl, Alt and Ctrl+Alt.

Basically this adds the emote hotkeys from the official client, but those slots in the action bar can be set to something else instead if you'd rather.

## Social status changing (thanks @wren11)

You can change your status to 'Lone Hunter', 'Need Help' and the rest through a dropdown on your profile.

## Other

- Auto attack toggle by pressing 'T' - thanks @joshuaess
- Turning reconciliation to fix turn desync, just like for walking
