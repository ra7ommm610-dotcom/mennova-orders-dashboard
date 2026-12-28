# MENNOVA Operation Follow-up Dashboard

The follow-up screen of the operations team, live at **https://mennova.whynet.shop** (sign-in needed). Orders come from Vendoor by themselves, and what one person writes on an order is seen by the whole team.

**No customer data lives in this repository, and none may be added: it is public.** It holds the page only. Orders, notes and accounts stay on the server.

## What it does

- **Orders arrive by themselves.** The page asks for changes every 15 seconds and updates in place, without a refresh and without touching the field you are typing in. The header says up to what time Vendoor's data goes; it reaches the server about every half hour.
- **Shared drafts.** What you type is kept as a draft within a second and shows for everyone, with your name. Close the page, lose the connection or change device: the draft is still there. **Save** marks the follow-up as finished.
- **Two people on one order.** If someone else wrote on the order while you were typing, both texts are shown and you choose. Nothing is overwritten silently.
- **Follow-up list** - open orders, stalled ones first (more than 3 days in a status, 5 when shipped), then the longest waiting. An order that moves to another status after its follow-up comes back as "Not followed up".
- **Follow up again on** a day: the order shows under "Due today" when the day comes.
- **Returns & cancellations** and **All orders**, with search and filters by status, action, governorate, courier and date.
- **On Vendoor** - the order code is a link to its page on Vendoor. "Copy order codes" keeps those links when pasted into Google Sheets.
- **Order details** - every product, the address, the history on Vendoor and who changed what.
- **Numbers** - delivery rate, returns by product, governorate and courier, orders per day.
- **Copy order codes** and **Export this list** work on exactly what the filters show.
- **Alerts** - the orders due today and the stalled ones nobody followed up, on the page and in the tab's title.
- **Team** (admins) - every person has a username and password. Add people, switch someone off, set a new password; each person replaces the password an admin made at the first sign-in.
- **Activity** (admins) - who changed which order, with the text before and after, and how many follow-ups each person finished.
- **Settings** (admins) - connect a Telegram group in two steps, choose the alerts and the report times, and set after how many days an order is stalled. Telegram messages hold order codes, statuses and totals, never a customer's name, phone or address.
- **Dark colours**, from the menu under your name.

## Without the server

Opened anywhere without `api.php`, such as GitHub Pages or a local copy, the page works from an uploaded CSV as it used to. Then notes stay in that browser only.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page. |
| `assets/core.js` | The rules: statuses, stalled days, sorting, filters, numbers, CSV. `CONFIG` at the top is the part that normally changes. |
| `assets/app.js` | The screen, the live updates and the drafts. |
| `assets/app.css` | The styles; the palette is the `:root` variables. |
| `tests/core.test.js` | Checks the rules: `node tests/core.test.js`. |
| `sample-orders.csv` | A small fake file to try the upload. No real customers. |

## Hosting

Every push to `main` is published by itself, usually within a minute (`.github/workflows/deploy.yml`). A red X on the commit means it did not go live. Only static files are published; the server ignores PHP and dotfiles from this repository.

This page runs for signed-in people who see customer data, so review every change before it reaches `main`. The server only lets the page load its own files and talk to its own address: links to outside scripts, fonts or styles will not work, and neither will scripts or `style=""` written inside the HTML.
