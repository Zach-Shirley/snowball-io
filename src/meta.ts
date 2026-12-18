// Badges (achievements) and the hats they unlock. Pure data, shared by the menu, the HUD and the renderer.

export interface Hat { id: string; name: string }
export const HATS: Hat[] = [
  { id: 'none', name: 'Bare' },
  { id: 'beanie', name: 'Beanie' },
  { id: 'tophat', name: 'Top hat' },
  { id: 'earmuffs', name: 'Earmuffs' },
  { id: 'antlers', name: 'Antlers' },
  { id: 'pompom', name: 'Bobble hat' },
  { id: 'viking', name: 'Horned helm' },
  { id: 'santa', name: 'Red cap' },
  { id: 'propeller', name: 'Propeller' },
  { id: 'icecrown', name: 'Ice crown' },
  { id: 'bucket', name: 'Tin pail' },
  { id: 'chef', name: 'Chef’s hat' },
];

export interface Badge { id: string; name: string; desc: string; hat?: string; icon: string }
export const BADGES: Badge[] = [
  { id: 'push', name: 'First push', desc: 'Knock a snowball into the sea.', hat: 'beanie', icon: '❄' },
  { id: 's200', name: 'Packed', desc: 'Grow to size 200.', icon: '⛄' },
  { id: 'giant', name: 'Giant slayer', desc: 'Knock off a snowball bigger than you.', hat: 'antlers', icon: '🦌' },
  { id: 'crackjump', name: 'Thin ice', desc: 'Be the one a crack chases, and live.', hat: 'earmuffs', icon: '⚡' },
  { id: 'triple', name: 'Snowplough', desc: 'Knock off 3 snowballs within 10 seconds.', hat: 'pompom', icon: '🌨' },
  { id: 's600', name: 'Boulder', desc: 'Grow to size 600.', hat: 'tophat', icon: '🎩' },
  { id: 'bell', name: 'Still standing', desc: 'Be on the ice when a Timed round ends.', icon: '🔔' },
  { id: 'first', name: 'Last floe standing', desc: 'Finish a Timed round as the biggest.', hat: 'santa', icon: '🏆' },
  { id: 'last', name: 'Last one rolling', desc: 'Knock every rival into the sea before the bell (Timed).', icon: '🥇' },
  { id: 'ten', name: 'Avalanche', desc: 'Knock off 10 snowballs in one game.', hat: 'viking', icon: '🏔' },
  { id: 'endless', name: 'Long winter', desc: 'Last 5 minutes in Endless.', hat: 'propeller', icon: '⏳' },
  { id: 'hardcrown', name: 'Ice royalty', desc: 'Be the biggest on Hard.', hat: 'icecrown', icon: '👑' },
  { id: 's1500', name: 'Glacier', desc: 'Grow to size 1,500.', icon: '🧊' },
  { id: 'topple', name: 'Toppled', desc: 'Knock the biggest snowball into the sea.', hat: 'bucket', icon: '🪣' },
  { id: 'comeback', name: 'Comeback', desc: 'In Timed, fall in and still finish in the top 3.', hat: 'chef', icon: '🔁' },
  { id: 'clean', name: 'Sure-footed', desc: 'Finish a Timed round on Normal or Hard without falling in.', icon: '🥾' },
  { id: 'reign', name: 'Long reign', desc: 'Stay the biggest for 60 seconds in a row.', icon: '🏰' },
  { id: 'deep', name: 'Deep winter', desc: 'Last 10 minutes in Endless.', icon: '🌌' },
  { id: 'regular', name: 'Regular', desc: 'Play the Daily on 3 different days.', icon: '📅' },
  { id: 'ram100', name: 'Battering ram', desc: 'Ram 100 times (over all your games).', icon: '🐏' },
];
export const hatIndex = (id: string) => Math.max(0, HATS.findIndex(h => h.id === id));
/** which badge unlocks a hat (undefined for Bare) */
export const unlockOf = (hat: string) => BADGES.find(b => b.hat === hat);
