---
search: hidden
template: canvas
route: /page/guide-turso-sync
type: guide
title: "Turso Backup & Sync"
description: "Connect a free Turso database you own to back up your Sandbox automatically and sync across browsers while staying offline-first."
---

# Turso Backup & Sync {sticky dark full-bleed}

Your WOD Wiki Sandbox always runs locally in your browser's **IndexedDB** — zero latency mid-workout, full offline support, no account required. Adding **Turso Sync** attaches a free [Turso](https://app.turso.tech/signup) libSQL database **you own** so committed notes, results, and settings back up in the background and sync to your other devices.

## How local-first sync works {#how-it-works}

Turso is a **background sync target**, never a hard dependency on the network:

- **IndexedDB stays the data plane.** Every edit, timer split, and WQL query executes locally in your browser with zero network wait.
- **Offline writes queue automatically.** Train in a basement gym or airplane mode — committed changes upload automatically the next time you reconnect.
- **Your credentials stay in your browser.** The Turso database URL and auth token are saved only in this browser's `localStorage` and sent directly to your Turso endpoint — never to a WOD Wiki server.
- **Disconnecting never deletes data.** Logging out of Turso returns the browser to local-only mode while keeping both your local IndexedDB copy and your remote Turso database intact.

## Option A: Create a database in Turso {#create-database}

The fastest way to get started is a free personal database on Turso:

1. Sign up or log in at [app.turso.tech](https://app.turso.tech/signup) and create a database (for example `wod-wiki`).
2. Copy the database URL — it starts with `libsql://` (for example `libsql://wod-wiki-yourname.turso.io`).
3. Create a **read-write auth token scoped to this one database only**. Never reuse an organization-wide token or a token with access to other databases.

If you already use the Turso CLI, the same three steps take three commands:

```sh
turso db create wod-wiki
turso db show --url wod-wiki
turso db tokens create wod-wiki
```

## Option B: Provision & pair with the CLI {#cli-provisioning}

If you prefer scripted provisioning, the `wod` CLI can create a database, verify its schema, mint a database-scoped token, and write a single JSON pairing file for the browser:

```sh
export TURSO_API_TOKEN="<your-turso-platform-api-token>"
export TURSO_ORGANIZATION="<your-turso-org-slug>"

bunx @bitcobblers/wod-wiki-tools db create --group default -o turso-pairing.json
```

Already have an existing Turso database? Mint a fresh pairing file for it without touching data:

```sh
bunx @bitcobblers/wod-wiki-tools db pair wod-wiki --allow-empty -o turso-pairing.json
```

Keep `turso-pairing.json` private (it contains a database auth token) and delete it once your browsers are paired.

## Connect in Storage Settings {#connect-browser}

Open **Settings → Storage** (`/settings/storage`) and scroll to the **Turso Sync** panel:

1. **Pair from file or paste manually:**
   - Upload `turso-pairing.json` under **Pair from provisioning file**, *or*
   - Paste your **Database URL** (`libsql://…`) and **Auth token** directly into the form.
2. Click **Test Connection**. WOD Wiki verifies the database is reachable and writable with a rolled-back write before saving anything.
3. Click **Enable Sync**. The page reloads with Turso Sync active — your existing local notes and sessions merge into your Turso database in the background.

Back on the home page, the **Sandbox** card updates from **IndexedDB (this browser only)** to **Turso synced** with your connected database host and a quick **Log out of Turso** control.

## Multi-device, restore & logging out {#manage-sync}

- **Add a phone or second laptop:** Open `/settings/storage` on the second device, enter the same Database URL and a scoped auth token (or import your pairing file), click **Test Connection**, and click **Enable Sync**. Your notes and sessions pull down into that browser's IndexedDB automatically.
- **Restore onto a clean local database:** Use the **Restore** section in `/settings/storage` to probe an existing Turso database and replay it into a fresh isolated local database without risking unsent local edits.
- **Log out / turn off sync:** Click **Log out of Turso** on the home **Sandbox** card or **Turn off Turso Sync** in `/settings/storage`. Your browser returns to local IndexedDB immediately, and neither your browser data nor your Turso database is deleted.

## Try it {#try-it}

Ready to connect your own database? Open Storage Settings to test a connection and enable background sync — or review [Publish Feeds on GitHub](/page/guide-github-feeds) if you want to share workouts publicly.

```button
label:  Open Storage Settings →
target: preview
pipeline:
  - navigate: /settings/storage
```
