# StatusBoard

Interactive, mobile-ready system status notification platform with real-time outage communication, role-based administration, and Google Sheets audit logging.

## Pages

1. **Status Page (`#/status`)** — Customer-facing live health view featuring an interactive seismograph waveform (`Signal Horizon`), swipeable component filter strip, active outage cards, click-to-inspect incident detail drawer/bottom sheet with full admin timeline, and expandable recently resolved archive.
2. **Admin Console (`#/admin`)** — Authenticated workspace for Outage Admins to declare, edit, advance stages, close, reopen, or delete outages, with live Google Sheets audit logging (`Outage_Updates_Log`).
3. **ID Admin Console (`#/id-admin`)** — Identity & Access Management console to add Outage Admins and additional ID Admins, assign or rotate IDs and passwords, suspend/activate accounts, and log every credential event to the ID Admin Google Sheet (`ID_Admin_Audit_Log`).

## Default Demo Credentials

| Console | ID | Password |
| :--- | :--- | :--- |
| **Admin Console** | `ADM-101` | `Status@2026` |
| **ID Admin Console** | `IDADMIN-01` | `MasterID@2026` |

## Running Locally (Full Node Backend + Direct Google Sheets CLI)

```bash
npm install
npm run dev
```

For production with the built-in Node HTTP server (`dist/` + `/api/*`):

```bash
npm run build
npm run start
```

## GitHub Pages Hosting

This repository includes `.github/workflows/deploy-pages.yml` to automatically build and deploy StatusBoard to GitHub Pages on every push to `main`.

- On GitHub Pages (static hosting without a Node backend), StatusBoard automatically switches to **Static Mode**, storing data in browser `localStorage` with Web Crypto `SHA-256` credential verification and live cross-tab sync via `BroadcastChannel`.
- To also log edits directly to your Google Sheets from GitHub Pages, deploy `google-apps-script/Code.gs` as a Google Apps Script Web App and save its URL to `localStorage.setItem('statusboard.sheets.webhook.v1', '<YOUR_WEB_APP_URL>')`.
