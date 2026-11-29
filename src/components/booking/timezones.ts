import { useCallback, useEffect, useState } from 'react';

/** Used when the visitor's own zone cannot be used (unknown, UTC or Etc/*). Most visitors are in the USA. */
export const FALLBACK_TIME_ZONE = 'America/New_York';
export const TZ_STORAGE_KEY = 'ttl_booking_tz';
export const HOUR12_STORAGE_KEY = 'ttl_booking_hour12';

/** Used only where Intl.supportedValuesOf is missing. Deliberately excludes the owner's zone. */
const FALLBACK_ZONES = [
  'America/Sao_Paulo',
  'America/Mexico_City',
  'America/Bogota',
  'America/Lima',
  'America/Argentina/Buenos_Aires',
  'America/Santiago',
  'America/Halifax',
  'America/St_Johns',
  'America/Toronto',
  'America/Vancouver',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Lisbon',
  'Europe/Madrid',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Rome',
  'Europe/Zurich',
  'Europe/Stockholm',
  'Europe/Athens',
  'Europe/Helsinki',
  'Europe/Kyiv',
  'Europe/Istanbul',
  'Europe/Moscow',
  'Africa/Cairo',
  'Africa/Lagos',
  'Africa/Johannesburg',
  'Africa/Nairobi',
  'Africa/Casablanca',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Asia/Tehran',
  'Asia/Kolkata',
  'Asia/Dhaka',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Manila',
  'Asia/Jakarta',
  'Asia/Kathmandu',
  'Australia/Perth',
  'Australia/Adelaide',
  'Australia/Sydney',
  'Australia/Brisbane',
  'Pacific/Auckland',
  'Pacific/Fiji',
];

type UsGroupId = 'eastern' | 'central' | 'mountain' | 'arizona' | 'pacific' | 'alaska' | 'hawaii';

/** The seven US / Canada rows, in display order. `canonical` is the zone used when nothing else maps to the row. */
const US_GROUPS: { id: UsGroupId; label: string; canonical: string }[] = [
  { id: 'eastern', label: 'Eastern Time - US & Canada', canonical: 'America/New_York' },
  { id: 'central', label: 'Central Time - US & Canada', canonical: 'America/Chicago' },
  { id: 'mountain', label: 'Mountain Time - US & Canada', canonical: 'America/Denver' },
  { id: 'arizona', label: 'Arizona', canonical: 'America/Phoenix' },
  { id: 'pacific', label: 'Pacific Time - US & Canada', canonical: 'America/Los_Angeles' },
  { id: 'alaska', label: 'Alaska Time', canonical: 'America/Anchorage' },
  { id: 'hawaii', label: 'Hawaii Time', canonical: 'Pacific/Honolulu' },
];

/** IANA aliases and sibling zones that share a US label group. */
const US_ZONE_GROUP: Record<string, UsGroupId> = {
  'America/New_York': 'eastern',
  'America/Detroit': 'eastern',
  'America/Toronto': 'eastern',
  'America/Montreal': 'eastern',
  'America/Nassau': 'eastern',
  'America/Iqaluit': 'eastern',
  'America/Indiana/Indianapolis': 'eastern',
  'America/Indiana/Marengo': 'eastern',
  'America/Indiana/Petersburg': 'eastern',
  'America/Indiana/Vevay': 'eastern',
  'America/Indiana/Vincennes': 'eastern',
  'America/Indiana/Winamac': 'eastern',
  'America/Kentucky/Louisville': 'eastern',
  'America/Kentucky/Monticello': 'eastern',
  'US/Eastern': 'eastern',
  'America/Chicago': 'central',
  'America/Winnipeg': 'central',
  'America/Menominee': 'central',
  'America/Indiana/Knox': 'central',
  'America/Indiana/Tell_City': 'central',
  'America/North_Dakota/Beulah': 'central',
  'America/North_Dakota/Center': 'central',
  'America/North_Dakota/New_Salem': 'central',
  'US/Central': 'central',
  'America/Denver': 'mountain',
  'America/Boise': 'mountain',
  'America/Edmonton': 'mountain',
  'America/Shiprock': 'mountain',
  'America/Cambridge_Bay': 'mountain',
  'US/Mountain': 'mountain',
  'America/Phoenix': 'arizona',
  'US/Arizona': 'arizona',
  'America/Los_Angeles': 'pacific',
  'America/Vancouver': 'pacific',
  'America/Tijuana': 'pacific',
  'US/Pacific': 'pacific',
  'America/Anchorage': 'alaska',
  'America/Juneau': 'alaska',
  'America/Sitka': 'alaska',
  'America/Nome': 'alaska',
  'America/Yakutat': 'alaska',
  'America/Metlakatla': 'alaska',
  'US/Alaska': 'alaska',
  'Pacific/Honolulu': 'hawaii',
  'US/Hawaii': 'hawaii',
};

