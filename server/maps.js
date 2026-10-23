// Every Zombies map from Call of Duty: Black Ops (2010) and Black Ops II (2012).
// rankBy: 'round' ranks by highest round (ties: faster time, then more points);
//         'points' ranks by score (Dead Ops Arcade has no rounds worth chasing).
// Grief-only (Cell Block, Borough) and Turned-only (Diner) locations are left out:
// those modes are team-vs-team, so there is no high round to record.

export const GAMES = {
  bo1: { id: 'bo1', name: 'Black Ops', short: 'BO1', year: 2010 },
  bo2: { id: 'bo2', name: 'Black Ops II', short: 'BO2', year: 2012 },
};

export const MAPS = [
  // ---------------------------------------------------------------- Black Ops
  {
    id: 'kino-der-toten', game: 'bo1', name: 'Kino der Toten', release: 'Base game',
    location: 'Abandoned theater, Berlin, Germany', crew: 'Ultimis',
    wonderWeapon: 'Thundergun', rankBy: 'round', easterEgg: null,
    accent: '#c0392b',
    blurb: 'A crumbling Nazi theater wired for teleportation. Turn on the power, link the teleporter, and keep the Thundergun handy.',
  },
  {
    id: 'five', game: 'bo1', name: '"Five"', release: 'Base game',
    location: 'The Pentagon, Arlington, Virginia', crew: 'JFK, Nixon, McNamara & Castro',
    wonderWeapon: 'Winter\'s Howl', rankBy: 'round', easterEgg: null,
    accent: '#2e86de',
    blurb: 'Four world leaders against the undead in the halls of the Pentagon — with the Pentagon Thief stealing your weapons.',
  },
  {
    id: 'dead-ops-arcade', game: 'bo1', name: 'Dead Ops Arcade', release: 'Base game (unlockable)',
    location: 'Top-down arcade arena', crew: 'Anyone with a twin-stick',
    wonderWeapon: 'Death Machine power-up', rankBy: 'points', easterEgg: null,
    accent: '#27ae60',
    blurb: 'The top-down arcade shooter hidden in the CIA interrogation room. Score is king — collect gems, chickens and fate.',
  },
  {
    id: 'ascension', game: 'bo1', name: 'Ascension', release: 'First Strike DLC',
    location: 'Soviet cosmodrome, Baikonur', crew: 'Ultimis',
    wonderWeapon: 'Gersh Device / Thundergun', rankBy: 'round', easterEgg: 'Ascension Easter Egg',
    accent: '#e67e22',
    blurb: 'Launch rockets, ride the lunar landers and dodge the space monkeys stealing your perks.',
  },
  {
    id: 'call-of-the-dead', game: 'bo1', name: 'Call of the Dead', release: 'Escalation DLC',
    location: 'Siberian shipwreck & lighthouse', crew: 'Romero\'s cast',
    wonderWeapon: 'V-R11 / Scavenger', rankBy: 'round', easterEgg: 'Stand-in / Ensemble Cast',
    accent: '#16a085',
    blurb: 'Sarah Michelle Gellar, Robert Englund, Danny Trejo and Michael Rooker trapped on a frozen film set with George A. Romero.',
  },
  {
    id: 'shangri-la', game: 'bo1', name: 'Shangri-La', release: 'Annihilation DLC',
    location: 'Temple in the Himalayas', crew: 'Ultimis',
    wonderWeapon: '31-79 JGb215 (Baby Gun)', rankBy: 'round', easterEgg: 'Time Travel Will Tell',
    accent: '#d4ac0d',
    blurb: 'A jungle temple full of napalm zombies, shriekers, geysers and minecarts — and Brock and Gary, lost in time.',
  },
  {
    id: 'moon', game: 'bo1', name: 'Moon', release: 'Rezurrection DLC',
    location: 'Griffin Station, the Moon', crew: 'Ultimis',
    wonderWeapon: 'Wave Gun / Q.E.D.', rankBy: 'round', easterEgg: 'Richtofen\'s Grand Scheme',
    accent: '#8e44ad',
    blurb: 'Teleport from Area 51 to Griffin Station. Wear your P.E.S., hack the excavators and watch the Earth burn.',
  },
  {
    id: 'nacht-der-untoten', game: 'bo1', name: 'Nacht der Untoten', release: 'Rezurrection DLC',
    location: 'Abandoned airfield bunker, Germany', crew: 'Ultimis',
    wonderWeapon: 'Ray Gun', rankBy: 'round', easterEgg: null,
    accent: '#7f8c8d',
    blurb: 'Where it all began. No perks, no Pack-a-Punch — just boards, a Mystery Box and a lot of zombies.',
  },
  {
    id: 'verruckt', game: 'bo1', name: 'Verrückt', release: 'Rezurrection DLC',
    location: 'Wittenau Sanatorium, Berlin', crew: 'Ultimis',
    wonderWeapon: 'Ray Gun', rankBy: 'round', easterEgg: null,
    accent: '#a93226',
    blurb: 'An asylum split in two. In co-op the squad starts split across both sides — open the doors and get the power on.',
  },
  {
    id: 'shi-no-numa', game: 'bo1', name: 'Shi No Numa', release: 'Rezurrection DLC',
    location: 'Rising Sun facility, Japanese swamp', crew: 'Ultimis',
    wonderWeapon: 'Wunderwaffe DG-2', rankBy: 'round', easterEgg: null,
    accent: '#1e8449',
    blurb: 'Swamp huts, zipline, Hellhounds and the debut of the Wunderwaffe. Watch the water slow you down.',
  },
  {
    id: 'der-riese', game: 'bo1', name: 'Der Riese', release: 'Rezurrection DLC',
    location: 'Group 935 factory, Breslau', crew: 'Ultimis',
    wonderWeapon: 'Wunderwaffe DG-2', rankBy: 'round', easterEgg: null,
    accent: '#b9770e',
    blurb: 'The birthplace of Pack-a-Punch. Link the teleporters to the mainframe and upgrade your arsenal.',
  },
  // ------------------------------------------------------------- Black Ops II
  {
    id: 'tranzit', game: 'bo2', name: 'TranZit', release: 'Base game',
    location: 'Hanford, Washington — the whole route', crew: 'Victis',
    wonderWeapon: 'Jet Gun', rankBy: 'round', easterEgg: 'Tower of Babble',
    accent: '#5d6d7e',
    blurb: 'Ride the bus through the fog from Bus Depot to Town. Avoid the Denizens, build the turbine and dodge the lava.',
  },
  {
    id: 'bus-depot', game: 'bo2', name: 'Bus Depot', release: 'Base game (Survival)',
    location: 'Green Run bus depot', crew: 'Victis',
    wonderWeapon: 'Ray Gun', rankBy: 'round', easterEgg: null,
    accent: '#839192',
    blurb: 'The smallest survival map in Black Ops II. One room, a few windows, one Mystery Box. Good luck.',
  },
  {
    id: 'town', game: 'bo2', name: 'Town', release: 'Base game (Survival)',
    location: 'Green Run town', crew: 'Victis',
    wonderWeapon: 'Ray Gun Mark II', rankBy: 'round', easterEgg: null,
    accent: '#cb4335',
    blurb: 'The classic BO2 training spot. A lava pit in the middle of the street, Pack-a-Punch on hand and a long way to round 50.',
  },
  {
    id: 'farm', game: 'bo2', name: 'Farm', release: 'Base game (Survival)',
    location: 'Green Run farmhouse', crew: 'Victis',
    wonderWeapon: 'Ray Gun Mark II', rankBy: 'round', easterEgg: null,
    accent: '#a04000',
    blurb: 'A farmhouse, a barn and a cornfield. Tight corners, fog on every side and nowhere to run.',
  },
  {
    id: 'nuketown-zombies', game: 'bo2', name: 'Nuketown Zombies', release: 'Pre-order bonus',
    location: 'Nuketown, Nevada test site', crew: 'CDC & CIA',
    wonderWeapon: 'Ray Gun Mark II', rankBy: 'round', easterEgg: null,
    accent: '#f39c12',
    blurb: 'The famous multiplayer map, mid-nuclear test. Perks fall from the sky and the clock counts down to the missiles.',
  },
  {
    id: 'die-rise', game: 'bo2', name: 'Die Rise', release: 'Revolution DLC',
    location: 'Collapsing skyscrapers, Shanghai', crew: 'Victis',
    wonderWeapon: 'Sliquifier', rankBy: 'round', easterEgg: 'High Maintenance',
    accent: '#c0392b',
    blurb: 'Fight across two tilted towers, ride elevators, dodge jumping jacks and try not to fall off the edge.',
  },
  {
    id: 'mob-of-the-dead', game: 'bo2', name: 'Mob of the Dead', release: 'Uprising DLC',
    location: 'Alcatraz Island, 1933', crew: 'Weasel, Finn, Sal & Billy',
    wonderWeapon: 'Blundergat / Hell\'s Retriever', rankBy: 'round', easterEgg: 'Pop Goes the Weasel',
    accent: '#e74c3c',
    blurb: 'Four mobsters trapped in purgatory on The Rock. Build the plane, escape to the Golden Gate Bridge — and repeat the cycle.',
  },
  {
    id: 'buried', game: 'bo2', name: 'Buried', release: 'Vengeance DLC',
    location: 'Underground Wild West town, Angola', crew: 'Victis',
    wonderWeapon: 'Paralyzer', rankBy: 'round', easterEgg: 'Mined Games',
    accent: '#ca6f1e',
    blurb: 'A ghost town under the earth. Feed Leroy the candy, stay out of the mansion\'s way and build the Turbine to keep the lights on.',
  },
  {
    id: 'origins', game: 'bo2', name: 'Origins', release: 'Apocalypse DLC',
    location: 'Excavation Site 64, northern France, 1918', crew: 'Primis',
    wonderWeapon: 'Elemental Staffs', rankBy: 'round', easterEgg: 'Little Lost Girl',
    accent: '#d68910',
    blurb: 'WWI trenches, mud, giant robots and four elemental staffs. Where the whole story starts again.',
  },
];

