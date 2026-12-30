# Google Analytics and cookie choices

Analytics is off for each visitor until they choose **Allow**. The owner's
measurement id is `VITE_GA_MEASUREMENT_ID` in `.env.production` (public, not a
secret). With the setting empty there is no question, no Google script, request
or cookie, and the footer "Cookie choices" window says there is nothing to
choose.

## Rules

- Nothing from Google loads, and nothing is sent, before Allow. Not even a
  "denied" signal.
- The bar has a filled "Allow" button and an X. The X is the no: it is labelled
  "No thanks", saves the same answer and loads nothing. Only Allow counts as yes.
- In the "Cookie choices" window, "No thanks" and "Allow" are the same size and
  style.
- "Cookie choices" sits at the bottom of every page (the offline page has no
  footer). Changing to "No thanks" stops Google, in every open tab, and removes
  its cookies.
- Google gets a fixed, safe address and title for each page
  (`src/lib/analyticsPage.ts`), never the browser's own: no names, usernames,
  search words, or ids of items that are not public. The AI app approval page
  and admin pages are not counted.
- Ad features are off in code as well as in the Google account.
- Analytics runs only on `agentlemon.dev` and `agentlemon.web.app`.

## Google Analytics settings (owner, before this is merged)

Merging puts the id on the live site, so check these first at
<https://analytics.google.com>, in the property whose id is `G-NZ5F9WY2L3`.

1. **Admin, Data streams, the agentlemon.dev stream: turn "Enhanced
   measurement" off.** This matters most. With it on, Google collects page
   addresses and link and form details by itself, going around the filter
   above, and private names could be sent.
2. **Turn off user-provided data, in the tag settings.** Admin, Data streams,
   the agentlemon.dev stream, "Configure tag settings", then switch off "Allow
   user-provided data capabilities" (it may be under a Settings tab). The Admin,
   Data collection page has a setting with a similar name: leave that off too.
3. Admin, Data collection and modification, Data retention: 14 months or less,
   and turn **"Reset user data on new activity" off**.
4. Leave Google signals, ads links and data sharing off.
5. After it is live: choose No thanks and check the Realtime report stays
   empty; choose Allow and check you appear there.

To turn Analytics off again, empty the setting by pull request.

## Testing

`tests/e2e/cookie-bar.mjs` runs against an emulator preview built with a
made-up id (`VITE_GA_MEASUREMENT_ID=G-TEST000000`). The header of the file says
how. Google's script is replaced by an empty one, so nothing reaches Google.
`REAL_GTAG=1` loads the real script and still answers its messages locally. Run
it once before the id goes live. Checked on 2026-12-30 with Google's real
script: nothing was sent before Allow and no private name was sent. A page view
already waiting when someone picks No thanks can still go out a few seconds
later; nothing new is collected after it.
