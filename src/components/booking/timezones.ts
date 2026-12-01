import { useCallback, useEffect, useState } from 'react';

/** Used when the visitor's own zone cannot be used (unknown, UTC or Etc/*). Most visitors are in the USA. */
export const FALLBACK_TIME_ZONE = 'America/New_York';
export const HOUR12_STORAGE_KEY = 'ttl_booking_hour12';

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
 * Display zone and clock format for the booking pages. The zone is always the visitor's own (display only, no picker),
 * so any zone saved by an older version is ignored. Both are read after mount so the prerendered markup matches the first client render.
 */
export function useVisitorPrefs() {
  const [zone, setZoneState] = useState('');
  const [hour12, setHour12State] = useState(true);

  useEffect(() => {
    setZoneState(detectVisitorZone());
    setHour12State(readStoredHour12() ?? true);
  }, []);

  const changeHour12 = useCallback((next: boolean) => {
    storeHour12(next);
    setHour12State(next);
  }, []);

  return { zone, hour12, changeHour12 };
}