// Playable characters per map, for the optional "who did you play as" pick on each squad member.
// Nuketown Zombies (unnamed CIA/CDC soldiers) and Dead Ops Arcade have no named characters.
const ULTIMIS = ['Dempsey', 'Nikolai', 'Takeo', 'Richtofen'];
const CREWS = {
  ultimis: ULTIMIS,
  primis: ULTIMIS,
  five: ['JFK', 'Nixon', 'McNamara', 'Castro'],
  romero: ['Sarah Michelle Gellar', 'Robert Englund', 'Danny Trejo', 'Michael Rooker'],
  victis: ['Stuhlinger', 'Misty', 'Marlton', 'Russman'],
  mob: ['Weasel', 'Finn', 'Sal', 'Billy'],
};
const MAP_CREW = {
  'kino-der-toten': 'ultimis', five: 'five', ascension: 'ultimis', 'call-of-the-dead': 'romero',
  'shangri-la': 'ultimis', moon: 'ultimis', 'nacht-der-untoten': 'ultimis', verruckt: 'ultimis',
  'shi-no-numa': 'ultimis', 'der-riese': 'ultimis', tranzit: 'victis', 'bus-depot': 'victis', town: 'victis',
  farm: 'victis', 'die-rise': 'victis', 'mob-of-the-dead': 'mob', buried: 'victis', origins: 'primis',
};
for (const map of MAPS) map.characters = CREWS[MAP_CREW[map.id]] ?? [];

