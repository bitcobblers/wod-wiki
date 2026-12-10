---
search: hidden
template: canvas
route: /page/guide-github-feeds
type: guide
title: "Publish Feeds on GitHub"
description: "Export your notebooks or scaffold a Markdown repository, compile versioned seed chunks with wod build, and publish a subscribe-ready feed on GitHub Pages."
---

# Publish Feeds on GitHub {sticky dark full-bleed}

WOD Wiki training libraries distribute as plain-text Markdown repositories compiled into versioned, static **Feeds**. Host one free on **GitHub Pages** and anyone — training partners, gym members, or your own second device — can subscribe and sync updates straight into their local browser.

## How WOD Wiki feeds work {#how-feeds-work}

One Git repository publishes one **Feed** containing one or more **Notebooks**:

- **Plain Markdown stays the source of truth.** Each folder under `markdown/notebooks/<slug>/` becomes a notebook chunk, with `README.md` as its landing page and one `.md` file per workout.
- **Compiled once to static files.** `wod build . --output dist` validates every workout against the Whiteboard Language grammar and emits a content-addressed `manifest.json` plus chunk files into `dist/`.
- **Safe incremental updates.** When you push new workouts to `main`, subscribed browsers fetch only changed chunks — athletes' own logged sessions and edits stay untouched.

## Path 1: Export straight from your Sandbox {#export-sandbox}

Already have notebooks in your browser Sandbox? You can turn them into a ready-to-push GitHub repository in one click:

1. Open **Settings → Storage** (`/settings/storage`) and scroll to the **Portability & Feed Publish** controls.
2. Click **Export Feed Repository (.zip)** (or **Export Feed Repo to Folder** in Chromium browsers).
3. Unzip `wod-wiki-feed-repository.zip` into a new folder, initialize Git, and inspect the generated `markdown/notebooks/` files, `package.json`, and `.github/workflows/publish-feed.yml`.

```sh
unzip wod-wiki-feed-repository.zip -d my-wod-feed
cd my-wod-feed
git init -b main
git add .
git commit -m "Initial WOD Wiki feed"
```

## Path 2: Scaffold from the CLI {#scaffold-cli}

Starting fresh in a code editor or terminal? Scaffold a complete publisher repository with `wod init-feed`:

```sh
bunx @bitcobblers/wod-wiki-tools init-feed my-gym-feed
cd my-gym-feed
bun install
```

Add one `.md` file per workout inside `markdown/notebooks/<notebook-slug>/` with `title:` and `date:` frontmatter:

````markdown
---
title: Morning session
date: 2026-01-15
---

# Morning session

```time
(21-15-9)
  Thrusters @95lb
  Pull-ups
```
````

Validate your grammar and compile the static feed locally before pushing:

```sh
bunx wod build . --output dist
```

`wod build` refuses invalid Whiteboard blocks or malformed frontmatter so broken workouts never reach subscribers.

## Deploy automatically with GitHub Pages {#deploy-pages}

Both the Sandbox export and `wod init-feed` include `.github/workflows/publish-feed.yml`:

1. Create a public GitHub repository and push your `main` branch.
2. On GitHub, open your repository's **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Push to `main` (or trigger **Publish feed** manually from the **Actions** tab).

The workflow checks out full git history (`fetch-depth: 0`) so commit count stamps each manifest version, runs `bunx wod build . --output dist`, and deploys `dist/` to `https://<owner>.github.io/<repo>/`.

## Share your subscribe link {#share-subscribe}

Once the **Publish feed** workflow finishes green, your feed is live at `https://<owner>.github.io/<repo>/`. Share it two ways:

- **One-click subscribe URL:** Share a direct link with the feed URL encoded in `source`:

```text
https://wod.wiki/subscribe?source=https%3A%2F%2F<owner>.github.io%2F<repo>%2F
```

- **Add manually in the app:** Open **Settings → Feeds & Sync** (`/settings/sync`) or [Community Feeds](/feeds) and paste `https://<owner>.github.io/<repo>/`.

Every future push to `main` republishes `dist/` automatically, and subscribers pick up new workouts on their next sync.

## Try it {#try-it}

Export your current Sandbox notebooks to a feed repository zip, or explore live community feeds to see how published notebooks look once subscribed. Want private multi-device backup too? See [Turso Backup & Sync](/page/guide-turso-sync).

```button
label:  Open Storage Settings to Export →
target: preview
pipeline:
  - navigate: /settings/storage
```

```button
label:  Explore Community Feeds →
target: preview
pipeline:
  - navigate: /feeds
```
