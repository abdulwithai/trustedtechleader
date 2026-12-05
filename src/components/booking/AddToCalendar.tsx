'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { buildIcs, googleCalendarUrl, outlookCalendarUrl } from './api';

type Props = {
  start: string | null | undefined;
  end: string | null | undefined;
  meetingMinutes: number;
  meetLink: string | null | undefined;
};

/** Calendly-style "Add to calendar" menu: Google, Outlook, Microsoft 365, and an .ics file for Apple and others. */
export default function AddToCalendar({ start, end, meetingMinutes, meetLink }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const google = googleCalendarUrl(start, end, meetingMinutes, meetLink);
  if (!google) return null;
  const outlook = outlookCalendarUrl('personal', start, end, meetingMinutes, meetLink);
  const office = outlookCalendarUrl('work', start, end, meetingMinutes, meetLink);

  function downloadIcs() {
    const ics = buildIcs(start, end, meetingMinutes, meetLink);
    if (!ics) return;
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'trustedtechleader-call.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setOpen(false);
  }

  return (
    <div className="add-to-cal" ref={rootRef}>
      <button
        type="button"
        className="btn btn--secondary"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
      >
        Add to calendar
      </button>
      {open ? (
        <ul className="add-to-cal__menu" id={menuId}>
          <li>
            <a href={google} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
              Google Calendar
            </a>
          </li>
          {outlook ? (
            <li>
              <a href={outlook} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
                Outlook.com
              </a>
            </li>
          ) : null}
          {office ? (
            <li>
              <a href={office} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
                Microsoft 365
              </a>
            </li>
          ) : null}
          <li>
            <button type="button" onClick={downloadIcs}>
              Apple Calendar / other (.ics)
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}
