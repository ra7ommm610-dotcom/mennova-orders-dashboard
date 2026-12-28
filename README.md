# MENNOVA Operation Follow-up Dashboard

The follow-up screen of the operations team, live at **https://mennova.whynet.shop** (sign-in needed). Orders come from Vendoor by themselves, and what one person writes on an order is seen by the whole team.

**No customer data lives in this repository, and none may be added: it is public.** It holds the page only. Orders, notes and accounts stay on the server.

## What it does

- **Orders arrive by themselves.** The page asks for changes every 15 seconds and updates in place, without a refresh and without touching the field you are typing in. The header says up to what time Vendoor's data goes; it reaches the server about every half hour.
- **Tickets.** Write on an order and press Enter: it becomes a ticket with your name and the moment it was sent. An order can have as many as needed, from anyone on the team. Shift + Enter starts a new line, **Undo** takes a ticket back, and ready replies sit under the box.
- **Drafts.** What you typed and did not send is kept within a second. Close the page, lose the connection or change device: it is still there. The others see that you have a draft. A ticket sent without a connection goes out when it is back, once.
- **Follow-up list** - open orders, stalled ones first (more than 3 days in a status, 5 when shipped), then the longest waiting. An order that moves to another status after its last ticket comes back as "Not followed up".
- **Assigned to** - give an order to someone on the team, and filter by person or by "Assigned to me".
- **Returns & cancellations** and **All orders**, with search (press / to jump to it) and filters by status, action, person, governorate, courier and date.
- **The order's card** - click the code: every product, the address, all tickets and the history on Vendoor.
- **On Vendoor** - the link under every code opens the order on Vendoor. "Copy order codes" keeps those links when pasted into Google Sheets.
- **Numbers** - delivery rate, returns by product, governorate and courier, orders per day.
- **Copy order codes** and **Export this list** work on exactly what the filters show.
- **Alerts** - the stalled orders nobody followed up and the ones assigned to you, on the page and in the tab's title. The header shows who has the dashboard open now.
- **Team** (admins) - every person has a username and password. Add people, switch someone off, set a new password; each person replaces the password an admin made at the first sign-in.
- **Activity** (admins) - who sent, took back or assigned what, and how many tickets each person sent.
- **Settings** (admins) - connect a Telegram group in two steps, choose the alerts and the report times, write the ready replies, and set after how many days an order is stalled. Telegram messages hold order codes, statuses and totals, never a customer's name, phone or address.
- **Dark colours**, from the menu under your name.

## Without the server

Opened anywhere without `api.php`, such as GitHub Pages or a local copy, the page works from an uploaded CSV as it used to. Then tickets stay in that browser only.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page. |
| `assets/core.js` | The rules: statuses, stalled days, sorting, filters, numbers, CSV. `CONFIG` at the top is the part that normally changes. |
| `assets/app.js` | The screen, the live updates, the tickets and the drafts. |
| `assets/app.css` | The styles; the palette is the `:root` variables. |
| `assets/logo.png`, `assets/logo-dark.png`, `assets/icon.png` | The logo for light and dark colours, and the icon of the browser tab. |
| `tests/core.test.js` | Checks the rules: `node tests/core.test.js`. |
| `sample-orders.csv` | A small fake file to try the upload. No real customers. |

## Hosting

Every push to `main` is published by itself, usually within a minute (`.github/workflows/deploy.yml`). A red X on the commit means it did not go live. Only static files are published; the server ignores PHP and dotfiles from this repository.

This page runs for signed-in people who see customer data, so review every change before it reaches `main`. The server only lets the page load its own files and talk to its own address: links to outside scripts, fonts or styles will not work, and neither will scripts or `style=""` written inside the HTML.