export const MAP_BY_ID = new Map(MAPS.map((m) => [m.id, m]));

export const PLATFORMS = ['PC', 'PS3', 'Xbox 360', 'Wii / Wii U', 'Xbox One / Series (BC)', 'Other'];

export const PERKS = [
  { id: 'juggernog', name: 'Juggernog', color: '#c0392b' },
  { id: 'speed-cola', name: 'Speed Cola', color: '#27ae60' },
  { id: 'quick-revive', name: 'Quick Revive', color: '#3498db' },
  { id: 'double-tap', name: 'Double Tap', color: '#e67e22' },
  { id: 'stamin-up', name: 'Stamin-Up', color: '#f1c40f' },
  { id: 'phd-flopper', name: 'PhD Flopper', color: '#8e44ad' },
  { id: 'deadshot', name: 'Deadshot Daiquiri', color: '#5d6d7e' },
  { id: 'mule-kick', name: 'Mule Kick', color: '#16a085' },
  { id: 'tombstone', name: 'Tombstone', color: '#566573' },
  { id: 'whos-who', name: 'Who\'s Who', color: '#e84393' },
  { id: 'electric-cherry', name: 'Electric Cherry', color: '#2e86de' },
  { id: 'vulture-aid', name: 'Vulture Aid', color: '#7d6608' },
];
export const PERK_IDS = new Set(PERKS.map((p) => p.id));
