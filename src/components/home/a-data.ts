// Shared content for the first half of the homepage (hero, reels, tools, content engine, services).
// Copy is taken verbatim from the design. Tile entries are decorative artwork: CSS scenes, or
// licensed stock photos in public/media/reels when `img` is set (built by scripts/build-reel-media.mjs).

export type Variant = 'pi' | 'ci' | 'bp' | 'ib';
export type Scene = 'hz' | 'ct' | 'dr' | 'tl' | 'th' | 'ba' | 'bx' | 'tm';
export type TileSpec = { v: Variant; s: Scene; cap: string; img?: string; imgLg?: string };

/** Number of positioned parts each scene artwork uses (k1..kN). */
export const SCENE_PARTS: Record<Scene, number> = { hz: 4, ct: 4, dr: 4, tl: 5, th: 4, ba: 4, bx: 4, tm: 6 };

const BEFORE: TileSpec = { v: 'pi', s: 'ba', cap: 'Before → after', img: '/media/reels/before.webp', imgLg: '/media/reels/lg/before.webp' };
const MISTAKES: TileSpec = { v: 'ci', s: 'th', cap: '3 mistakes to avoid', img: '/media/reels/mistakes.webp', imgLg: '/media/reels/lg/mistakes.webp' };
const WATCH: TileSpec = { v: 'bp', s: 'tl', cap: 'Watch this fix', img: '/media/reels/watch.webp', imgLg: '/media/reels/lg/watch.webp' };
const BEHIND: TileSpec = { v: 'ib', s: 'ct', cap: 'Behind the counter', img: '/media/reels/behind.webp', imgLg: '/media/reels/lg/behind.webp' };
const DAY: TileSpec = { v: 'ci', s: 'hz', cap: 'Day in the life', img: '/media/reels/day.webp', imgLg: '/media/reels/lg/day.webp' };
const MEET: TileSpec = { v: 'bp', s: 'tm', cap: 'Meet the team', img: '/media/reels/meet.webp', imgLg: '/media/reels/lg/meet.webp' };
const QUESTION: TileSpec = { v: 'ib', s: 'th', cap: 'Q: how long does it take?', img: '/media/reels/question.webp' };
const START: TileSpec = { v: 'pi', s: 'bx', cap: 'Start to finish', img: '/media/reels/start.webp', imgLg: '/media/reels/lg/start.webp' };
const CHANGED: TileSpec = { v: 'ib', s: 'ba', cap: 'This changed everything', img: '/media/reels/changed.webp' };
const OPENING: TileSpec = { v: 'ci', s: 'dr', cap: 'Opening up shop', img: '/media/reels/opening.webp', imgLg: '/media/reels/lg/opening.webp' };
const ASKED: TileSpec = { v: 'pi', s: 'th', cap: 'You asked, we answered', img: '/media/reels/asked.webp' };
const TIP: TileSpec = { v: 'bp', s: 'bx', cap: '60-second tip', img: '/media/reels/tip.webp' };
const FAVORITE: TileSpec = { v: 'ci', s: 'tl', cap: 'Our favorite tool', img: '/media/reels/favorite.webp' };
const NEVER: TileSpec = { v: 'pi', s: 'dr', cap: 'What we never skip', img: '/media/reels/never.webp' };
const ASK_OWNER: TileSpec = { v: 'bp', s: 'ct', cap: 'Ask the owner', img: '/media/reels/ask-owner.webp' };
const MYTH: TileSpec = { v: 'ib', s: 'tm', cap: 'Myth vs. fact', img: '/media/reels/myth.webp' };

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
export const CE_TILES: TileSpec[] = [BEFORE, DAY, BEHIND, MYTH, MEET, START];
export const CE_WINNER_INDEX = 4;

export const CE_STEPS = [
  { id: 'post', num: '01', title: 'Post', desc: 'Reels and posts go out on schedule.' },
  { id: 'pick', num: '02', title: 'Pick', desc: 'We find the piece people watched, saved and shared most.' },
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