const REGION_BY_PREFIX: Record<string, string> = {
  America: 'America',
  Europe: 'Europe',
  Atlantic: 'Europe',
  Arctic: 'Europe',
  Asia: 'Asia',
  Indian: 'Asia',
  Africa: 'Africa',
  Australia: 'Australia & Pacific',
  Pacific: 'Australia & Pacific',
  Antarctica: 'Australia & Pacific',
};

const NON_US_GROUP_ORDER = ['America', 'Europe', 'Asia', 'Africa', 'Australia & Pacific'];

/** Names that the Intl generic name gets wrong for how visitors know the place. */
const NAME_OVERRIDES: Record<string, string> = {
  'Europe/London': 'London',
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options);
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', options);
    formatters.set(key, found);
  }
  return found;
}

/** Narrow no-break spaces (ICU uses one before am/pm) become plain spaces so text is predictable. */
function plainSpaces(text: string): string {
  return text.replace(/[  ]/g, ' ');
}

/** True when Intl accepts the IANA id. Never throws. */
export function isValidTimeZone(zone: string): boolean {
  if (!zone) return false;
  try {
    return Boolean(new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone);
  } catch {
    return false;
  }
}

/** The visitor's IANA zone, or the fallback when it is missing, UTC, an Etc/* zone or unknown. Client only. */
export function detectVisitorZone(): string {
  let raw = '';
  try {
    raw = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    raw = '';
  }
  if (!raw || raw === 'UTC' || raw.startsWith('Etc/') || !isValidTimeZone(raw)) return FALLBACK_TIME_ZONE;
  return raw;
}

function usGroupOf(zone: string): { id: UsGroupId; label: string; canonical: string } | undefined {
  const id = US_ZONE_GROUP[zone];
  return US_GROUPS.find((g) => g.id === id);
}

function regionOf(zone: string): string | undefined {
  const prefix = zone.split('/')[0];
  return REGION_BY_PREFIX[prefix];
}

const displayNames = new Map<string, string>();

/** The city part of an IANA id: "America/Port_of_Spain" -> "Port of Spain". */
function cityOf(zone: string): string {
  return (zone.split('/').pop() ?? zone).replace(/_/g, ' ');
}

/** Generic names that collide with a US row. A non-US zone using one of these gets its city appended. */
const US_SHORT_NAMES = ['Eastern Time', 'Central Time', 'Mountain Time', 'Pacific Time', 'Alaska Time', 'Hawaii Time', 'Arizona'];

/** Calendly-style name without the time: "Eastern Time - US & Canada", "Central European Time", "Tokyo". */
export function zoneDisplayName(zone: string): string {
  const cached = displayNames.get(zone);
  if (cached) return cached;
  let name = usGroupOf(zone)?.label ?? NAME_OVERRIDES[zone] ?? '';
  if (!name && zone === 'UTC') name = 'Coordinated Universal Time';
  if (!name) {
    try {
      const generic = formatter({ timeZone: zone, timeZoneName: 'longGeneric' })
        .formatToParts(new Date())
        .find((p) => p.type === 'timeZoneName')?.value;
      // Zones with no generic name come back as "GMT+3" style text. Those read better as the city.
      if (generic && !/^GMT/.test(generic)) name = generic;
    } catch {
      name = '';
    }
  }
  if (!name) name = cityOf(zone);
  else if (!usGroupOf(zone) && US_SHORT_NAMES.some((s) => name === s || name.startsWith(`${s} `))) {
    // "Central Time" for America/Regina would read as the US row. Name the city instead.
    name = `${name} - ${cityOf(zone)}`;
  }
  displayNames.set(zone, name);
  return name;
}

