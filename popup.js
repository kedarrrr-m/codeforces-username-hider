/*
 * Codeforces Username Hider - popup script.
 *
 * Reads/writes a single { username, enabled, maskUrl } record in
 * chrome.storage.local. Nothing is sent over the network.
 */
(function () {
  "use strict";

  var STORAGE_KEY = "cfUsernameHiderConfig";

  var api = (typeof browser !== "undefined" && browser && browser.storage)
    ? browser
    : (typeof chrome !== "undefined" ? chrome : null);

  var $username = document.getElementById("username");
  var $maskUrl  = document.getElementById("maskUrl");
  var $enabled  = document.getElementById("enabled");
  var $save     = document.getElementById("save");
  var $status   = document.getElementById("status");
  var $permBox  = document.getElementById("permBox");
  var $grantBtn = document.getElementById("grantPerm");

  // Required host permissions for the content script to run.
  var REQUIRED_ORIGINS = [
    "*://codeforces.com/*",
    "*://*.codeforces.com/*"
  ];

  function setStatus(text, kind) {
    $status.textContent = text || "";
    $status.className = "status" + (kind ? " " + kind : "");
    if (text) {
      setTimeout(function () {
        if ($status.textContent === text) {
          $status.textContent = "";
          $status.className = "status";
        }
      }, 2500);
    }
  }

  function getConfig() {
    return new Promise(function (resolve) {
      if (!api || !api.storage || !api.storage.local) return resolve({});
      try {
        var maybe = api.storage.local.get([STORAGE_KEY], function (res) {
          resolve((res && res[STORAGE_KEY]) || {});
        });
        if (maybe && typeof maybe.then === "function") {
          maybe.then(function (res) {
            resolve((res && res[STORAGE_KEY]) || {});
          }).catch(function () { resolve({}); });
        }
      } catch (e) { resolve({}); }
    });
  }

  function saveConfig(cfg) {
    return new Promise(function (resolve, reject) {
      if (!api || !api.storage || !api.storage.local) {
        return reject(new Error("storage unavailable"));
      }
      var payload = {};
      payload[STORAGE_KEY] = cfg;
      try {
        var maybe = api.storage.local.set(payload, function () {
          var err = api.runtime && api.runtime.lastError;
          if (err) reject(new Error(err.message || String(err)));
          else resolve();
        });
        if (maybe && typeof maybe.then === "function") {
          maybe.then(resolve).catch(reject);
        }
      } catch (e) { reject(e); }
    });
  }

  // Reject usernames that contain anything other than what Codeforces allows
  // (letters, digits, underscore, hyphen, dot). This also prevents the user
  // from accidentally putting a regex metacharacter into the field.
  var VALID_USERNAME_RE = /^[A-Za-z0-9._\-]{1,64}$/;

  function load() {
    getConfig().then(function (cfg) {
      $username.value = cfg.username || "";
      $maskUrl.checked = cfg.maskUrl !== false;          // default true
      $enabled.checked = cfg.enabled !== false;          // default true
    });
  }

  function save() {
    var name = $username.value.trim();
    if (name && !VALID_USERNAME_RE.test(name)) {
      setStatus("Invalid handle.", "err");
      return;
    }
    var cfg = {
      username: name,
      maskUrl:  !!$maskUrl.checked,
      enabled:  !!$enabled.checked
    };
    saveConfig(cfg).then(function () {
      setStatus("Saved.", "ok");
    }).catch(function (e) {
      setStatus("Error: " + (e && e.message ? e.message : "save failed"), "err");
    });
  }

  // ---- host permission flow (Firefox MV3 requires explicit grant) -------
  function checkPermissions() {
    if (!api || !api.permissions || !api.permissions.contains) {
      // Permissions API unavailable - assume Chrome where host_permissions
      // are granted at install time.
      $permBox.hidden = true;
      return Promise.resolve(true);
    }
    return new Promise(function (resolve) {
      try {
        var maybe = api.permissions.contains(
          { origins: REQUIRED_ORIGINS },
          function (granted) { resolve(!!granted); }
        );
        if (maybe && typeof maybe.then === "function") {
          maybe.then(function (g) { resolve(!!g); }).catch(function () { resolve(false); });
        }
      } catch (e) { resolve(false); }
    }).then(function (granted) {
      $permBox.hidden = granted;
      return granted;
    });
  }

  function requestPermissions() {
    if (!api || !api.permissions || !api.permissions.request) {
      setStatus("Permissions API unavailable.", "err");
      return;
    }
    // permissions.request must be called from a user gesture (the click).
    try {
      var maybe = api.permissions.request(
        { origins: REQUIRED_ORIGINS },
        function (granted) {
          afterGrant(granted);
        }
      );
      if (maybe && typeof maybe.then === "function") {
        maybe.then(afterGrant).catch(function () { afterGrant(false); });
      }
    } catch (e) {
      setStatus("Could not request permission.", "err");
    }
  }

  function afterGrant(granted) {
    if (granted) {
      $permBox.hidden = true;
      setStatus("Granted. Reload Codeforces tabs.", "ok");
    } else {
      setStatus("Permission denied.", "err");
    }
  }

  $grantBtn.addEventListener("click", requestPermissions);
  $save.addEventListener("click", save);
  $username.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); save(); }
  });

  load();
  checkPermissions();
})();
