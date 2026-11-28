// Shared content for the first half of the homepage (hero, reels, tools, content engine, services).
// Copy is taken verbatim from the design. Tile entries are decorative CSS artwork, not real media.

export type Variant = 'pi' | 'ci' | 'bp' | 'ib';
export type Scene = 'hz' | 'ct' | 'dr' | 'tl' | 'th' | 'ba' | 'bx' | 'tm';
export type TileSpec = { v: Variant; s: Scene; cap: string };

/** Number of positioned parts each scene artwork uses (k1..kN). */
export const SCENE_PARTS: Record<Scene, number> = { hz: 4, ct: 4, dr: 4, tl: 5, th: 4, ba: 4, bx: 4, tm: 6 };

const BEFORE: TileSpec = { v: 'pi', s: 'ba', cap: 'Before → after' };
const MISTAKES: TileSpec = { v: 'ci', s: 'th', cap: '3 mistakes to avoid' };
const WATCH: TileSpec = { v: 'bp', s: 'tl', cap: 'Watch this fix' };
const BEHIND: TileSpec = { v: 'ib', s: 'ct', cap: 'Behind the counter' };
const DAY: TileSpec = { v: 'ci', s: 'hz', cap: 'Day in the life' };
const MEET: TileSpec = { v: 'bp', s: 'tm', cap: 'Meet the team' };
const QUESTION: TileSpec = { v: 'ib', s: 'th', cap: 'Q: how long does it take?' };
const START: TileSpec = { v: 'pi', s: 'bx', cap: 'Start to finish' };
const CHANGED: TileSpec = { v: 'ib', s: 'ba', cap: 'This changed everything' };
const OPENING: TileSpec = { v: 'ci', s: 'dr', cap: 'Opening up shop' };
const ASKED: TileSpec = { v: 'pi', s: 'th', cap: 'You asked, we answered' };
const TIP: TileSpec = { v: 'bp', s: 'bx', cap: '60-second tip' };
const FAVORITE: TileSpec = { v: 'ci', s: 'tl', cap: 'Our favorite tool' };
const NEVER: TileSpec = { v: 'pi', s: 'dr', cap: 'What we never skip' };
const ASK_OWNER: TileSpec = { v: 'bp', s: 'ct', cap: 'Ask the owner' };
const MYTH: TileSpec = { v: 'ib', s: 'tm', cap: 'Myth vs. fact' };

/** Six wall columns. Each column is rendered twice in a row so the scroll loops seamlessly. */
export const WALL_COLUMNS: TileSpec[][] = [
  [BEFORE, MISTAKES, WATCH, BEHIND, DAY],
  [MEET, QUESTION, START, CHANGED, OPENING],
  [ASKED, TIP, FAVORITE, NEVER, ASK_OWNER],
  [MYTH, BEFORE, MISTAKES, WATCH, BEHIND],
  [DAY, MEET, QUESTION, START, CHANGED],
  [OPENING, ASKED, TIP, FAVORITE, NEVER],
];

/** Eight placeholder reels for the marquee (rendered twice for a seamless loop). */
export const REEL_TILES: TileSpec[] = [BEFORE, MISTAKES, WATCH, BEHIND, DAY, MEET, START, OPENING];
/** Rotation (degrees) applied to each reel card, cycling through the list. */
export const REEL_TILT: number[] = [-1.5, 1, -0.5, 1.5, -1, 0.5, -1.5, 1];

/** Tiles shown in the content-engine stage (Post / Pick panels). */
export const CE_TILES: TileSpec[] = [BEFORE, DAY, BEHIND, MYTH, WATCH, START];
export const CE_WINNER_INDEX = 4;

export const CE_STEPS = [
  { id: 'post', num: '01', title: 'Post', desc: 'Reels and posts go out on schedule.' },
  { id: 'pick', num: '02', title: 'Pick', desc: 'I find the piece people watched, saved and shared most.' },
  { id: 'push', num: '03', title: 'Push', desc: 'That piece runs as your Meta ad.' },
  { id: 'leads', num: '04', title: 'Leads', desc: 'New leads land in your CRM and get an instant reply.' },
] as const;

export type CeStepId = (typeof CE_STEPS)[number]['id'];

export const CE_GOES_OUT = ['Instagram', 'Facebook', 'TikTok'] as const;

export const CE_LEADS = [
  { av: 'b', w1: '58%', w2: '84%', drop: '0.30s', pop: '0.75s' },
  { av: 'c', w1: '46%', w2: '72%', drop: '0.80s', pop: '1.25s' },
  { av: 'w', w1: '64%', w2: '78%', drop: '1.30s', pop: '1.75s' },
] as const;

export const HERO_TABS = ['content', 'ads', 'crm', 'automation'] as const;
export type HeroTab = (typeof HERO_TABS)[number];

export const TOOLS = [
  'Instagram',
  'Facebook',
  'TikTok',
  'Meta Ads',
  'Google Search Ads',
  'GoHighLevel',
  'HubSpot',
  'n8n',
  'Make',
  'Zapier',
] as const;
