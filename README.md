# MENNOVA Operation Follow-up Dashboard

A single-page dashboard for the operations team. It reads the daily orders CSV **in the browser** and turns it into a status chart, an open-orders follow-up list, and a returns list.

**No customer data lives in this repository.** The code is static. Each person who uses the dashboard opens their own copy of the file from their order system, and it never leaves their browser.

## What it does

- **Upload today's CSV** - the daily export from the order system (CSV, any Arabic or English headers).
- **Orders by status** - a coloured donut with counts and percentages, one slice per status exactly as it appears in the file.
- **Follow-up table** - open orders only, stalled ones first (more than 3 days in status, 5 for shipping), then the oldest.
- **Action + Feedback** per order, saved in the browser.
- **Copy order codes** - copies every code in the current view, ready to paste into the follow-up group.
- **Returns & cancellations** tab - returned and cancelled orders with the same Action + Feedback and a search box.
- **Export feedback** - downloads everything saved as a CSV, so it can be pasted into the shared Google Sheet.
- **Last updated** date in the header.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole dashboard: markup, styles and logic in one file, no dependencies. |
| `sample-orders.csv` | A small fake file to try the upload. No real customers. |
| `README.md` | This file. |

## How to change it

Open `index.html` and look at the `CONFIG` block at the top of the `<script>`. It holds the parts that change with how the team works:

- `stalledDays` / `stalledDaysShipping` - when an order counts as stalled.
- `statusGroups` - which words in a status count as cancelled, returned or delivered. Matched inside the status text, so new status names usually need no code change.
- `actions` - the Action dropdown options.
- `columns` - the header names it looks for (Arabic and English). If a future export renames a column, add the new name here.

Everything else is presentation: the palette is the `:root` CSS variables, the pie colours are `PALETTE`.

## Hosting

Static site, no build step. Live at **https://mennova.whynet.shop**: every push to `main` is published there by itself, usually within a minute (`.github/workflows/deploy.yml`). A red X on the commit means it did not go live. Only static files are published; the server ignores PHP and dotfiles from this repository.

It can also run on GitHub Pages: enable it on this repository (Settings -> Pages -> Deploy from a branch -> `main` / root) and it serves `index.html` at the Pages URL.

## Notes

- Action and Feedback save in each browser's `localStorage`, keyed by order code, so they survive a refresh on the same device. They do not sync between people. For a shared record, use **Export feedback** and paste into the Google Sheet, which stays the multi-person source of truth.
- The last uploaded file is kept in the browser too when it fits; if the browser storage is full it simply asks for the file again.
- CSV parsing handles quoted fields, `,` `;` and tab separators, UTF-8 with or without BOM, and Windows-1256 Arabic exports.
