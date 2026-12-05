# Discovery call reminders (Google Apps Script)

This free script emails customers a reminder about 24 hours and 1 hour before a discovery call they booked. It runs in your Google account, so there is no server to host.

**What it touches:** only calendar events booked through the TrustedTechLeader booking page whose title starts with `Discovery call:`. Your other meetings are never emailed or changed.

## When reminders go out

- **24-hour reminder:** sent between 24 and 2 hours before the call, only if the call was booked more than 26 hours ahead.
- **1-hour reminder:** sent between 1 hour and 5 minutes before the call, only if the call was booked more than 2 hours ahead.
- **Moved calls:** if the customer reschedules, the timing is measured from the new time, and the reminders can go out again for the new time. Moves are noticed within 15 minutes.
- **Declined:** if the customer declined the invite, no reminder is sent.

## Setup

1. **Sign in** to Google with the account that owns the booking calendar.
2. **Create the project.** Go to https://script.google.com, click **New project**, and name it `TTL reminders`.
3. **Turn on the Calendar service.** In the left sidebar, click **Services** (+), choose **Google Calendar API**, keep version **v3**, and click **Add**.
4. **Paste the script.** Delete the default code in `Code.gs`. Open `ttl-reminders.gs` from this folder, copy everything, and paste it in. Click the save icon.
5. **Set the calendar.** Near the top, find `const CALENDAR_ID = 'primary';`. Leave it as `primary` if bookings go on your main calendar. If they go on a separate booking calendar, paste that calendar's ID (Google Calendar, Settings, then the calendar, then **Integrate calendar**). Save.
6. **Test without sending.** In the function dropdown, choose `previewNextReminders`, then click **Run**. The first run asks for permission. Click **Review permissions**, pick your account, and allow the script to send email as you and edit your calendar events. If Google shows an "unverified app" warning, click **Advanced**, then **Go to TTL reminders**. This is your own script. Open **Execution log** to see what would be sent. A test run changes nothing.
7. **Start the schedule.** Choose `installTrigger` and click **Run**. This sets a check every 15 minutes. Running it again is safe; it replaces the old schedule.
8. **Confirm.** Click the clock icon (**Triggers**) in the sidebar. You should see `sendTtlReminders` every 15 minutes. Check **Executions** after the next run.

## Turn it off

Open **Triggers** (clock icon), click the three dots next to `sendTtlReminders`, and choose **Delete trigger**. Reminders stop right away. You can also set `DRY_RUN = true` at the top and save. In that mode the script only writes to the log: it sends no email and changes nothing on the calendar.

## Things to know

- **Daily limit:** a Google Workspace account can send about 1,500 emails per day through Apps Script. A free Gmail account can send about 100. Each start time uses up to 2 emails (a reschedule can trigger up to 2 more). Check **Remaining daily quota** in the Apps Script dashboard if you run many bookings.
- **Sender:** emails show the name TrustedTechLeader, but they come from your Gmail address. Replies go to abdul@trustedtechleader.com.
- **Double emails:** the booking server sends its own reminders only if its email settings are filled in (`RESEND_API_KEY` and `EMAIL_FROM`). If those are not set, there is no duplicate. If they are set, either remove them from the booking server settings or accept that customers may get two reminders.
- **Each reminder goes out once per call time.** The script records each send on the calendar event (private fields `ttlGasRem24` and `ttlGasRem1`, which hold the call time, plus `ttlGasSeen` and `ttlGasSeenStart`). Do not delete those fields by hand.
- **Bookings made before setup:** a booking made before this script was installed is timed from its original creation time if it was rescheduled before the script first saw it.
- **Stopped mid-send:** if the script is stopped after it records a reminder but before the email goes out, that one reminder is skipped. It is never sent twice.
- **Attendee invites are not changed.** Updates are saved with no notification to attendees.