/** "2:15 PM" or "14:15" for the zone at the given instant. */
export function clockText(at: Date, zone: string, hour12: boolean): string {
  return plainSpaces(
    formatter({ timeZone: zone, hour: 'numeric', minute: '2-digit', hourCycle: hour12 ? 'h12' : 'h23' }).format(at),
  );
}

/** UTC offset in minutes for the zone at the given instant. Used for sorting only. */
function offsetMinutes(zone: string, at: Date): number {
  const parts = formatter({
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  const actual = Math.floor(at.getTime() / 1000) * 1000;
  return Math.round((asUtc - actual) / 60000);
}

let zoneListCache: string[] | null = null;

/** Every IANA zone the browser knows, or the curated fallback. */
function listZones(): string[] {
  if (zoneListCache) return zoneListCache;
  let list: string[] = [];
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    if (typeof supported === 'function') list = supported.call(Intl, 'timeZone');
  } catch {
    list = [];
  }
  if (list.length === 0) list = FALLBACK_ZONES;
  zoneListCache = Array.from(new Set(list));
  return zoneListCache;
}

export type ZoneOption = { value: string; label: string };
export type ZoneGroup = { label: string; options: ZoneOption[] };

const US_SECTION = 'US / Canada';
const UTC_SECTION = 'UTC';

type Entry = { section: string; us: boolean; canonical: boolean; value: string; base: string; offset: number };

function countBy<T>(items: T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

/**
 * Grouped options for the time zone select. Labels carry the current local time.
 * `selected` (the zone in use) and `detected` (the visitor's zone) are always present.
 */
export function buildZoneGroups(opts: { detected: string; selected: string; now: Date; hour12: boolean }): ZoneGroup[] {
  const { detected, selected, now, hour12 } = opts;
  const extras = [selected, detected].filter((z, i, all) => z && all.indexOf(z) === i && isValidTimeZone(z));

  // US / Canada. An alias the visitor has (for example America/Detroit) takes its group's row, so the select value matches.
  const usRows: { id: UsGroupId; value: string }[] = US_GROUPS.map((g) => ({ id: g.id, value: g.canonical }));
  for (const zone of extras) {
    const group = usGroupOf(zone);
    if (!group || usRows.some((r) => r.value === zone)) continue;
    // A canonical row is only replaced when no other visible zone (the saved choice, say) still needs it.
    const idx = usRows.findIndex((r) => r.id === group.id && r.value === group.canonical);
    if (idx >= 0 && !extras.includes(group.canonical)) usRows[idx] = { id: group.id, value: zone };
    else usRows.push({ id: group.id, value: zone });
  }
  const perGroup = new Map<UsGroupId, number>();
  for (const row of usRows) perGroup.set(row.id, (perGroup.get(row.id) ?? 0) + 1);

  const entries: Entry[] = [];
  for (const group of US_GROUPS) {
    for (const row of usRows) {
      if (row.id !== group.id) continue;
      const canonical = row.value === group.canonical;
      // Two rows in one US group (saved America/Toronto next to detected America/New_York): the extra one gets its city.
      const crowded = (perGroup.get(group.id) ?? 0) > 1 && !canonical;
      entries.push({
        section: US_SECTION,
        us: true,
        canonical,
        value: row.value,
        base: crowded ? `${group.label} - ${cityOf(row.value)}` : group.label,
        offset: 0,
      });
    }
  }

  // Everything else, bucketed by region.
  const pool = new Set<string>(listZones());
  for (const zone of extras) pool.add(zone);
  for (const zone of pool) {
    if (zone === 'UTC' || usGroupOf(zone)) continue;
    if (!extras.includes(zone) && zone.startsWith('Etc/')) continue;
    entries.push({
      section: regionOf(zone) ?? 'Australia & Pacific',
      us: false,
      canonical: false,
      value: zone,
      base: zoneDisplayName(zone),
      offset: offsetMinutes(zone, now),
    });
  }
  entries.push({ section: UTC_SECTION, us: false, canonical: false, value: 'UTC', base: 'Coordinated Universal Time', offset: 0 });

  // Identical names for different zones (several "Greenwich Mean Time" zones, say) get the city. US canonical rows keep plain names.
  const baseCount = countBy(entries, (e) => e.base);
  for (const e of entries) {
    const city = cityOf(e.value);
    if ((baseCount.get(e.base) ?? 0) > 1 && !(e.us && e.canonical) && !e.base.endsWith(` - ${city}`)) e.base = `${e.base} - ${city}`;
  }
  // Last resort so no two option labels are identical: append the IANA id.
  const labelOf = (e: Entry) => `${e.base} (${clockText(now, e.value, hour12)})`;
  const labelCount = countBy(entries, labelOf);
  for (const e of entries) if ((labelCount.get(labelOf(e)) ?? 0) > 1) e.base = `${e.base} - ${e.value}`;

  const toOption = (e: Entry): ZoneOption => ({ value: e.value, label: labelOf(e) });
  const sortedRegion = (region: string) =>
    entries
      .filter((e) => e.section === region)
      .sort((a, b) => a.offset - b.offset || labelOf(a).localeCompare(labelOf(b)));

  const groups: ZoneGroup[] = [{ label: 'US / Canada', options: entries.filter((e) => e.section === US_SECTION).map(toOption) }];
  for (const region of NON_US_GROUP_ORDER) {
    const list = sortedRegion(region);
    if (list.length > 0) groups.push({ label: region, options: list.map(toOption) });
  }
  groups.push({ label: 'UTC', options: entries.filter((e) => e.section === UTC_SECTION).map(toOption) });
  return groups;
}

/** Saved manual choice, validated with Intl. Null when missing, blocked or invalid. */
export function readStoredZone(): string | null {
  try {
    const stored = localStorage.getItem(TZ_STORAGE_KEY);
    return stored && isValidTimeZone(stored) ? stored : null;
  } catch {
    return null;
  }
}

function storeZone(zone: string): void {
  try {
    localStorage.setItem(TZ_STORAGE_KEY, zone);
  } catch {
    // Storage can be blocked. The choice still applies for this page view.
  }
}

export function readStoredHour12(): boolean | null {
  try {
    const stored = localStorage.getItem(HOUR12_STORAGE_KEY);
    if (stored === '12') return true;
    if (stored === '24') return false;
    return null;
  } catch {
    return null;
  }
}

function storeHour12(hour12: boolean): void {
  try {
    localStorage.setItem(HOUR12_STORAGE_KEY, hour12 ? '12' : '24');
  } catch {
    // Storage can be blocked. The choice still applies for this page view.
  }
}

/**
 * Display zone and clock format for the booking pages. Both start from the visitor's detected zone and
 * saved choices, and are read after mount only so the prerendered markup matches the first client render.
 */
export function useVisitorPrefs() {
  const [detectedZone, setDetectedZone] = useState('');
  const [zone, setZoneState] = useState('');
  const [hour12, setHour12State] = useState(true);

  useEffect(() => {
    const detected = detectVisitorZone();
    setDetectedZone(detected);
    setZoneState(readStoredZone() ?? detected);
    setHour12State(readStoredHour12() ?? true);
  }, []);

  const changeZone = useCallback((next: string) => {
    if (!isValidTimeZone(next)) return;
    storeZone(next);
    setZoneState(next);
  }, []);

  const changeHour12 = useCallback((next: boolean) => {
    storeHour12(next);
    setHour12State(next);
  }, []);

  return { detectedZone, zone, changeZone, hour12, changeHour12 };
}
