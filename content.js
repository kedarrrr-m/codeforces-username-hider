/*
 * Codeforces Username Hider — content script.
 *
 * Replaces every visible occurrence of the configured username with "***",
 * masks submission IDs (while keeping the link clickable), and rewrites the
 * URL bar so the username / submission ID never appears there either.
 *
 * Runs at document_start. All work is local; the script never makes network
 * requests and only reads from chrome.storage.local.
 */
(function () {
  "use strict";

  // ---- constants ---------------------------------------------------------
  var STORAGE_KEY = "cfUsernameHiderConfig";
  var MASK = "***";
  // Tags whose text content we must not modify (would break the page).
  var SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1,
    CODE: 0, // we still mask CODE because usernames can appear in code blocks visually
    // (kept here for clarity; CODE is allowed)
  };
  delete SKIP_TAGS.CODE;
  // Element attributes that commonly contain the username as visible text.
  var ATTR_LIST = ["title", "aria-label", "alt", "data-original-title"];

  // Cross-browser API handle. Both Chrome and Firefox expose `chrome` in MV3;
  // Firefox also exposes `browser` with promises. Prefer `browser` if present.
  var api = (typeof browser !== "undefined" && browser && browser.storage)
    ? browser
    : (typeof chrome !== "undefined" ? chrome : null);

  if (!api || !api.storage || !api.storage.local) {
    // Nothing we can do without storage; fail open (don't break the page).
    return;
  }

  // ---- anti-flicker ------------------------------------------------------
  // Hide the page until we've done the first masking pass so the user never
  // sees their real username. We always remove this style — even on errors —
  // so the page is never left blank.
  var antiFlickerStyle = null;
  function applyAntiFlicker() {
    try {
      antiFlickerStyle = document.createElement("style");
      antiFlickerStyle.setAttribute("data-cf-username-hider", "antiflicker");
      antiFlickerStyle.textContent = "html { visibility: hidden !important; }";
      var root = document.documentElement || document;
      root.appendChild(antiFlickerStyle);
    } catch (e) { /* ignore */ }
  }
  function removeAntiFlicker() {
    try {
      if (antiFlickerStyle && antiFlickerStyle.parentNode) {
        antiFlickerStyle.parentNode.removeChild(antiFlickerStyle);
      }
    } catch (e) { /* ignore */ }
    antiFlickerStyle = null;
  }
  // Fail-safe: never leave the page blank for more than 3s.
  setTimeout(removeAntiFlicker, 3000);

  applyAntiFlicker();

  // ---- helpers -----------------------------------------------------------
  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function getConfig() {
    return new Promise(function (resolve) {
      var settled = false;
      var done = function (v) {
        if (settled) return;
        settled = true;
        resolve(v);
      };
      // Hard timeout in case storage hangs.
      var t = setTimeout(function () { done(null); }, 1500);
      try {
        var maybe = api.storage.local.get([STORAGE_KEY], function (res) {
          clearTimeout(t);
          done(res && res[STORAGE_KEY] ? res[STORAGE_KEY] : null);
        });
        // Firefox returns a promise as well.
        if (maybe && typeof maybe.then === "function") {
          maybe.then(function (res) {
            clearTimeout(t);
            done(res && res[STORAGE_KEY] ? res[STORAGE_KEY] : null);
          }).catch(function () {
            clearTimeout(t);
            done(null);
          });
        }
      } catch (e) {
        clearTimeout(t);
        done(null);
      }
    });
  }

  // Patterns are built once we know the username.
  var username = null;
  var usernameLower = null;
  var textPattern = null;        // matches the username inside a text run
  var pathPattern = null;        // matches "/USERNAME" inside a URL pathname

  function buildPatterns(name) {
    username = name;
    usernameLower = name.toLowerCase();
    // Username lookahead/lookbehind: CF usernames are made of letters, digits,
    // underscore and (rarely) hyphen. Reject if surrounded by any of those so
    // we don't half-replace longer identifiers.
    var word = "[A-Za-z0-9_\\-]";
    textPattern = new RegExp(
      "(?<!" + word + ")" + escapeRegex(name) + "(?!" + word + ")",
      "gi"
    );
    // In URL paths, the only thing that should bound a username is a "/", "?",
    // "#", or end-of-string. We also require a leading "/" so we don't match
    // "notjohn" when the username is "john".
    pathPattern = new RegExp(
      "/" + escapeRegex(name) + "(?=[/?#]|$)",
      "gi"
    );
  }

  function maybeMask(str) {
    if (!str || !textPattern) return str;
    // Cheap pre-filter: skip the regex if the substring isn't even present.
    if (str.toLowerCase().indexOf(usernameLower) === -1) return str;
    return str.replace(textPattern, MASK);
  }

  // ---- masking primitives ------------------------------------------------
  function maskTextNode(node) {
    var v = node.nodeValue;
    if (!v) return;
    var p = node.parentNode;
    if (p && p.nodeType === 1 && SKIP_TAGS[p.tagName]) return;
    var m = maybeMask(v);
    if (m !== v) node.nodeValue = m;
  }

  function maskAttributes(el) {
    for (var i = 0; i < ATTR_LIST.length; i++) {
      var a = ATTR_LIST[i];
      if (!el.hasAttribute(a)) continue;
      var v = el.getAttribute(a);
      var m = maybeMask(v);
      if (m !== v) el.setAttribute(a, m);
    }
    // Inputs/textareas: never modify .value (would corrupt forms), but we do
    // mask the visible "placeholder".
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      if (el.hasAttribute("placeholder")) {
        var pv = el.getAttribute("placeholder");
        var pm = maybeMask(pv);
        if (pm !== pv) el.setAttribute("placeholder", pm);
      }
    }
  }

  // Submission links have href like /contest/123/submission/456 (or
  // /gym/.../submission/N, /problemsets/.../submission/N etc.). The visible
  // text is normally just the digits. We mask the text but preserve the href
  // so clicking still navigates to the real submission page.
  var SUBMISSION_HREF_RE = /\/submission\/\d+(?:[\/?#]|$)/i;
  function maskSubmissionLink(a) {
    var href = a.getAttribute("href") || a.href || "";
    if (!href || !SUBMISSION_HREF_RE.test(href)) return;
    if (a.dataset && a.dataset.cfHidden === "submission") return;
    var text = a.textContent;
    if (!text) return;
    // Only rewrite if the link is just a number (the submission ID) — never
    // overwrite richer link content like "View submission".
    if (/^\s*\d+\s*$/.test(text)) {
      a.textContent = MASK;
      if (a.dataset) a.dataset.cfHidden = "submission";
    }
  }

  // ---- whole-subtree pass -----------------------------------------------
  function processSubtree(root) {
    if (!root) return;
    if (root.nodeType === 3) { // Text
      maskTextNode(root);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) {
      return;
    }
    if (root.nodeType === 1) {
      if (SKIP_TAGS[root.tagName]) return;
      maskAttributes(root);
      if (root.tagName === "A") maskSubmissionLink(root);
    }

    // Walk descendants in one pass: text + element nodes only.
    var SHOW = NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT;
    var walker;
    try {
      walker = document.createTreeWalker(root, SHOW, {
        acceptNode: function (n) {
          if (n.nodeType === 3) {
            var p = n.parentNode;
            if (p && p.nodeType === 1 && SKIP_TAGS[p.tagName]) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          }
          if (n.nodeType === 1) {
            if (SKIP_TAGS[n.tagName]) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_REJECT;
        }
      });
    } catch (e) {
      return;
    }
    var n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 3) {
        maskTextNode(n);
      } else {
        maskAttributes(n);
        if (n.tagName === "A") maskSubmissionLink(n);
      }
    }
  }

  // ---- URL bar masking ---------------------------------------------------
  // history.replaceState lets us change what the URL bar shows without
  // triggering a navigation. We never modify the *actual* URL the page was
  // loaded with, so JS that already ran with the real path is unaffected.
  // Caveat: if the user manually refreshes the masked URL, the server will
  // 404; this is documented in the README.
  function maskCurrentUrl() {
    if (!username) return;
    if (cachedConfig && cachedConfig.maskUrl === false) return;
    try {
      var url = new URL(window.location.href);
      var pathname = url.pathname;
      var newPathname = pathname
        .replace(pathPattern, "/" + MASK)
        .replace(/(\/submission\/)\d+/gi, "$1" + MASK);

      var search = url.search;
      if (search && username) {
        try {
          var params = new URLSearchParams(search);
          var changed = false;
          var entries = [];
          params.forEach(function (v, k) { entries.push([k, v]); });
          for (var i = 0; i < entries.length; i++) {
            var k = entries[i][0], v = entries[i][1];
            if (!v) continue;
            var mv = maybeMask(v);
            if (mv !== v) {
              params.set(k, mv);
              changed = true;
            }
          }
          if (changed) search = "?" + params.toString();
        } catch (e) { /* ignore */ }
      }

      var newHref = url.origin + newPathname + search + url.hash;
      if (newHref !== url.href) {
        history.replaceState(history.state, "", newHref);
      }
    } catch (e) { /* ignore */ }
  }

  // Re-mask URL after the page calls pushState/replaceState (SPA-like nav)
  // or when a popstate fires. We wrap the originals once.
  var historyPatched = false;
  function patchHistory() {
    if (historyPatched) return;
    historyPatched = true;
    try {
      var origPush = history.pushState;
      var origReplace = history.replaceState;
      history.pushState = function () {
        var r = origPush.apply(this, arguments);
        try { maskCurrentUrl(); } catch (e) {}
        return r;
      };
      history.replaceState = function () {
        var r = origReplace.apply(this, arguments);
        try { maskCurrentUrl(); } catch (e) {}
        return r;
      };
      window.addEventListener("popstate", function () {
        try { maskCurrentUrl(); } catch (e) {}
      });
    } catch (e) { /* ignore */ }
  }

  // ---- DOM-ready helper --------------------------------------------------
  function whenRootReady() {
    return new Promise(function (resolve) {
      if (document.documentElement) return resolve();
      var obs = new MutationObserver(function () {
        if (document.documentElement) {
          obs.disconnect();
          resolve();
        }
      });
      obs.observe(document, { childList: true, subtree: true });
    });
  }

  // ---- main --------------------------------------------------------------
  var cachedConfig = null;
  var observer = null;

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === "childList") {
          for (var j = 0; j < m.addedNodes.length; j++) {
            processSubtree(m.addedNodes[j]);
          }
        } else if (m.type === "characterData") {
          maskTextNode(m.target);
        } else if (m.type === "attributes") {
          var t = m.target;
          if (t && t.nodeType === 1) {
            maskAttributes(t);
            if (t.tagName === "A") maskSubmissionLink(t);
          }
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTR_LIST.concat(["href", "placeholder"])
    });
  }

  (function main() {
    getConfig().then(function (cfg) {
      cachedConfig = cfg;
      if (!cfg || cfg.enabled === false || !cfg.username || !String(cfg.username).trim()) {
        // No username configured — bail out without altering the page.
        removeAntiFlicker();
        return;
      }
      buildPatterns(String(cfg.username).trim());

      whenRootReady().then(function () {
        try {
          // 1. Mask URL first (cheap, hides the address bar instantly).
          maskCurrentUrl();
          patchHistory();

          // 2. Mask whatever DOM exists right now.
          if (document.documentElement) processSubtree(document.documentElement);

          // 3. Watch for future mutations.
          startObserver();

          // 4. Safety re-passes — some Codeforces widgets (rating change,
          //    standings) replace large chunks of DOM after load.
          if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", function () {
              processSubtree(document.documentElement);
              maskCurrentUrl();
            }, { once: true });
          }
          window.addEventListener("load", function () {
            processSubtree(document.documentElement);
            maskCurrentUrl();
          }, { once: true });

          // 5. If config changes (user edits username in popup), reload so
          //    the new mask applies cleanly without leaving stale text.
          try {
            api.storage.onChanged.addListener(function (changes, area) {
              if (area === "local" && changes && changes[STORAGE_KEY]) {
                window.location.reload();
              }
            });
          } catch (e) { /* ignore */ }
        } finally {
          removeAntiFlicker();
        }
      }).catch(function () {
        removeAntiFlicker();
      });
    }).catch(function () {
      removeAntiFlicker();
    });
  })();
})();
