# Codeforces Username Hider

A tiny browser extension for **Chrome / Edge / Brave / Firefox** that hides
your Codeforces handle (and submission IDs) on every page of
`codeforces.com`, so people walking past your screen can't read off your
account.

## What it does

- Replaces every visible occurrence of your handle in the page with `***`
  (header greeting, profile links, submission table author column,
  comments, standings, blog posts, the page `<title>`, tooltips, etc.).
- Masks numeric submission IDs (e.g. on a problem's *My submissions* widget,
  in submission lists, in submission status pages) **without breaking the
  link** &mdash; clicking still takes you to the real submission.
- Rewrites the URL bar so paths like `/profile/your_handle`,
  `/submissions/your_handle`, `/contests/with/your_handle`, and
  `/contest/X/submission/Y` show as `/profile/***`, `/submission/***`, etc.
- Reapplies the mask whenever Codeforces swaps DOM in (e.g. live submission
  verdict updates) via a `MutationObserver`.

## Permissions

Only what is strictly required:

| Permission | Why |
| --- | --- |
| `storage` | Persist your handle and toggles locally. |
| `host_permissions: codeforces.com` | Run the content script *only* on Codeforces &mdash; no other site can see this extension. |

The extension has **no background page**, **no remote network calls**, and
**no analytics**. Everything is local.

## Install (Chrome / Edge / Brave / Opera / Arc)

1. Clone or download this folder.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Toggle **Developer mode** on.
4. Click **Load unpacked** and select this folder.
5. Click the puzzle-piece icon, pin **Codeforces Username Hider**, click it,
   type your handle, hit **Save**.
6. Open or refresh any Codeforces tab.

## Install (Firefox, temporary)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and pick the `manifest.json` in this
   folder.
3. Click the toolbar icon. **Firefox will show a red "Allow access to
   codeforces.com" banner** &mdash; click it and accept. (Firefox MV3 makes
   host permissions opt-in even when declared in the manifest, so without
   this step the content script never runs.)
4. Type your handle, hit **Save**.
5. Reload any Codeforces tab that was already open.

> If you'd rather grant the permission manually, go to
> `about:addons` → *Codeforces Username Hider* → **Permissions** and toggle
> on **Access your data for sites in the codeforces.com domain**.

> Temporary add-ons are unloaded when Firefox closes. To install
> persistently, the add-on has to be signed by Mozilla &mdash; you can submit
> it via [addons.mozilla.org](https://addons.mozilla.org/) or use Firefox
> Developer Edition / Nightly with `xpinstall.signatures.required = false`.

## Usage notes

- **Refreshing a masked URL will 404.** The address bar shows
  `/profile/***`, but the server has no such path. If you need to refresh,
  navigate via the in-page links (which still point to the real URLs) or
  start from `codeforces.com`. You can disable URL rewriting in the popup
  if you'd rather have a working refresh button at the cost of seeing your
  handle in the address bar.
- **Submission clicks still work.** Only the displayed text is masked; the
  underlying `href` is untouched.
- Changing the handle in the popup automatically reloads any open Codeforces
  tabs so the new mask applies cleanly.

## Files

```
manifest.json   MV3 manifest (Chrome + Firefox)
content.js      injected into codeforces.com pages at document_start
popup.html/css/js   tiny config UI (handle + toggles)
icons/          extension icons (16 / 32 / 48 / 128 px)
```

## Security & privacy

- All masking happens in the page's own context; nothing is sent off-device.
- The handle is stored in `chrome.storage.local` (or `browser.storage.local`
  on Firefox), which is local to your browser profile and isolated from web
  pages.
- The handle is injected only into a regex compiled from a strictly
  validated string (`[A-Za-z0-9._\-]{1,64}`), so there is no way to escape
  the regex into something that could match unrelated text.
- The script never modifies form `value`s or link `href`s, so it can't
  silently change the data you submit to Codeforces.
- An anti-flicker style hides the page for the few milliseconds needed to
  perform the first mask pass; a 3-second fail-safe guarantees the page is
  never left blank.

## License

MIT &mdash; see [LICENSE](LICENSE).
