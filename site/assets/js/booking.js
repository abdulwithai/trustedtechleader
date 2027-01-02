/*
 * Behavior: booking widget on /book/. Port of src/components/booking/BookingWidget.tsx, SlotPicker.tsx,
 * AddToCalendar.tsx, timezones.ts and the booking helpers in api.ts. Transport and Turnstile come from api.js (window.ttlApi).
 *
 * Also exposes window.ttlBookingUi, the shared pieces that manage.js (loaded after this file) reuses:
 *   createPrefs(), createPicker(opts), addToCalendar(opts), formatDateTime(), formatRange(), toError(res),
 *   errorMessage(err), isStaleSlotError(err), isEmailEnabled(config), validInstant(iso), el(), svgIcon(), nextId().
 *
 * Mounts only when `.book-card--booking .book-panel .booking-widget` exists (the static shell rendered by BookingWidget).
 * The shell's host column (name, initials, minutes) is updated in place from /config, as the React card did.
 */
(function () {
  'use strict';

  if (!window.ttlApi) {
    return;
  }

  var API = window.ttlApi;

  /* ---------- constants (same values as the React source) ---------- */

  var SITE = {
    name: 'TrustedTechLeader',
    url: 'https://trustedtechleader.com',
    email: 'hello@trustedtechleader.com'
  };
  var DAY_MS = 24 * 60 * 60 * 1000;
  var FALLBACK_TIME_ZONE = 'America/New_York';
  var TZ_STORAGE_KEY = 'ttl_booking_tz';
  var HOUR12_STORAGE_KEY = 'ttl_booking_hour12';
  /* Kinds of call, same names as booking-server/src/call-types.mjs. The page says which one with data-call-type. */
  var CALL_TYPES = {
    intro: { title: 'Discovery call with TrustedTechLeader', what: 'online call', minutes: 20, setting: 'meetingMinutes' },
    audit: { title: 'AI security audit with TrustedTechLeader', what: 'AI security audit, online,', minutes: 60, setting: 'auditMinutes' }
  };
  var typeEl = document.querySelector('[data-call-type]');
  var callType = 'intro';
  function setCallType(type) { callType = CALL_TYPES[type] ? type : 'intro'; }
  setCallType(typeEl ? typeEl.getAttribute('data-call-type') : 'intro');
  /* /book/visibility-check/ is an intro call. Its own question, and a label so the owner's email says a report is due. */
  var isCheck = !!typeEl && typeEl.hasAttribute('data-check');
  function minutesFor(config) {
    var t = CALL_TYPES[callType];
    return config && typeof config[t.setting] === 'number' ? config[t.setting] : t.minutes;
  }
  var FIELD_ORDER = ['name', 'email', 'company', 'website', 'need'];
  var PREFILL_MAX = { name: 100, email: 200, company: 150, website: 200, need: 1000 };
  var STEP_LABELS = ['Time', 'Details', 'Confirmed'];
  var WEEKDAYS = [
    { short: 'M', long: 'Monday' },
    { short: 'T', long: 'Tuesday' },
    { short: 'W', long: 'Wednesday' },
    { short: 'T', long: 'Thursday' },
    { short: 'F', long: 'Friday' },
    { short: 'S', long: 'Saturday' },
    { short: 'S', long: 'Sunday' }
  ];

  var MESSAGES = {
    slot_taken: 'That time was just booked. Please pick another time.',
    rate_limited: 'Too many attempts. Please wait a few minutes and try again.',
    booking_capacity: 'We are receiving a lot of bookings right now. Please try again later or email us at ' + SITE.email + '.',
    not_configured: 'Online booking is temporarily unavailable. Please email us instead.',
    not_found: 'We could not find that booking. Check that you opened the full link you saved when booking.',
    too_late: 'This call is about to start or has already passed, so it can no longer be changed. Email us if you need help.',
    already_cancelled: 'This call was already canceled.',
    booking_limit: "You already have upcoming calls booked with this email. Use your 'Manage your booking' link to reschedule, or email us at " + SITE.email + '.',
    captcha_failed: 'Please complete the security check and try again.',
    captcha_unavailable: 'The security check is temporarily unavailable. Please try again in a few minutes or email us at ' + SITE.email + '.',
    network: 'We could not reach the booking service. Check your connection and try again.'
  };
  var FALLBACK_MESSAGE = 'Something went wrong. Please try again, or email us if it keeps happening.';

  /* Used only where Intl.supportedValuesOf is missing. Deliberately excludes the owner's zone. */
  var FALLBACK_ZONES = [
    'America/Sao_Paulo', 'America/Mexico_City', 'America/Bogota', 'America/Lima', 'America/Argentina/Buenos_Aires',
    'America/Santiago', 'America/Halifax', 'America/St_Johns', 'America/Toronto', 'America/Vancouver', 'Europe/London',
    'Europe/Dublin', 'Europe/Lisbon', 'Europe/Madrid', 'Europe/Paris', 'Europe/Berlin', 'Europe/Amsterdam', 'Europe/Rome',
    'Europe/Zurich', 'Europe/Stockholm', 'Europe/Athens', 'Europe/Helsinki', 'Europe/Kyiv', 'Europe/Istanbul', 'Europe/Moscow',
    'Africa/Cairo', 'Africa/Lagos', 'Africa/Johannesburg', 'Africa/Nairobi', 'Africa/Casablanca', 'Asia/Dubai', 'Asia/Riyadh',
    'Asia/Tehran', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Hong_Kong', 'Asia/Shanghai',
    'Asia/Tokyo', 'Asia/Seoul', 'Asia/Manila', 'Asia/Jakarta', 'Asia/Kathmandu', 'Australia/Perth', 'Australia/Adelaide',
    'Australia/Sydney', 'Australia/Brisbane', 'Pacific/Auckland', 'Pacific/Fiji'
  ];

  /* The seven US / Canada rows, in display order. `canonical` is the zone used when nothing else maps to the row. */
  var US_GROUPS = [
    { id: 'eastern', label: 'Eastern Time - US & Canada', canonical: 'America/New_York' },
    { id: 'central', label: 'Central Time - US & Canada', canonical: 'America/Chicago' },
    { id: 'mountain', label: 'Mountain Time - US & Canada', canonical: 'America/Denver' },
    { id: 'arizona', label: 'Arizona', canonical: 'America/Phoenix' },
    { id: 'pacific', label: 'Pacific Time - US & Canada', canonical: 'America/Los_Angeles' },
    { id: 'alaska', label: 'Alaska Time', canonical: 'America/Anchorage' },
    { id: 'hawaii', label: 'Hawaii Time', canonical: 'Pacific/Honolulu' }
  ];

  /* IANA aliases and sibling zones that share a US label group. */
  var US_ZONE_GROUP = {
    'America/New_York': 'eastern', 'America/Detroit': 'eastern', 'America/Toronto': 'eastern', 'America/Montreal': 'eastern',
    'America/Nassau': 'eastern', 'America/Iqaluit': 'eastern', 'America/Indiana/Indianapolis': 'eastern',
    'America/Indiana/Marengo': 'eastern', 'America/Indiana/Petersburg': 'eastern', 'America/Indiana/Vevay': 'eastern',
    'America/Indiana/Vincennes': 'eastern', 'America/Indiana/Winamac': 'eastern', 'America/Kentucky/Louisville': 'eastern',
    'America/Kentucky/Monticello': 'eastern', 'US/Eastern': 'eastern',
    'America/Chicago': 'central', 'America/Winnipeg': 'central', 'America/Menominee': 'central', 'America/Indiana/Knox': 'central',
    'America/Indiana/Tell_City': 'central', 'America/North_Dakota/Beulah': 'central', 'America/North_Dakota/Center': 'central',
    'America/North_Dakota/New_Salem': 'central', 'US/Central': 'central',
    'America/Denver': 'mountain', 'America/Boise': 'mountain', 'America/Edmonton': 'mountain', 'America/Shiprock': 'mountain',
    'America/Cambridge_Bay': 'mountain', 'US/Mountain': 'mountain',
    'America/Phoenix': 'arizona', 'US/Arizona': 'arizona',
    'America/Los_Angeles': 'pacific', 'America/Vancouver': 'pacific', 'America/Tijuana': 'pacific', 'US/Pacific': 'pacific',
    'America/Anchorage': 'alaska', 'America/Juneau': 'alaska', 'America/Sitka': 'alaska', 'America/Nome': 'alaska',
    'America/Yakutat': 'alaska', 'America/Metlakatla': 'alaska', 'US/Alaska': 'alaska',
    'Pacific/Honolulu': 'hawaii', 'US/Hawaii': 'hawaii'
  };

  var REGION_BY_PREFIX = {
    America: 'America', Europe: 'Europe', Atlantic: 'Europe', Arctic: 'Europe', Asia: 'Asia', Indian: 'Asia',
    Africa: 'Africa', Australia: 'Australia & Pacific', Pacific: 'Australia & Pacific', Antarctica: 'Australia & Pacific'
  };
  var NON_US_GROUP_ORDER = ['America', 'Europe', 'Asia', 'Africa', 'Australia & Pacific'];
  var NAME_OVERRIDES = { 'Europe/London': 'London' };
  var US_SHORT_NAMES = ['Eastern Time', 'Central Time', 'Mountain Time', 'Pacific Time', 'Alaska Time', 'Hawaii Time', 'Arizona'];

  /* ---------- small DOM helpers ---------- */

  var idCounter = 0;
  function nextId(prefix) {
    idCounter += 1;
    return 'ttl-' + prefix + '-' + idCounter;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function statusP(text) {
    var p = el('p', 'booking-status', text);
    p.setAttribute('role', 'status');
    return p;
  }

  function alertBox(text) {
    var box = el('div', 'booking-alert');
    box.setAttribute('role', 'alert');
    box.appendChild(el('p', null, text));
    return box;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ICON_SHAPES = {
    check: [['path', { d: 'M5 12.5l4.5 4.5L19 7.5' }]],
    calendar: [['rect', { x: '3', y: '4.5', width: '18', height: '16', rx: '2' }], ['path', { d: 'M3 9.5h18M8 3v3M16 3v3' }]],
    lock: [['rect', { x: '5', y: '11', width: '14', height: '10', rx: '2' }], ['path', { d: 'M8 11V7.5a4 4 0 0 1 8 0V11' }]],
    clock: [['circle', { cx: '12', cy: '12', r: '9' }], ['path', { d: 'M12 7v5l3 2' }]],
    globe: [['circle', { cx: '12', cy: '12', r: '9' }], ['path', { d: 'M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z' }]]
  };

  function svgIcon(name) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    var attrs = {
      class: 'booking-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', fill: 'none',
      stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    };
    Object.keys(attrs).forEach(function (k) { svg.setAttribute(k, attrs[k]); });
    (ICON_SHAPES[name] || []).forEach(function (shape) {
      var node = document.createElementNS(SVG_NS, shape[0]);
      Object.keys(shape[1]).forEach(function (k) { node.setAttribute(k, shape[1][k]); });
      svg.appendChild(node);
    });
    return svg;
  }

  /* ---------- errors (same codes and texts as api.ts) ---------- */

  /** Converts a ttlApi response into the error object the React code threw as BookingApiError. */
  function toError(res) {
    var data = res && res.data ? res.data : {};
    var code;
    if (typeof data.error === 'string') code = data.error;
    else if (res.status === 429) code = 'rate_limited';
    else if (res.status === 404 || res.status >= 502) code = 'not_configured';
    else code = 'unknown';
    if (code === 'timeout') code = 'network';
    return {
      code: code,
      status: res.status,
      serverMessage: typeof data.message === 'string' ? data.message : null,
      retryAfter: res.retryAfter
    };
  }

  function errorMessage(err) {
    if (err && err.code) {
      if (err.code === 'invalid_input') return err.serverMessage || FALLBACK_MESSAGE;
      return MESSAGES[err.code] || FALLBACK_MESSAGE;
    }
    return FALLBACK_MESSAGE;
  }

  function isStaleSlotError(err) {
    return !!err && err.code === 'slot_taken';
  }

  function validInstant(iso) {
    if (!iso) return false;
    var t = new Date(iso).getTime();
    return isFinite(t) && t > Date.UTC(2000, 0, 1);
  }

  function isEmailEnabled(config) {
    return !!config && config.emailEnabled === true;
  }

  /* ---------- dates and times (SlotPicker.tsx) ---------- */

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /** Position of a civil date key in a Monday-first week: Monday 0 ... Sunday 6. */
  function mondayIndex(key) {
    return (new Date(key + 'T12:00:00Z').getUTCDay() + 6) % 7;
  }

  /** YYYY-MM-DD for an instant, as seen in the given time zone. */
  function dayKey(date, timeZone) {
    var parts = new Intl.DateTimeFormat('en-US', { timeZone: timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    function get(type) {
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === type) return parts[i].value;
      }
      return '';
    }
    return get('year') + '-' + get('month') + '-' + get('day');
  }

  /** Adds whole days to a YYYY-MM-DD civil date key. */
  function addDays(key, n) {
    var p = key.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
  }

  /** Shifts a YYYY-MM month key by n months. */
  function shiftMonth(monthKey, n) {
    var p = monthKey.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1 + n, 1)).toISOString().slice(0, 7);
  }

  function daysInMonth(monthKey) {
    var p = monthKey.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1], 0)).getUTCDate();
  }

  /** "Tuesday, December 1, 2026" for a civil date key (no time zone shift). */
  function formatDayLabel(key) {
    return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(key + 'T12:00:00Z'));
  }

  function plainSpaces(text) {
    return text.replace(/[  ]/g, ' ');
  }

  /** "9:00 AM" or "09:00" in the given time zone. */
  function formatTime(iso, timeZone, hour12) {
    return plainSpaces(new Intl.DateTimeFormat('en-US', {
      hour: 'numeric', minute: '2-digit', hourCycle: hour12 ? 'h12' : 'h23', timeZone: timeZone
    }).format(new Date(iso)));
  }

  /** "09:30 am" style: pad a single-digit hour so every time lines up. */
  function padHour(text) {
    return text.replace(/^(\d):/, '0$1:');
  }

  /** "Monday, December 1, 2026, 10:00 AM EST" in the given time zone. */
  function formatDateTime(iso, timeZone, hour12) {
    var date = new Date(iso);
    var day = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: timeZone }).format(date);
    var time = plainSpaces(new Intl.DateTimeFormat('en-US', {
      hour: 'numeric', minute: '2-digit', hourCycle: hour12 ? 'h12' : 'h23', timeZoneName: 'short', timeZone: timeZone
    }).format(date));
    return day + ', ' + time;
  }

  function rangeText(iso, minutes, timeZone, hour12) {
    var start = new Date(iso);
    var end = new Date(start.getTime() + minutes * 60000);
    var day = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: timeZone }).format(start);
    function clock(date) {
      return plainSpaces(new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hourCycle: hour12 ? 'h12' : 'h23', timeZone: timeZone }).format(date));
    }
    function period(date) {
      var parts = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h12', timeZone: timeZone }).formatToParts(date);
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === 'dayPeriod') return parts[i].value;
      }
      return undefined;
    }
    var zoneParts = new Intl.DateTimeFormat('en-US', { timeZone: timeZone, timeZoneName: 'short' }).formatToParts(end);
    var zoneName;
    for (var z = 0; z < zoneParts.length; z++) {
      if (zoneParts[z].type === 'timeZoneName') zoneName = zoneParts[z].value;
    }
    var sameHalf = hour12 && period(start) === period(end);
    var startText = sameHalf ? clock(start).replace(/\s?[AP]M$/i, '') : clock(start);
    return day + ' · ' + startText + ' – ' + clock(end) + (zoneName ? ' (' + zoneName + ')' : '');
  }

  /** "Wednesday, December 2 · 7:30 – 7:50 PM (GMT+5)" for a call starting at iso. Empty text when the input is invalid. */
  function formatRange(iso, minutes, timeZone, hour12) {
    try {
      return rangeText(iso, minutes, timeZone, hour12 !== false);
    } catch (err) {
      if (err instanceof RangeError) return '';
      throw err;
    }
  }

  /* ---------- time zones (timezones.ts) ---------- */

  var formatters = {};
  function formatter(options) {
    var key = JSON.stringify(options);
    if (!formatters[key]) formatters[key] = new Intl.DateTimeFormat('en-US', options);
    return formatters[key];
  }

  function isValidTimeZone(zone) {
    if (!zone) return false;
    try {
      return !!new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
    } catch (e) {
      return false;
    }
  }

  /** The visitor's IANA zone, or the fallback when missing, UTC, Etc/* or unknown. */
  function detectVisitorZone() {
    var raw = '';
    try {
      raw = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (e) {
      raw = '';
    }
    if (!raw || raw === 'UTC' || raw.indexOf('Etc/') === 0 || !isValidTimeZone(raw)) return FALLBACK_TIME_ZONE;
    return raw;
  }

  function usGroupOf(zone) {
    var id = US_ZONE_GROUP[zone];
    for (var i = 0; i < US_GROUPS.length; i++) {
      if (US_GROUPS[i].id === id) return US_GROUPS[i];
    }
    return undefined;
  }

  function regionOf(zone) {
    return REGION_BY_PREFIX[zone.split('/')[0]];
  }

  var displayNames = {};

  /** The city part of an IANA id: "America/Port_of_Spain" -> "Port of Spain". */
  function cityOf(zone) {
    var parts = zone.split('/');
    return parts[parts.length - 1].replace(/_/g, ' ');
  }

  /** Calendly-style name without the time: "Eastern Time - US & Canada", "Central European Time", "Tokyo". */
  function zoneDisplayName(zone) {
    if (displayNames[zone]) return displayNames[zone];
    var name = (usGroupOf(zone) || {}).label || NAME_OVERRIDES[zone] || '';
    if (!name && zone === 'UTC') name = 'Coordinated Universal Time';
    if (!name) {
      try {
        var parts = formatter({ timeZone: zone, timeZoneName: 'longGeneric' }).formatToParts(new Date());
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].type === 'timeZoneName' && !/^GMT/.test(parts[i].value)) name = parts[i].value;
        }
      } catch (e) {
        name = '';
      }
    }
    if (!name) {
      name = cityOf(zone);
    } else if (!usGroupOf(zone) && US_SHORT_NAMES.some(function (s) { return name === s || name.indexOf(s + ' ') === 0; })) {
      name = name + ' - ' + cityOf(zone);
    }
    displayNames[zone] = name;
    return name;
  }

  function clockText(at, zone, hour12) {
    return plainSpaces(formatter({ timeZone: zone, hour: 'numeric', minute: '2-digit', hourCycle: hour12 ? 'h12' : 'h23' }).format(at));
  }

  /** UTC offset in minutes for the zone at the given instant. Used for sorting only. */
  function offsetMinutes(zone, at) {
    var parts = formatter({
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
    }).formatToParts(at);
    var values = {};
    parts.forEach(function (p) { values[p.type] = Number(p.value); });
    var asUtc = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second || 0);
    var actual = Math.floor(at.getTime() / 1000) * 1000;
    return Math.round((asUtc - actual) / 60000);
  }

  var zoneListCache = null;
  /** Every IANA zone the browser knows, or the curated fallback. */
  function listZones() {
    if (zoneListCache) return zoneListCache;
    var list = [];
    try {
      if (typeof Intl.supportedValuesOf === 'function') list = Intl.supportedValuesOf('timeZone');
    } catch (e) {
      list = [];
    }
    if (!list || list.length === 0) list = FALLBACK_ZONES;
    var seen = {};
    zoneListCache = list.filter(function (z) {
      if (seen[z]) return false;
      seen[z] = true;
      return true;
    });
    return zoneListCache;
  }

  /**
   * Grouped options for the time zone select. Labels carry the current local time.
   * `selected` (the zone in use) and `detected` (the visitor's zone) are always present.
   */
  function buildZoneGroups(opts) {
    var detected = opts.detected;
    var selected = opts.selected;
    var now = opts.now;
    var hour12 = opts.hour12;
    var extras = [selected, detected].filter(function (z, i, all) {
      return z && all.indexOf(z) === i && isValidTimeZone(z);
    });

    // US / Canada. An alias the visitor has (for example America/Detroit) takes its group's row, so the select value matches.
    var usRows = US_GROUPS.map(function (g) { return { id: g.id, value: g.canonical }; });
    extras.forEach(function (zone) {
      var group = usGroupOf(zone);
      if (!group || usRows.some(function (r) { return r.value === zone; })) return;
      var idx = -1;
      for (var i = 0; i < usRows.length; i++) {
        if (usRows[i].id === group.id && usRows[i].value === group.canonical) { idx = i; break; }
      }
      if (idx >= 0 && extras.indexOf(group.canonical) < 0) usRows[idx] = { id: group.id, value: zone };
      else usRows.push({ id: group.id, value: zone });
    });
    var perGroup = {};
    usRows.forEach(function (r) { perGroup[r.id] = (perGroup[r.id] || 0) + 1; });

    var entries = [];
    US_GROUPS.forEach(function (group) {
      usRows.forEach(function (row) {
        if (row.id !== group.id) return;
        var canonical = row.value === group.canonical;
        // Two rows in one US group: the extra one gets its city.
        var crowded = perGroup[group.id] > 1 && !canonical;
        entries.push({
          section: 'US / Canada', us: true, canonical: canonical, value: row.value,
          base: crowded ? group.label + ' - ' + cityOf(row.value) : group.label, offset: 0
        });
      });
    });

    // Everything else, bucketed by region.
    var pool = listZones().slice();
    extras.forEach(function (z) { if (pool.indexOf(z) < 0) pool.push(z); });
    pool.forEach(function (zone) {
      if (zone === 'UTC' || usGroupOf(zone)) return;
      if (extras.indexOf(zone) < 0 && zone.indexOf('Etc/') === 0) return;
      entries.push({
        section: regionOf(zone) || 'Australia & Pacific', us: false, canonical: false, value: zone,
        base: zoneDisplayName(zone), offset: offsetMinutes(zone, now)
      });
    });
    entries.push({ section: 'UTC', us: false, canonical: false, value: 'UTC', base: 'Coordinated Universal Time', offset: 0 });

    // Identical names for different zones get the city. US canonical rows keep plain names.
    var baseCount = {};
    entries.forEach(function (e) { baseCount[e.base] = (baseCount[e.base] || 0) + 1; });
    entries.forEach(function (e) {
      var city = cityOf(e.value);
      if (baseCount[e.base] > 1 && !(e.us && e.canonical) && e.base.slice(-(city.length + 3)) !== ' - ' + city) {
        e.base = e.base + ' - ' + city;
      }
    });
    // Last resort so no two option labels are identical: append the IANA id.
    function labelOf(e) {
      return e.base + ' (' + clockText(now, e.value, hour12) + ')';
    }
    var labelCount = {};
    entries.forEach(function (e) { labelCount[labelOf(e)] = (labelCount[labelOf(e)] || 0) + 1; });
    entries.forEach(function (e) {
      if (labelCount[labelOf(e)] > 1) e.base = e.base + ' - ' + e.value;
    });

    function toOption(e) {
      return { value: e.value, label: labelOf(e) };
    }
    function sortedRegion(region) {
      return entries
        .filter(function (e) { return e.section === region; })
        .sort(function (a, b) { return a.offset - b.offset || labelOf(a).localeCompare(labelOf(b)); });
    }

    var groups = [{ label: 'US / Canada', options: entries.filter(function (e) { return e.section === 'US / Canada'; }).map(toOption) }];
    NON_US_GROUP_ORDER.forEach(function (region) {
      var list = sortedRegion(region);
      if (list.length > 0) groups.push({ label: region, options: list.map(toOption) });
    });
    groups.push({ label: 'UTC', options: entries.filter(function (e) { return e.section === 'UTC'; }).map(toOption) });
    return groups;
  }

  function readStoredZone() {
    try {
      var stored = localStorage.getItem(TZ_STORAGE_KEY);
      return stored && isValidTimeZone(stored) ? stored : null;
    } catch (e) {
      return null;
    }
  }

  function storeZone(zone) {
    try {
      localStorage.setItem(TZ_STORAGE_KEY, zone);
    } catch (e) { /* storage can be blocked; the choice still applies on this page */ }
  }

  function readStoredHour12() {
    try {
      var stored = localStorage.getItem(HOUR12_STORAGE_KEY);
      if (stored === '12') return true;
      if (stored === '24') return false;
      return null;
    } catch (e) {
      return null;
    }
  }

  function storeHour12(hour12) {
    try {
      localStorage.setItem(HOUR12_STORAGE_KEY, hour12 ? '12' : '24');
    } catch (e) { /* storage can be blocked */ }
  }

  /**
   * Display zone and clock format shared by every step of a page. Starts from the saved choice or the detected zone.
   * Listeners run after every change, so the parts of the page that show times can update.
   */
  function createPrefs() {
    var detected = detectVisitorZone();
    var stored12 = readStoredHour12();
    var listeners = [];
    var prefs = {
      detected: detected,
      zone: readStoredZone() || detected,
      hour12: stored12 === null ? true : stored12,
      subscribe: function (fn) {
        listeners.push(fn);
        return function () {
          var i = listeners.indexOf(fn);
          if (i >= 0) listeners.splice(i, 1);
        };
      },
      setZone: function (zone) {
        if (!isValidTimeZone(zone)) return;
        storeZone(zone);
        prefs.zone = zone;
        notify();
      },
      setHour12: function (value) {
        storeHour12(value);
        prefs.hour12 = value;
        notify();
      }
    };
    function notify() {
      listeners.slice().forEach(function (fn) { fn(); });
    }
    return prefs;
  }

  /* ---------- slot picker (SlotPicker.tsx) ---------- */

  /**
   * Fetches slots for a civil date range (max 31 days per request, split into windows, as api.ts does).
   * Resolves with sorted UTC ISO starts. Rejects with the error object from toError.
   */
  function fetchSlotsRange(from, to, token) {
    var windows = [];
    var cursor = from;
    while (cursor <= to) {
      var windowEnd = addDays(cursor, 30);
      var end = windowEnd < to ? windowEnd : to;
      windows.push([cursor, end]);
      cursor = addDays(end, 1);
    }
    var headers = token ? { 'X-Booking-Token': token } : undefined;
    return Promise.all(windows.map(function (w) {
      return API.get('/slots?from=' + w[0] + '&to=' + w[1] + '&type=' + callType, { headers: headers });
    })).then(function (results) {
      var seen = {};
      var out = [];
      results.forEach(function (res) {
        if (!res.ok) throw toError(res);
        ((res.data && res.data.slots) || []).forEach(function (slot) {
          if (!seen[slot]) {
            seen[slot] = true;
            out.push(slot);
          }
        });
      });
      return out.sort();
    });
  }

  /**
   * Month calendar of open days plus a time list for the chosen day. Times display in prefs.zone.
   * opts: prefs, maxDaysAhead, meetingMinutes, token, selected, heading (element or null), onSelect(iso).
   * Returns { el, setSelected(iso), destroy() }.
   */
  function createPicker(opts) {
    var prefs = opts.prefs;
    var maxDays = opts.maxDaysAhead;
    var minutes = opts.meetingMinutes || 20;
    var token = opts.token || '';
    var uid = nextId('pk');
    var S = {
      nowMs: Date.now(), cursor: '', day: null, focusKey: null, slots: [], status: 'loading',
      errorText: '', selected: opts.selected || null, seq: 0
    };
    S.cursor = dayKey(new Date(S.nowMs), prefs.zone).slice(0, 7);
    var gridCursor = null;
    var dayBtns = {};
    var timeBtns = [];
    var timer = null;
    var unsubscribe = null;

    var root = el('div', 'booking-picker');
    if (opts.heading) root.appendChild(opts.heading);

    // Calendar head and grid
    var cal = el('div', 'booking-cal');
    var head = el('div', 'booking-cal__head');
    var prevBtn = el('button', 'booking-cal__nav');
    prevBtn.type = 'button';
    prevBtn.setAttribute('aria-label', 'Previous month');
    prevBtn.appendChild(el('span', null, '‹'));
    prevBtn.firstChild.setAttribute('aria-hidden', 'true');
    var monthTitle = el('h3', 'booking-cal__month');
    monthTitle.id = uid + '-month';
    monthTitle.setAttribute('aria-live', 'polite');
    var nextBtn = el('button', 'booking-cal__nav');
    nextBtn.type = 'button';
    nextBtn.setAttribute('aria-label', 'Next month');
    nextBtn.appendChild(el('span', null, '›'));
    nextBtn.firstChild.setAttribute('aria-hidden', 'true');
    head.appendChild(prevBtn);
    head.appendChild(monthTitle);
    head.appendChild(nextBtn);
    var grid = el('div', 'booking-cal__grid');
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-labelledby', monthTitle.id);
    cal.appendChild(head);
    cal.appendChild(grid);

    // Time zone and clock format
    var tz = el('div', 'booking-tz');
    var tzLabel = el('label', 'booking-tz__label');
    tzLabel.htmlFor = uid + '-tz';
    tzLabel.appendChild(svgIcon('globe'));
    tzLabel.appendChild(el('span', null, 'Time zone'));
    var select = el('select', 'booking-tz__select');
    select.id = uid + '-tz';
    var tzNote = el('p', 'booking-tz__note');
    var fieldset = el('fieldset', 'booking-fmt');
    fieldset.appendChild(el('legend', 'visually-hidden', 'Time format'));
    var fmtOptions = el('div', 'booking-fmt__options');
    var radios = [];
    [['am/pm', true], ['24h', false]].forEach(function (pair) {
      var label = document.createElement('label');
      var input = document.createElement('input');
      input.type = 'radio';
      input.name = uid + '-fmt';
      input.addEventListener('change', function () { prefs.setHour12(pair[1]); });
      radios.push(input);
      label.appendChild(input);
      label.appendChild(el('span', null, pair[0]));
      fmtOptions.appendChild(label);
    });
    fieldset.appendChild(fmtOptions);
    tz.appendChild(tzLabel);
    tz.appendChild(select);
    tz.appendChild(tzNote);
    tz.appendChild(fieldset);

    var times = el('div', 'booking-times');
    times.setAttribute('aria-labelledby', uid + '-times');

    root.appendChild(cal);
    root.appendChild(tz);
    root.appendChild(times);

    function todayKey() {
      return dayKey(new Date(S.nowMs), prefs.zone);
    }
    function maxKey() {
      return dayKey(new Date(S.nowMs + maxDays * DAY_MS), prefs.zone);
    }
    function minMonth() {
      return todayKey().slice(0, 7);
    }
    function maxMonth() {
      return maxKey().slice(0, 7);
    }
    function byDayNow() {
      var map = Object.create(null);
      S.slots.forEach(function (iso) {
        var key = dayKey(new Date(iso), prefs.zone);
        (map[key] = map[key] || []).push(iso);
      });
      return map;
    }
    function isEnabled(key, byDay) {
      var today = todayKey();
      return !!today && key >= today && key <= maxKey() && !!byDay[key];
    }
    function weeksFor(cursor) {
      var lead = mondayIndex(cursor + '-01');
      var cells = [];
      for (var i = 0; i < lead; i++) cells.push(null);
      var n = daysInMonth(cursor);
      for (var d = 1; d <= n; d++) cells.push(cursor + '-' + pad2(d));
      while (cells.length % 7 !== 0) cells.push(null);
      var rows = [];
      for (var r = 0; r < cells.length; r += 7) rows.push(cells.slice(r, r + 7));
      return rows;
    }

    function buildGrid() {
      gridCursor = S.cursor;
      dayBtns = {};
      grid.textContent = '';
      var headRow = el('div', 'booking-cal__row booking-cal__row--head');
      headRow.setAttribute('role', 'row');
      WEEKDAYS.forEach(function (w) {
        var cell = el('div', 'booking-cal__weekday');
        cell.setAttribute('role', 'columnheader');
        cell.setAttribute('aria-label', w.long);
        var abbr = el('abbr', null, w.short);
        abbr.title = w.long;
        cell.appendChild(abbr);
        headRow.appendChild(cell);
      });
      grid.appendChild(headRow);
      weeksFor(S.cursor).forEach(function (week) {
        var rowEl = el('div', 'booking-cal__row');
        rowEl.setAttribute('role', 'row');
        week.forEach(function (key) {
          if (!key) {
            var blank = el('div', 'booking-cal__blank');
            blank.setAttribute('role', 'gridcell');
            blank.setAttribute('aria-hidden', 'true');
            rowEl.appendChild(blank);
            return;
          }
          var cell = el('div', 'booking-cal__cell');
          cell.setAttribute('role', 'gridcell');
          var btn = el('button', 'booking-cal__day', String(Number(key.slice(8, 10))));
          btn.type = 'button';
          btn.addEventListener('click', function () { onChooseDay(key); });
          btn.addEventListener('keydown', function (e) { onDayKey(e, key); });
          dayBtns[key] = btn;
          cell.appendChild(btn);
          rowEl.appendChild(cell);
        });
        grid.appendChild(rowEl);
      });
    }

    function updateDayStates() {
      var byDay = byDayNow();
      var today = todayKey();
      var first = null;
      var weeks = weeksFor(S.cursor);
      for (var w = 0; w < weeks.length && first === null; w++) {
        for (var c = 0; c < weeks[w].length; c++) {
          var k = weeks[w][c];
          if (k && isEnabled(k, byDay)) { first = k; break; }
        }
      }
      var roving =
        (S.focusKey && S.focusKey.indexOf(S.cursor) === 0 ? S.focusKey : null) ||
        (S.day && S.day.indexOf(S.cursor) === 0 ? S.day : null) ||
        first ||
        S.cursor + '-01';
      Object.keys(dayBtns).forEach(function (key) {
        var btn = dayBtns[key];
        var enabled = isEnabled(key, byDay);
        var count = byDay[key] ? byDay[key].length : 0;
        var classes = ['booking-cal__day'];
        if (!enabled) classes.push('is-disabled');
        if (key === S.day) classes.push('is-selected');
        if (key === today) classes.push('is-today');
        btn.className = classes.join(' ');
        btn.setAttribute('aria-pressed', String(key === S.day));
        btn.setAttribute('aria-disabled', String(!enabled));
        btn.setAttribute('aria-label', formatDayLabel(key) + (enabled
          ? ', ' + count + ' ' + (count === 1 ? 'time' : 'times') + ' available'
          : ', no times available'));
        btn.setAttribute('tabindex', key === roving ? '0' : '-1');
      });
    }

    function renderMonth() {
      var monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(S.cursor + '-01T12:00:00Z'));
      monthTitle.textContent = monthLabel;
      prevBtn.disabled = S.cursor <= minMonth();
      nextBtn.disabled = S.cursor >= maxMonth();
    }

    function renderZone() {
      var groups = buildZoneGroups({ detected: prefs.detected, selected: prefs.zone, now: new Date(S.nowMs), hour12: prefs.hour12 });
      select.textContent = '';
      groups.forEach(function (group) {
        var og = document.createElement('optgroup');
        og.label = group.label;
        group.options.forEach(function (option) {
          var op = document.createElement('option');
          op.value = option.value;
          op.textContent = option.label;
          og.appendChild(op);
        });
        select.appendChild(og);
      });
      select.value = prefs.zone;
      tzNote.textContent = 'Times are shown in ' + zoneDisplayName(prefs.zone) + '.';
      radios[0].checked = prefs.hour12;
      radios[1].checked = !prefs.hour12;
    }

    function updatePressed() {
      timeBtns.forEach(function (item) {
        item.btn.setAttribute('aria-pressed', String(item.iso === S.selected));
      });
    }

    function renderTimes() {
      var byDay = byDayNow();
      var list = S.day ? (byDay[S.day] || []) : [];
      times.textContent = '';
      timeBtns = [];
      var title = el('h3', 'booking-times__title', S.day ? formatDayLabel(S.day) : 'Select a day');
      title.id = uid + '-times';
      times.appendChild(title);

      if (S.status === 'loading') {
        times.appendChild(statusP('Loading available times…'));
      }
      if (S.status === 'error') {
        var box = el('div', 'booking-alert');
        box.setAttribute('role', 'alert');
        box.appendChild(el('p', null, S.errorText));
        var retry = el('button', 'btn btn--secondary btn--sm', 'Try again');
        retry.type = 'button';
        retry.addEventListener('click', function () { loadSlots(); });
        box.appendChild(retry);
        times.appendChild(box);
      }
      if (S.status === 'ready' && !S.day) {
        times.appendChild(el('p', 'booking-status', 'Pick a highlighted date to see its times.'));
      }
      if (S.status === 'ready' && S.day && list.length === 0) {
        times.appendChild(el('p', 'booking-status', 'No times left on this day. Choose another date.'));
      }
      if (S.status === 'ready' && list.length > 0) {
        times.appendChild(el('p', 'booking-times__caption', minutes + '-minute call'));
      }

      var body = el('div', 'booking-times__body');
      if (S.status === 'ready' && list.length > 0) {
        var ul = el('ul', 'booking-times__list');
        list.forEach(function (iso) {
          var li = document.createElement('li');
          var btn = el('button', 'booking-times__btn', padHour(formatTime(iso, prefs.zone, prefs.hour12)));
          btn.type = 'button';
          btn.setAttribute('aria-pressed', String(S.selected === iso));
          btn.addEventListener('click', function () {
            S.selected = iso;
            updatePressed();
            if (opts.onSelect) opts.onSelect(iso);
          });
          timeBtns.push({ iso: iso, btn: btn });
          li.appendChild(btn);
          ul.appendChild(li);
        });
        body.appendChild(ul);
      }
      if (S.status === 'ready' && S.slots.length === 0) {
        body.appendChild(el('p', 'booking-status', 'No open times this month. Try the next month.'));
      }
      times.appendChild(body);
    }

    function renderAll() {
      if (gridCursor !== S.cursor) buildGrid();
      renderMonth();
      updateDayStates();
      renderZone();
      renderTimes();
    }

    function loadSlots() {
      var seq = ++S.seq;
      var cur = S.cursor;
      var first = cur + '-01';
      var last = cur + '-' + pad2(daysInMonth(cur));
      S.status = 'loading';
      renderTimes();
      fetchSlotsRange(addDays(first, -1), addDays(last, 1), token).then(function (list) {
        if (seq !== S.seq) return;
        S.slots = list;
        S.status = 'ready';
        updateDayStates();
        renderTimes();
      }, function (err) {
        if (seq !== S.seq) return;
        S.errorText = errorMessage(err);
        S.status = 'error';
        renderTimes();
      });
    }

    function focusDay(key) {
      if (dayBtns[key]) dayBtns[key].focus();
    }

    function moveTo(key) {
      if (key.slice(0, 7) !== S.cursor) {
        var target = key.slice(0, 7);
        if (target < minMonth() || target > maxMonth()) return;
        S.cursor = target;
        loadSlots();
      }
      S.focusKey = key;
      renderAll();
      focusDay(key);
    }

    function onChooseDay(key) {
      if (!isEnabled(key, byDayNow())) return;
      S.day = key;
      S.focusKey = key;
      updateDayStates();
      renderTimes();
    }

    function onDayKey(event, key) {
      var steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
      var next = null;
      if (Object.prototype.hasOwnProperty.call(steps, event.key)) {
        next = addDays(key, steps[event.key]);
      } else if (event.key === 'Home') {
        next = addDays(key, -mondayIndex(key));
      } else if (event.key === 'End') {
        next = addDays(key, 6 - mondayIndex(key));
      } else if (event.key === 'PageUp' || event.key === 'PageDown') {
        var target = shiftMonth(key.slice(0, 7), event.key === 'PageUp' ? -1 : 1);
        // Keep the same day of month, clamped to the target month's length.
        var dayNum = Math.min(Number(key.slice(8, 10)), daysInMonth(target));
        if (target >= minMonth() && target <= maxMonth()) next = target + '-' + pad2(dayNum);
      }
      if (next) {
        event.preventDefault();
        moveTo(next);
      }
    }

    function changeMonth(n) {
      var target = shiftMonth(S.cursor, n);
      if (target < minMonth() || target > maxMonth()) return;
      S.cursor = target;
      S.day = null;
      S.focusKey = null;
      loadSlots();
      renderAll();
    }

    prevBtn.addEventListener('click', function () { changeMonth(-1); });
    nextBtn.addEventListener('click', function () { changeMonth(1); });
    select.addEventListener('change', function () {
      // The chosen day was a civil date in the old zone, so drop it. The picked instant is kept by the parent.
      S.day = null;
      S.focusKey = null;
      prefs.setZone(select.value);
    });

    unsubscribe = prefs.subscribe(function () { renderAll(); });
    timer = window.setInterval(function () {
      S.nowMs = Date.now();
      updateDayStates();
      renderZone();
    }, 60000);

    renderAll();
    loadSlots();

    return {
      el: root,
      setSelected: function (iso) {
        S.selected = iso;
        updatePressed();
      },
      destroy: function () {
        window.clearInterval(timer);
        if (unsubscribe) unsubscribe();
        unsubscribe = null;
      }
    };
  }

  /* ---------- add to calendar (AddToCalendar.tsx, api.ts calendar helpers) ---------- */

  function calendarStamp(ms) {
    return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  function calendarRange(start, end, meetingMinutes) {
    var startMs = start ? new Date(start).getTime() : NaN;
    if (!isFinite(startMs) || startMs <= Date.UTC(2000, 0, 1)) return null;
    var parsedEnd = end ? new Date(end).getTime() : NaN;
    var endMs = isFinite(parsedEnd) && parsedEnd > startMs ? parsedEnd : startMs + meetingMinutes * 60000;
    return { startMs: startMs, endMs: endMs };
  }

  function googleCalendarUrl(start, end, meetingMinutes, meetLink) {
    var range = calendarRange(start, end, meetingMinutes);
    if (!range) return null;
    var parts = [
      'action=TEMPLATE',
      'text=' + encodeURIComponent(CALL_TYPES[callType].title),
      'dates=' + calendarStamp(range.startMs) + '/' + calendarStamp(range.endMs)
    ];
    if (meetLink) parts.push('details=' + encodeURIComponent('Join the video call: ' + meetLink));
    return 'https://calendar.google.com/calendar/render?' + parts.join('&');
  }

  function outlookCalendarUrl(kind, start, end, meetingMinutes, meetLink) {
    var range = calendarRange(start, end, meetingMinutes);
    if (!range) return null;
    var parts = [
      'path=/calendar/action/compose',
      'rru=addevent',
      'subject=' + encodeURIComponent(CALL_TYPES[callType].title),
      'startdt=' + encodeURIComponent(new Date(range.startMs).toISOString()),
      'enddt=' + encodeURIComponent(new Date(range.endMs).toISOString())
    ];
    if (meetLink) parts.push('body=' + encodeURIComponent('Join the video call: ' + meetLink));
    var host = kind === 'work' ? 'outlook.office.com' : 'outlook.live.com';
    return 'https://' + host + '/calendar/0/deeplink/compose?' + parts.join('&');
  }

  function buildIcs(start, end, meetingMinutes, meetLink) {
    var range = calendarRange(start, end, meetingMinutes);
    if (!range) return null;
    var uid = range.startMs + '-' + Math.random().toString(36).slice(2, 10) + '@trustedtechleader.com';
    var lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TrustedTechLeader//Booking//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + calendarStamp(Date.now()),
      'DTSTART:' + calendarStamp(range.startMs), 'DTEND:' + calendarStamp(range.endMs), 'SUMMARY:' + CALL_TYPES[callType].title
    ];
    if (meetLink) lines.push('DESCRIPTION:Join the video call: ' + meetLink, 'URL:' + meetLink);
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  /** "Add to calendar" menu: Google, Outlook, Microsoft 365, and an .ics file. Returns null when the start is not a real instant. */
  function addToCalendar(opts) {
    var start = opts.start;
    var end = opts.end;
    var minutes = opts.meetingMinutes;
    var meetLink = opts.meetLink;
    var google = googleCalendarUrl(start, end, minutes, meetLink);
    if (!google) return null;
    var outlook = outlookCalendarUrl('personal', start, end, minutes, meetLink);
    var office = outlookCalendarUrl('work', start, end, minutes, meetLink);

    var root = el('div', 'add-to-cal');
    var menuId = nextId('cal');
    var toggle = el('button', 'btn btn--secondary', 'Add to calendar');
    toggle.type = 'button';
    toggle.setAttribute('aria-haspopup', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', menuId);
    root.appendChild(toggle);
    var menu = null;

    function onDown(e) {
      if (!root.contains(e.target)) setOpen(false);
    }
    function onKey(e) {
      if (e.key === 'Escape') setOpen(false);
    }

    function link(text, href) {
      var li = document.createElement('li');
      var a = el('a', null, text);
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.addEventListener('click', function () { setOpen(false); });
      li.appendChild(a);
      return li;
    }

    function downloadIcs() {
      var ics = buildIcs(start, end, minutes, meetLink);
      if (!ics) return;
      var url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
      var a = document.createElement('a');
      a.href = url;
      a.download = 'trustedtechleader-call.ics';
      document.body.appendChild(a);
      a.click();
      a.parentNode.removeChild(a);
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      setOpen(false);
    }

    function setOpen(value) {
      toggle.setAttribute('aria-expanded', String(value));
      if (value && !menu) {
        menu = el('ul', 'add-to-cal__menu');
        menu.id = menuId;
        menu.appendChild(link('Google Calendar', google));
        if (outlook) menu.appendChild(link('Outlook.com', outlook));
        if (office) menu.appendChild(link('Microsoft 365', office));
        var liIcs = document.createElement('li');
        var icsBtn = el('button', null, 'Apple Calendar / other (.ics)');
        icsBtn.type = 'button';
        icsBtn.addEventListener('click', downloadIcs);
        liIcs.appendChild(icsBtn);
        menu.appendChild(liIcs);
        root.appendChild(menu);
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
      } else if (!value && menu) {
        document.removeEventListener('mousedown', onDown);
        document.removeEventListener('keydown', onKey);
        if (menu.parentNode) menu.parentNode.removeChild(menu);
        menu = null;
      }
    }

    toggle.addEventListener('click', function () { setOpen(!menu); });
    return root;
  }

  /* ---------- shared export for manage.js ---------- */

  window.ttlBookingUi = {
    SITE: SITE,
    createPrefs: createPrefs,
    setCallType: setCallType,
    minutesFor: minutesFor,
    createPicker: createPicker,
    addToCalendar: addToCalendar,
    googleCalendarUrl: googleCalendarUrl,
    formatDateTime: formatDateTime,
    formatRange: formatRange,
    toError: toError,
    errorMessage: errorMessage,
    isStaleSlotError: isStaleSlotError,
    isEmailEnabled: isEmailEnabled,
    validInstant: validInstant,
    el: el,
    statusP: statusP,
    alertBox: alertBox,
    svgIcon: svgIcon,
    nextId: nextId
  };

  /* ---------- widget (BookingWidget.tsx) ---------- */

  var panel = document.querySelector('.book-card--booking .book-panel');
  var widgetRoot = panel ? panel.querySelector('.booking-widget') : null;
  if (!widgetRoot) {
    return;
  }

  /** Validation, same limits and messages as validateBooking in BookingWidget.tsx. */
  function validate(values) {
    var errors = {};
    var name = values.name.trim();
    var email = values.email.trim();
    var need = values.need.trim();
    if (!name) errors.name = 'Enter your name.';
    else if (name.length > 100) errors.name = 'Keep your name under 100 characters.';
    if (!email) errors.email = 'Enter your email address.';
    else if (!isValidEmail(email)) errors.email = 'Enter a valid email address, like name@company.com.';
    if (values.company.trim().length > 150) errors.company = 'Keep the company name under 150 characters.';
    if (values.website.trim().length > 200) errors.website = 'Keep the website under 200 characters.';
    if (!need) errors.need = isCheck ? 'Tell us one question your buyers ask.' : callType === 'audit' ? 'Tell us briefly what you would like checked.' : 'Tell us briefly what you need help with.';
    else if (need.length > 1000) errors.need = 'Keep this under 1000 characters.';
    return errors;
  }

  /** Same rule as booking-server/src/validate.mjs (and api.ts). Keep in sync. */
  var EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
  function isValidEmail(value) {
    return value.length <= 200 && EMAIL_RE.test(value);
  }

  /** Visitor details from ?name= &email= &company= &website= &need= (control characters removed, capped). */
  function prefillFrom(search) {
    var params = new URLSearchParams(search);
    var out = {};
    FIELD_ORDER.forEach(function (key) {
      var raw = params.get(key);
      if (!raw) return;
      var text = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, PREFILL_MAX[key]);
      var value = text.replace(/[\uD800-\uDBFF]$/, '');
      if (value) out[key] = value;
    });
    return out;
  }

  var prefs = createPrefs();
  var state = {
    uid: nextId('bk'),
    config: null,
    configError: '',
    step: 'pick',
    picked: null,
    notice: '',
    values: { name: '', email: '', company: '', website: '', need: '' },
    honeypot: '',
    errors: {},
    formError: '',
    formErrorCode: '',
    submitting: false,
    booking: null,
    picker: null,
    turnstile: null,
    captchaTimer: null,
    headingEl: null,
    refs: {}
  };

  var prefill = prefillFrom(window.location.search);
  /* Answers from a "Book a call" form on another page of this site (ui.js keeps them in this tab only). */
  try {
    var saved = JSON.parse(sessionStorage.getItem('ttl_prefill') || '{}');
    FIELD_ORDER.forEach(function (key) {
      if (!prefill[key] && typeof saved[key] === 'string') prefill[key] = saved[key].slice(0, PREFILL_MAX[key]);
    });
  } catch (e) { /* no saved answers */ }
  FIELD_ORDER.forEach(function (key) {
    if (!state.values[key] && prefill[key]) state.values[key] = prefill[key];
  });

  /** Host column from the static shell, updated from config as the React card did. */
  function updateHost() {
    var host = panel.parentNode.querySelector('.book-host');
    if (!host) return;
    var config = state.config;
    var hostName = (config && config.ownerName && config.ownerName.trim()) || SITE.name;
    var minutes = minutesFor(config);
    var words = hostName.split(/\s+/).filter(Boolean);
    var initials;
    if (words.length === 0) initials = 'TT';
    else if (words.length === 1) initials = Array.from(words[0]).slice(0, 2).join('').toUpperCase();
    else initials = (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase();
    var avatar = host.querySelector('.book-avatar');
    if (avatar) avatar.textContent = initials;
    var name = host.querySelector('.book-host__name');
    if (name) name.textContent = hostName;
    var duration = host.querySelector('.book-host__duration');
    if (duration) {
      var svg = duration.querySelector('svg');
      while (duration.lastChild && duration.lastChild !== svg) duration.removeChild(duration.lastChild);
      duration.appendChild(document.createTextNode(minutes + ' mins'));
    }
  }

  function meetingMinutes() {
    return minutesFor(state.config);
  }

  function siteKey() {
    return state.config && state.config.turnstileSiteKey ? state.config.turnstileSiteKey : null;
  }

  function isCaptchaPending() {
    if (!siteKey()) return false;
    return !(state.turnstile && state.turnstile.token());
  }

  function heading(id, text, cls) {
    var h = el('h2', cls, text);
    h.id = state.uid + '-' + id;
    h.tabIndex = -1;
    state.headingEl = h;
    return h;
  }

  function destroyActive() {
    if (state.picker) {
      state.picker.destroy();
      state.picker = null;
    }
    if (state.captchaTimer) {
      window.clearInterval(state.captchaTimer);
      state.captchaTimer = null;
    }
  }

  function stepBar() {
    var ol = el('ol', 'booking-steps visually-hidden');
    ol.setAttribute('aria-label', 'Booking progress');
    var index = state.step === 'pick' ? 0 : state.step === 'details' ? 1 : 2;
    STEP_LABELS.forEach(function (label, i) {
      var done = i < index;
      var current = i === index;
      var classes = ['booking-steps__item'];
      if (done) classes.push('is-done');
      if (current) classes.push('is-current');
      var li = el('li', classes.join(' '));
      if (current) li.setAttribute('aria-current', 'step');
      var dot = el('span', 'booking-steps__dot');
      dot.setAttribute('aria-hidden', 'true');
      if (done) dot.appendChild(svgIcon('check'));
      else dot.textContent = String(i + 1);
      var labelEl = el('span', 'booking-steps__label');
      labelEl.appendChild(document.createTextNode(label));
      if (done) labelEl.appendChild(el('span', 'visually-hidden', ' (completed)'));
      li.appendChild(dot);
      li.appendChild(labelEl);
      ol.appendChild(li);
    });
    return ol;
  }

  function configErrorView() {
    var box = el('div', 'booking-alert');
    box.setAttribute('role', 'alert');
    box.appendChild(el('p', null, state.configError));
    var retry = el('button', 'btn btn--secondary btn--sm', 'Try again');
    retry.type = 'button';
    retry.addEventListener('click', function () {
      state.configError = '';
      loadConfig();
    });
    box.appendChild(retry);
    return box;
  }

  function buildPick() {
    var section = el('section', 'booking-step');
    var h = heading('h-pick', 'Select date and time', 'booking-step__title booking-picker__heading');
    section.setAttribute('aria-labelledby', h.id);
    if (state.notice) section.appendChild(alertBox(state.notice));
    if (state.config && prefs.zone) {
      state.picker = createPicker({
        prefs: prefs,
        maxDaysAhead: state.config.maxDaysAhead,
        meetingMinutes: meetingMinutes(),
        selected: state.picked,
        heading: h,
        onSelect: onPick
      });
      section.appendChild(state.picker.el);
    } else {
      section.appendChild(h);
      section.appendChild(statusP('Loading calendar…'));
    }
    return section;
  }

  function onPick(iso) {
    state.picked = iso;
    state.notice = '';
    state.formError = '';
    state.formErrorCode = '';
    goTo('details');
  }

  function goTo(step) {
    state.step = step;
    render(true);
  }

  /** Error message inside the form. Inserted above the captcha or the actions, as the React alert was. */
  function setFormError(code, message) {
    var refs = state.refs;
    if (refs.alert && refs.alert.parentNode) refs.alert.parentNode.removeChild(refs.alert);
    refs.alert = null;
    state.formError = message;
    state.formErrorCode = code;
    if (!message || !refs.alertAnchor) return;
    var box = el('div', 'booking-alert');
    box.setAttribute('role', 'alert');
    if (code === 'booking_limit') {
      var p = document.createElement('p');
      p.appendChild(document.createTextNode('You already have upcoming calls booked with this email. Use your ‘Manage your booking’ link to reschedule, or '));
      var a = el('a', null, 'email us at ' + SITE.email);
      a.href = 'mailto:' + SITE.email;
      p.appendChild(a);
      p.appendChild(document.createTextNode('.'));
      box.appendChild(p);
    } else {
      box.appendChild(el('p', null, message));
    }
    refs.alertAnchor.parentNode.insertBefore(box, refs.alertAnchor);
    refs.alert = box;
  }

  function setFieldError(field, message) {
    var refs = state.refs;
    var wrap = refs.wraps[field];
    var input = refs.inputs[field];
    if (!wrap || !input) return;
    var old = wrap.querySelector('.booking-field__error');
    if (old) wrap.removeChild(old);
    if (message) {
      var errId = state.uid + '-' + field + '-error';
      wrap.classList.add('has-error');
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', errId);
      var p = el('p', 'booking-field__error', message);
      p.id = errId;
      wrap.appendChild(p);
    } else {
      wrap.classList.remove('has-error');
      input.setAttribute('aria-invalid', 'false');
      input.removeAttribute('aria-describedby');
    }
  }

  function field(name, label, opts) {
    var id = state.uid + '-' + name;
    var wrap = el('div', 'booking-field');
    var lab = document.createElement('label');
    lab.htmlFor = id;
    lab.appendChild(document.createTextNode(label));
    if (opts.required) {
      var star = el('span', null, ' *');
      star.setAttribute('aria-hidden', 'true');
      lab.appendChild(star);
      lab.appendChild(el('span', 'visually-hidden', ' (required)'));
    }
    if (opts.optional) lab.appendChild(el('span', 'booking-field__hint-inline', ' (optional)'));
    wrap.appendChild(lab);
    var input = document.createElement(opts.textarea ? 'textarea' : 'input');
    input.id = id;
    input.name = name;
    if (opts.textarea) {
      input.rows = 3;
      if (opts.placeholder) input.placeholder = opts.placeholder;
    } else {
      input.type = opts.type || 'text';
      if (opts.inputmode) input.setAttribute('inputmode', opts.inputmode);
      if (opts.placeholder) input.placeholder = opts.placeholder;
    }
    if (opts.autocomplete) input.setAttribute('autocomplete', opts.autocomplete);
    input.setAttribute('maxlength', String(opts.max));
    if (opts.required) {
      input.setAttribute('required', '');
      input.setAttribute('aria-required', 'true');
    }
    input.setAttribute('aria-invalid', 'false');
    input.value = state.values[name];
    input.addEventListener('input', function () {
      state.values[name] = input.value;
      if (state.errors[name]) {
        state.errors[name] = undefined;
        setFieldError(name, null);
      }
    });
    wrap.appendChild(input);
    state.refs.wraps[name] = wrap;
    state.refs.inputs[name] = input;
    return wrap;
  }

  function refreshSubmit() {
    var refs = state.refs;
    if (!refs.submit) return;
    var pending = isCaptchaPending();
    refs.submit.disabled = state.submitting || pending;
    refs.submit.setAttribute('aria-busy', String(state.submitting));
    refs.submit.textContent = state.submitting ? 'Booking your call…' : 'Confirm booking';
    if (pending && !refs.captchaNote) {
      refs.captchaNote = el('p', 'booking-form__note', 'Complete the security check above to book.');
      refs.actions.insertBefore(refs.captchaNote, refs.lockNote);
    } else if (!pending && refs.captchaNote) {
      refs.captchaNote.parentNode.removeChild(refs.captchaNote);
      refs.captchaNote = null;
    }
  }

  function onSubmit(event) {
    event.preventDefault();
    var refs = state.refs;
    if (!state.picked || state.submitting || !prefs.zone || isCaptchaPending()) return;

    var found = validate(state.values);
    state.errors = found;
    FIELD_ORDER.forEach(function (f) { setFieldError(f, found[f] || null); });
    setFormError('', null);
    var firstBad = null;
    FIELD_ORDER.forEach(function (f) { if (!firstBad && found[f]) firstBad = f; });
    if (firstBad) {
      refs.inputs[firstBad].focus();
      return;
    }

    state.submitting = true;
    refreshSubmit();
    var token = state.turnstile ? state.turnstile.token() : '';
    var v = state.values;
    var body = {
      start: state.picked,
      type: callType,
      name: v.name.trim(),
      email: v.email.trim(),
      company: v.company.trim() || undefined,
      website: v.website.trim() || undefined,
      need: ((isCheck ? '[AI visibility check] ' : '') + v.need.trim()).slice(0, 1000),
      timezone: prefs.zone,
      hp: state.honeypot,
      turnstileToken: token || undefined,
      source: API.source()
    };
    API.post('/book', body, { timeoutMs: 60000 }).then(function (res) {
      state.submitting = false;
      if (res.ok) {
        var b = (res.data && res.data.booking) || {};
        state.booking = {
          start: b.start || null,
          end: b.end || null,
          meetLink: b.meetLink || null,
          manageUrl: b.manageUrl || null
        };
        goTo('done');
        var dl = window.dataLayer;
        if (dl && typeof dl.push === 'function') dl.push({ event: 'booking_complete' });
        return;
      }
      // Tokens are single-use: any failed submit needs a fresh check before the next try.
      if (state.turnstile) state.turnstile.reset();
      var err = toError(res);
      if (isStaleSlotError(err)) {
        state.notice = errorMessage(err);
        state.picked = null;
        goTo('pick');
      } else {
        setFormError(err.code, errorMessage(err));
        refreshSubmit();
      }
    });
  }

  function buildDetails() {
    var zone = prefs.zone;
    var mm = meetingMinutes();
    var section = el('section', 'booking-step');
    var h = heading('h-details', 'Enter your details', 'booking-step__title');
    section.setAttribute('aria-labelledby', h.id);
    section.appendChild(h);

    var summary = el('div', 'booking-summary');
    var timeP = el('p', 'booking-summary__time');
    timeP.appendChild(svgIcon('calendar'));
    var timeSpan = document.createElement('span');
    var strong = el('strong', null, 'Selected time:');
    timeSpan.appendChild(strong);
    timeSpan.appendChild(document.createTextNode(' ' + formatRange(state.picked, mm, zone, prefs.hour12)));
    timeP.appendChild(timeSpan);
    summary.appendChild(timeP);
    var change = el('button', 'btn btn--secondary btn--sm', 'Change time');
    change.type = 'button';
    change.addEventListener('click', function () { goTo('pick'); });
    summary.appendChild(change);
    section.appendChild(summary);

    var form = document.createElement('form');
    form.className = 'booking-form';
    form.noValidate = true;
    form.addEventListener('submit', onSubmit);

    state.refs = { wraps: {}, inputs: {}, alert: null, captchaNote: null };
    var refs = state.refs;

    var row1 = el('div', 'booking-form__row');
    row1.appendChild(field('name', 'Name', { required: true, autocomplete: 'name', max: 100 }));
    row1.appendChild(field('email', 'Email', { required: true, type: 'email', inputmode: 'email', autocomplete: 'email', max: 200 }));
    form.appendChild(row1);

    var row2 = el('div', 'booking-form__row');
    row2.appendChild(field('company', 'Company', { optional: true, autocomplete: 'organization', max: 150 }));
    row2.appendChild(field('website', 'Website', { optional: true, inputmode: 'url', autocomplete: 'url', max: 200, placeholder: 'yourcompany.com' }));
    form.appendChild(row2);

    form.appendChild(field('need', isCheck ? 'What’s one question your buyers ask?' : callType === 'audit' ? 'What would you like checked?' : 'What do you need help with?', {
      required: true, textarea: true, max: 1000,
      placeholder: isCheck ? 'e.g. Who’s the best roofer in my town?' : callType === 'audit'
        ? 'e.g. A booking app we built with an AI tool, and ChatGPT. Please don’t include passwords.'
        : 'e.g. We get leads from Facebook ads but struggle to follow up quickly.'
    }));

    // Honeypot: hidden from people and screen readers, bots tend to fill it in.
    var hpWrap = el('div', 'booking-honeypot');
    hpWrap.setAttribute('aria-hidden', 'true');
    var hpId = state.uid + '-hp';
    var hpLabel = document.createElement('label');
    hpLabel.htmlFor = hpId;
    hpLabel.textContent = 'Leave this field empty';
    var hpInput = document.createElement('input');
    hpInput.id = hpId;
    hpInput.name = 'hp';
    hpInput.type = 'text';
    hpInput.tabIndex = -1;
    hpInput.setAttribute('autocomplete', 'off');
    hpInput.value = state.honeypot;
    hpInput.addEventListener('input', function () { state.honeypot = hpInput.value; });
    hpWrap.appendChild(hpLabel);
    hpWrap.appendChild(hpInput);
    form.appendChild(hpWrap);

    var key = siteKey();
    var captchaWrap = null;
    if (key) {
      captchaWrap = el('div', 'booking-captcha');
      var container = document.createElement('div');
      captchaWrap.appendChild(container);
      var loading = statusP('Loading the security check…');
      captchaWrap.appendChild(loading);
    }

    var actions = el('div', 'booking-form__actions');
    var submit = el('button', 'btn btn--primary', 'Confirm booking');
    submit.type = 'submit';
    submit.setAttribute('aria-busy', 'false');
    refs.submit = submit;
    refs.actions = actions;
    refs.alertAnchor = captchaWrap || actions;
    actions.appendChild(submit);

    var lockNote = el('p', 'booking-form__note');
    lockNote.appendChild(svgIcon('lock'));
    var emailOn = isEmailEnabled(state.config);
    lockNote.appendChild(document.createTextNode(
      (emailOn
        ? 'You will get a calendar invite by email. Your details go only to us, to prepare for the call.'
        : 'Your details go only to us, to prepare for the call.') + ' '
    ));
    var privacy = el('a', null, 'Privacy policy');
    privacy.href = '/privacy/';
    lockNote.appendChild(privacy);
    refs.lockNote = lockNote;
    actions.appendChild(lockNote);

    if (captchaWrap) form.appendChild(captchaWrap);
    form.appendChild(actions);
    section.appendChild(form);

    // Re-apply state that survives a rebuild: errors, the form-level alert, the honeypot.
    FIELD_ORDER.forEach(function (f) { setFieldError(f, state.errors[f] || null); });
    if (state.formError) setFormError(state.formErrorCode, state.formError);
    refreshSubmit();

    if (key) {
      state.turnstile = API.turnstile(captchaWrap.firstChild);
      state.turnstile.ready.then(function (ok) {
        if (ok) {
          if (loading.parentNode) loading.parentNode.removeChild(loading);
          return;
        }
        var failed = el('p', 'booking-field__error');
        failed.setAttribute('role', 'alert');
        failed.appendChild(document.createTextNode('The security check could not load. Check your connection and try again, or '));
        var mail = el('a', null, 'email us at ' + SITE.email);
        mail.href = 'mailto:' + SITE.email;
        failed.appendChild(mail);
        failed.appendChild(document.createTextNode('.'));
        if (loading.parentNode) loading.parentNode.replaceChild(failed, loading);
      });
      state.captchaTimer = window.setInterval(refreshSubmit, 300);
    }
    return section;
  }

  function buildDone() {
    var booking = state.booking;
    var mm = meetingMinutes();
    var emailOn = isEmailEnabled(state.config);
    var confirmedStart = validInstant(booking.start) ? booking.start : null;
    var manageUrl = booking.manageUrl && /^(https?:\/\/|\/(?!\/))/.test(booking.manageUrl) ? booking.manageUrl : null;
    var meetLink = booking.meetLink && /^https?:\/\//.test(booking.meetLink) ? booking.meetLink : null;
    var calendar = confirmedStart ? addToCalendar({ start: confirmedStart, end: booking.end, meetingMinutes: mm, meetLink: booking.meetLink }) : null;

    var section = el('section', 'booking-step booking-confirm');
    var h = heading('h-done', '', 'booking-step__title');
    var icon = el('span', 'booking-success-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.appendChild(svgIcon('check'));
    h.appendChild(icon);
    h.appendChild(document.createTextNode('You’re booked'));
    section.setAttribute('aria-labelledby', h.id);
    section.appendChild(h);

    var card = el('div', 'booking-confirm__card');
    if (confirmedStart) {
      var when = el('p', 'booking-confirm__when');
      when.appendChild(svgIcon('calendar'));
      var span = document.createElement('span');
      span.appendChild(document.createTextNode('Your call is set for '));
      span.appendChild(el('strong', null, formatRange(confirmedStart, mm, prefs.zone, prefs.hour12)));
      span.appendChild(document.createTextNode('.'));
      when.appendChild(span);
      card.appendChild(when);
    }
    card.appendChild(el('p', 'booking-confirm__what', mm + '-minute ' + CALL_TYPES[callType].what + ' with TrustedTechLeader'));
    section.appendChild(card);

    if (emailOn) {
      var email = state.values.email.trim();
      section.appendChild(el('p', null,
        'Check your email for the calendar invite' + (email ? ' at ' + email : '') +
        '. If it is not there in a few minutes, look in your spam folder.'));
    }
    if (meetLink) {
      var join = el('p');
      var joinLink = el('a', 'btn btn--primary', 'Join the call');
      joinLink.href = meetLink;
      joinLink.target = '_blank';
      joinLink.rel = 'noopener noreferrer';
      joinLink.appendChild(el('span', 'visually-hidden', ' (opens in a new tab)'));
      join.appendChild(joinLink);
      section.appendChild(join);
    }
    if (!emailOn && manageUrl) {
      section.appendChild(el('p', null, 'Save this page or the link below to reschedule or cancel.'));
    }
    if (manageUrl) {
      var manage = el('p', 'booking-confirm__manage');
      if (emailOn) manage.appendChild(document.createTextNode('Need to move or cancel? '));
      var manageLink = el('a', null, 'Manage your booking');
      manageLink.href = manageUrl;
      manage.appendChild(manageLink);
      if (emailOn) manage.appendChild(document.createTextNode('.'));
      section.appendChild(manage);
    }
    if (calendar) {
      var calWrap = el('div', 'booking-confirm__cal');
      calWrap.appendChild(calendar);
      section.appendChild(calWrap);
    }
    return section;
  }

  function render(focus) {
    destroyActive();
    widgetRoot.textContent = '';
    state.refs = {};
    if (state.configError) {
      widgetRoot.appendChild(configErrorView());
      return;
    }
    widgetRoot.appendChild(stepBar());
    var section = null;
    if (state.step === 'pick') section = buildPick();
    else if (state.step === 'details' && state.picked) section = buildDetails();
    else if (state.step === 'done' && state.booking) section = buildDone();
    if (section) widgetRoot.appendChild(section);
    if (focus && state.headingEl) state.headingEl.focus();
  }

  function loadConfig() {
    API.get('/config').then(function (res) {
      if (res.ok) {
        state.config = res.data;
        state.configError = '';
      } else {
        state.configError = errorMessage(toError(res));
      }
      updateHost();
      render(false);
    });
  }

  updateHost();
  render(false);
  loadConfig();
})();
