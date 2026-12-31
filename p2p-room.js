// Built from p2p-room.src.js with Trystero 0.27.0 (MIT, Dan Motzenbecker) included.

// ../node_modules/@trystero-p2p/core/dist/primitives.mjs
var encoder = /* @__PURE__ */ new TextEncoder();
var decoder = /* @__PURE__ */ new TextDecoder();
var libName = "Trystero";
var libId = "trystero";
var domainTag = (name2, version) => `${libId}:${name2}:v${version}`;
var socketInitialFailureSymbol = /* @__PURE__ */ Symbol.for(`${libId}.socketInitialFailure`);
var pluginSlotSymbol = /* @__PURE__ */ Symbol.for(`${libId}.slot`);
var mkErr = (msg) => /* @__PURE__ */ new Error(`${libName}: ${msg}`);
var unreachable = (x2) => {
  throw mkErr(x2);
};
var toJson = JSON.stringify;
var fromJson = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    throw mkErr(`failed to parse JSON (${s.length} bytes)`);
  }
};
var encodeBytes = (txt) => encoder.encode(txt);
var encodeBytesInto = (txt, dest) => encoder.encodeInto(txt, dest);
var utf8ByteLength = (txt) => {
  let bytes = 0;
  for (let i = 0; i < txt.length; i++) {
    const code = txt.charCodeAt(i);
    if (code < 128) bytes += 1;
    else if (code < 2048) bytes += 2;
    else if (code >= 55296 && code <= 56319 && i + 1 < txt.length && (txt.charCodeAt(i + 1) & 64512) === 56320) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
};
var decodeBytes = (buf) => decoder.decode(buf);
var b64UrlEncodeOpts = {
  alphabet: "base64url",
  omitPadding: true
};
var b64UrlDecodeOpts = { alphabet: "base64url" };
var nativeToBase64 = Uint8Array.prototype.toBase64;
var nativeFromBase64 = Uint8Array.fromBase64;
var toBase64Url = typeof nativeToBase64 === "function" ? (bytes) => nativeToBase64.call(bytes, b64UrlEncodeOpts) : (bytes) => {
  let bin = "";
  for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};
var fromBase64Url = typeof nativeFromBase64 === "function" ? (b64url) => nativeFromBase64(b64url, b64UrlDecodeOpts) : (b64url) => {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(padded + "=".repeat((4 - padded.length % 4) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
var base62Alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
var base64UrlRe = /^[A-Za-z0-9_-]+$/;
var bytesToBigInt = (bytes) => {
  let res = 0n;
  for (const b of bytes) res = res << 8n | BigInt(b);
  return res;
};
var bytesMatch = (a, b) => {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
};
var hash32 = (str) => {
  const bytes = encodeBytes(str);
  let h = 2166136261;
  for (let i = 0; i < bytes.byteLength; i++) h = Math.imul(h ^ bytes[i], 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  return (h ^ h >>> 16) >>> 0;
};
var createBoundedCache = (maxSize = 4096) => {
  const map = /* @__PURE__ */ new Map();
  return {
    get size() {
      return map.size;
    },
    get: (key) => {
      if (!map.has(key)) return;
      const value = map.get(key);
      map.delete(key);
      map.set(key, value);
      return value;
    },
    has: (key) => map.has(key),
    set: (key, value) => {
      if (map.has(key)) map.delete(key);
      else if (map.size >= maxSize) {
        const oldest = map.keys().next().value;
        if (oldest !== void 0) map.delete(oldest);
      }
      map.set(key, value);
    },
    delete: (key) => map.delete(key),
    clear: () => map.clear(),
    keys: () => [...map.keys()],
    entries: () => [...map.entries()]
  };
};

// ../node_modules/@trystero-p2p/core/dist/emitter.mjs
var noOp = () => {
};
var logHandlerErr = (kind, err) => console.error(`${libName} ${kind} error:`, err);
var createEventEmitter = (kind, onActiveChange) => {
  const subs = /* @__PURE__ */ new Set();
  let clearEpoch = 0;
  const invoke = (handler, args) => {
    try {
      const res = handler(...args);
      if (res && typeof res.then === "function") Promise.resolve(res).catch((err) => logHandlerErr(kind, err));
    } catch (err) {
      logHandlerErr(kind, err);
    }
  };
  return [
    (handler, options, getReplayItems) => {
      if (typeof handler !== "function") throw mkErr(`${kind.endsWith("handler") ? kind : `${kind} handler`} must be a function`);
      const signal = options?.signal;
      if (signal?.aborted) return noOp;
      const once = Boolean(options?.once);
      const abortCleanup = signal ? new AbortController() : null;
      let state;
      const unsub = () => {
        switch (state.phase) {
          case "closed":
            return;
          case "replaying": {
            const cleanup = state.abortCleanup;
            state = { phase: "closed" };
            cleanup?.abort();
            return;
          }
          case "live": {
            const { entry: liveEntry, abortCleanup: cleanup } = state;
            state = { phase: "closed" };
            cleanup?.abort();
            if (subs.delete(liveEntry) && subs.size === 0) onActiveChange?.(false);
            return;
          }
          default:
            unreachable(state);
        }
      };
      const entry = [(...args) => {
        if (state.phase !== "live") return;
        if (once) unsub();
        invoke(handler, args);
      }, unsub];
      const activateAfterReplay = () => {
        switch (state.phase) {
          case "replaying": {
            if (state.epoch !== clearEpoch) {
              unsub();
              return;
            }
            const wasEmpty = subs.size === 0;
            state = {
              phase: "live",
              entry,
              abortCleanup: state.abortCleanup
            };
            subs.add(entry);
            if (wasEmpty) onActiveChange?.(true);
            return;
          }
          case "live":
          case "closed":
            return;
          default:
            unreachable(state);
        }
      };
      state = {
        phase: "replaying",
        epoch: clearEpoch,
        abortCleanup
      };
      if (abortCleanup && signal) signal.addEventListener("abort", unsub, {
        once: true,
        signal: abortCleanup.signal
      });
      if (options?.replay && getReplayItems) {
        const currentPhase = () => state;
        for (const item of getReplayItems()) {
          const cur = currentPhase();
          if (cur.phase !== "replaying" || cur.epoch !== clearEpoch) {
            unsub();
            break;
          }
          if (once) unsub();
          invoke(handler, item);
        }
      }
      activateAfterReplay();
      return unsub;
    },
    (...args) => {
      for (const sub of Array.from(subs)) sub[0](...args);
    },
    () => {
      clearEpoch++;
      for (const sub of Array.from(subs)) sub[1]();
    },
    () => subs.size > 0
  ];
};
var initSingleHandler = (name2, onChange) => {
  let current = null;
  return [
    (handler, options) => {
      if (typeof handler !== "function") throw mkErr(`${name2} handler must be a function`);
      const signal = options?.signal;
      if (signal?.aborted) return noOp;
      if (current) throw mkErr(`${name2} handler already registered; unsubscribe first`);
      const once = Boolean(options?.once);
      const abortCleanup = signal ? new AbortController() : null;
      let active = true;
      const unsub = () => {
        if (!active) return;
        active = false;
        abortCleanup?.abort();
        if (current?.[1] === unsub) {
          current = null;
          onChange?.(null);
        }
      };
      const call = ((...args) => {
        if (!active) return;
        if (once) unsub();
        return handler(...args);
      });
      current = [call, unsub];
      if (abortCleanup && signal) signal.addEventListener("abort", unsub, {
        once: true,
        signal: abortCleanup.signal
      });
      onChange?.(call);
      return unsub;
    },
    () => current?.[0] ?? null,
    () => current?.[1]()
  ];
};

// ../node_modules/@trystero-p2p/core/dist/utils.mjs
var lockMethods = (target, methodNames) => {
  for (const name2 of methodNames) {
    const fn2 = target[name2];
    Object.defineProperty(target, name2, {
      get: () => fn2,
      set: () => {
        throw new TypeError(`${libName}: ${name2} is a method; call ${name2}(handler), which returns an unsubscribe function`);
      },
      enumerable: true,
      configurable: true
    });
  }
  return target;
};
var authMetaKey = `__${libId}Auth`;
var cmpStr = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var warn = (msg) => console.warn(`${libName}: ${msg}`);
var warnNoPeer = (id) => warn(`no peer with id ${id} found`);
var warnEphemeralAdmin = () => warn("roles({selfAsAdmin: true}) with an ephemeral identity orphans the room on close; use identity: 'local' or an imported UserIdentity");
var logErr = (kind, err) => console.error(`${libName} ${kind} error:`, err);
var logActionHandlerErr = (err) => logErr("action handler", err);
var peerDisconnectedMsg = "peer disconnected";
var peerDisconnectedErr = /* @__PURE__ */ mkErr(peerDisconnectedMsg);
var peerBannedMsg = "peer banned";
var peerBannedErr = /* @__PURE__ */ mkErr(peerBannedMsg);
var mkBannedErr = (reason, peerId) => ({
  code: "banned",
  message: reason ? `${peerBannedMsg}: ${reason}` : peerBannedMsg,
  ...reason !== void 0 ? { reason } : {},
  ...peerId ? { peerId } : {}
});
var peerLeftRoomErr = /* @__PURE__ */ mkErr("peer left room");
var roomLeftErr = /* @__PURE__ */ mkErr("room left");
var roomFullMsg = "room full";
var roomFullErr = /* @__PURE__ */ mkErr(roomFullMsg);
var operationAbortedMsg = "operation aborted";
var insufficientAuthPrefix = "insufficient authority";
var invalidP256KeyErr = /* @__PURE__ */ mkErr("invalid ECDSA P-256 public key");
var posSafeIntErr = (name2) => mkErr(`${name2} must be a positive safe integer`);
var requiresRolesErr = (feature) => mkErr(`${feature} requires roles() in joinRoom config`);
var selfCertRoomRolesErr = /* @__PURE__ */ requiresRolesErr("self-certifying room ID");
var actionRedefinedErr = (type) => mkErr(`action type "${type}" cannot be redefined`);
var invalidActionMsg = (what) => `invalid action ${what}`;
var noActivePeerMsg = (id) => `no active peer with id ${id}`;
var requiredErr = (field) => mkErr(`${field} is required`);
var { floor } = Math;
var alloc = (n, f) => Array(n).fill(void 0).map(f);
var base62UnbiasedLimit = 248;
var genId = (n) => {
  if (n <= 0) return "";
  const buf = new Uint8Array(Math.ceil(n * 1.15) + 4);
  let out = "";
  while (out.length < n) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.byteLength && out.length < n; i++) {
      const b = buf[i];
      if (b < base62UnbiasedLimit) out += base62Alphabet[b % 62];
    }
  }
  return out;
};
var all = /* @__PURE__ */ Promise.all.bind(Promise);
var isBrowser = typeof window !== "undefined";
var entries = Object.entries;
var fromEntries = Object.fromEntries;
var keys = Object.keys;
var values = Object.values;
var noOp2 = () => {
};
var candidateType = "candidate";
var resetTimer = (timer) => {
  if (timer !== null && timer !== void 0) clearTimeout(timer);
  return null;
};
var unrefTimer = (t) => {
  t?.unref?.();
};
var toErrorMessage = (reason, fallback) => {
  if (reason instanceof Error && reason.message) return reason.message;
  if (typeof reason === "string" && reason) return reason;
  return toJson(reason ?? fallback);
};
var toError = (reason, fallback) => reason instanceof Error ? reason : mkErr(toErrorMessage(reason, fallback));
var topicPath = (...parts) => toJson(parts);
var shuffle = (xs, seed) => {
  const a = [...xs];
  let state = (Math.trunc(seed) || 1) >>> 0;
  const rand = () => {
    state = state + 1831565813 >>> 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  let i = a.length;
  while (i) {
    const j = floor(rand() * i--);
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
};
var strToNum = (str, limit = Number.MAX_SAFE_INTEGER) => hash32(str) % limit;
var protocolViolations = /* @__PURE__ */ new WeakSet();
var markProtocolViolation = (err) => {
  protocolViolations.add(err);
  return err;
};
var mkViolationErr = (msg) => markProtocolViolation(mkErr(msg));
var userIdRegex = /* @__PURE__ */ new RegExp(`^[0-9A-Za-z]{${22}}$`);
var selfCertifyingRoomRegex = /* @__PURE__ */ new RegExp(`^(.+)~([0-9A-Za-z]{${22}})$`);
var splitSelfCertRoom = (roomId) => {
  const match = selfCertifyingRoomRegex.exec(roomId);
  return match?.[1] && match[2] ? [match[1], match[2]] : [roomId, null];
};
var formatSelfCertifyingRoomId = (base, userId) => `${splitSelfCertRoom(base)[0]}~${userId}`;
var toPayloadSource = (data) => {
  if (typeof Blob !== "undefined" && data instanceof Blob) return [2, data];
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) return [2, data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)];
  const isText = typeof data === "string";
  return [isText ? 0 : 1, encodeBytes(isText ? data : toJson(data))];
};
var hasIceUrl = (servers, pattern) => servers.some(({ urls }) => [urls].flat().some((url) => pattern.test(url)));
var isObj = (v) => Boolean(v && typeof v === "object" && !Array.isArray(v));
var isStr = (v) => typeof v === "string" && v.length > 0;
var isPosSafeInt = (n) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
var isValidSig = (s) => typeof s === "string" && s.length >= 64 && s.length <= 128;
var validateRoleCertificateShape = (c) => isObj(c) && c["v"] === 1 && isStr(c["certId"]) && isStr(c["issuerPubKey"]) && isStr(c["subUserId"]) && isStr(c["appId"]) && isStr(c["roomId"]) && Array.isArray(c["roles"]) && c["roles"].length > 0 && c["roles"].every(isStr) && isPosSafeInt(c["seq"]) && isPosSafeInt(c["iat"]) && isValidSig(c["sig"]);
var createWindowCounter = (maxEntries, limit, windowMs = 3e4) => {
  const map = createBoundedCache(maxEntries);
  return [
    (id) => {
      const now2 = Date.now();
      let cur = map.get(id);
      if (!cur || now2 - cur[1] > windowMs) {
        cur = [0, now2];
        map.set(id, cur);
      }
      return ++cur[0] >= limit;
    },
    (id) => {
      map.delete(id);
    },
    (id) => {
      const cur = map.get(id);
      return Boolean(cur && Date.now() - cur[1] <= windowMs && cur[0] >= limit);
    }
  ];
};

// ../node_modules/@trystero-p2p/core/dist/anti-entropy.mjs
var defaultFanout = 2;
var defaultPullTimeoutMs = 1500;
var defaultPeriodicIntervalMs = 15e3;
var defaultMaxPages = 32;
var timeoutCooldownMs = 1e4;
var isValidSyncCursor = (c) => c === void 0 || typeof c === "string" && c.length <= 512;
var hashWithSeed = (value, seed) => {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
};
var occupiesFanoutSlot = (state) => state.phase === "in-flight" || state.phase === "completed";
var createAntiEntropySync = ({ fanout = defaultFanout, pullTimeoutMs = defaultPullTimeoutMs, periodicIntervalMs = defaultPeriodicIntervalMs, maxPages = defaultMaxPages, canSync = () => true, getDirectPeers, isPeerSendable, sendPull }) => {
  const seed = crypto.getRandomValues(/* @__PURE__ */ new Uint32Array(1))[0];
  const peerStates = /* @__PURE__ */ new Map();
  let schedulerPhase = "active";
  let periodicCursor = 0;
  const countCompleted = () => {
    let count = 0;
    for (const state of peerStates.values()) if (state.phase === "completed") count++;
    return count;
  };
  const countActiveOrCompleted = () => {
    let count = 0;
    for (const state of peerStates.values()) if (occupiesFanoutSlot(state)) count++;
    return count;
  };
  const hasInFlight = () => {
    for (const state of peerStates.values()) if (state.phase === "in-flight") return true;
    return false;
  };
  const clearPeerState = (peerId) => {
    const cur = peerStates.get(peerId);
    if (!cur) return;
    switch (cur.phase) {
      case "in-flight":
        resetTimer(cur.timer);
        peerStates.delete(peerId);
        return;
      case "completed":
      case "cooldown":
        peerStates.delete(peerId);
        return;
      default:
        unreachable(cur);
    }
  };
  const isCoolingDown = (peerId, now2) => {
    const cur = peerStates.get(peerId);
    if (cur?.phase !== "cooldown") return false;
    if (now2 >= cur.until) {
      peerStates.delete(peerId);
      return false;
    }
    return true;
  };
  const selectRankedPeers = (skipCooldown = true) => {
    const now2 = Date.now();
    return getDirectPeers().filter((id) => isPeerSendable(id) && (!skipCooldown || !isCoolingDown(id, now2))).map((id) => [id, hashWithSeed(id, seed)]).sort((a, b) => a[1] - b[1] || cmpStr(a[0], b[0])).map(([id]) => id);
  };
  const transitionFailedPull = (peerId, pullId) => {
    const cur = peerStates.get(peerId);
    if (schedulerPhase === "closed" || cur?.phase !== "in-flight" || cur.pullId !== pullId) return;
    resetTimer(cur.timer);
    if (isPeerSendable(peerId)) peerStates.set(peerId, {
      phase: "cooldown",
      until: Date.now() + timeoutCooldownMs
    });
    else peerStates.delete(peerId);
    if (countCompleted() < fanout) fillFanout();
  };
  const makePullTimer = (peerId, pullId) => {
    const timer = setTimeout(() => transitionFailedPull(peerId, pullId), pullTimeoutMs);
    unrefTimer(timer);
    return timer;
  };
  const startPull = (peerId, cursor, pages = 0, preserveStaleDigest = false) => {
    if (schedulerPhase === "closed" || !canSync() || pages >= maxPages || !isPeerSendable(peerId)) {
      clearPeerState(peerId);
      return false;
    }
    const prev = peerStates.get(peerId);
    if (prev?.phase === "in-flight") resetTimer(prev.timer);
    const pullId = /* @__PURE__ */ Symbol();
    const timer = makePullTimer(peerId, pullId);
    peerStates.set(peerId, {
      phase: "in-flight",
      pullId,
      timer,
      pages: pages + 1,
      staleDigest: preserveStaleDigest
    });
    Promise.resolve().then(() => sendPull(peerId, cursor)).catch(() => transitionFailedPull(peerId, pullId));
    return true;
  };
  const fillFanout = () => {
    if (schedulerPhase === "closed" || !canSync()) return;
    let activeOrCompleted = countActiveOrCompleted();
    for (const candidate of selectRankedPeers()) {
      if (activeOrCompleted >= fanout) break;
      if (!peerStates.has(candidate) && startPull(candidate)) activeOrCompleted++;
    }
  };
  const pullPeer = (peerId, force = false) => {
    if (schedulerPhase === "closed" || !canSync()) return;
    const cur = peerStates.get(peerId);
    if (!cur) {
      startPull(peerId);
      return;
    }
    switch (cur.phase) {
      case "in-flight":
        if (force && !cur.staleDigest) peerStates.set(peerId, {
          ...cur,
          staleDigest: true
        });
        return;
      case "completed":
        if (force) startPull(peerId);
        return;
      case "cooldown":
        startPull(peerId);
        return;
      default:
        unreachable(cur);
    }
  };
  const onSyncPage = (fromPeerId, nextCursor) => {
    const cur = peerStates.get(fromPeerId);
    if (schedulerPhase === "closed" || cur?.phase !== "in-flight") return;
    if (nextCursor && cur.pages < maxPages) {
      startPull(fromPeerId, nextCursor, cur.pages, cur.staleDigest);
      return;
    }
    resetTimer(cur.timer);
    if (cur.staleDigest) {
      peerStates.delete(fromPeerId);
      startPull(fromPeerId);
      return;
    }
    peerStates.set(fromPeerId, { phase: "completed" });
  };
  const onPeerJoined = (peerId, forcePull = false) => {
    if (schedulerPhase === "closed") return;
    const cur = peerStates.get(peerId);
    if (cur?.phase === "in-flight") {
      if (!cur.staleDigest) peerStates.set(peerId, {
        ...cur,
        staleDigest: true
      });
    } else peerStates.delete(peerId);
    if (forcePull) pullPeer(peerId, true);
    fillFanout();
  };
  const onPeerDisconnected = (peerId) => {
    clearPeerState(peerId);
    if (schedulerPhase !== "closed" && countCompleted() < fanout) fillFanout();
  };
  const scheduleRepull = () => {
    if (schedulerPhase !== "active" || getDirectPeers().length === 0) return;
    schedulerPhase = "repull-queued";
    queueMicrotask(() => {
      if (schedulerPhase !== "repull-queued") return;
      schedulerPhase = "active";
      if (!canSync()) return;
      for (const [pid, state] of peerStates) switch (state.phase) {
        case "completed":
          peerStates.delete(pid);
          break;
        case "in-flight":
          if (!state.staleDigest) peerStates.set(pid, {
            ...state,
            staleDigest: true
          });
          break;
        case "cooldown":
          break;
        default:
          unreachable(state);
      }
      fillFanout();
    });
  };
  const periodicTimer = periodicIntervalMs > 0 ? setInterval(() => {
    if (schedulerPhase === "closed" || !canSync() || hasInFlight()) return;
    let ranked = selectRankedPeers();
    if (ranked.length === 0) ranked = selectRankedPeers(false);
    if (ranked.length === 0) return;
    const pick = ranked[periodicCursor++ % ranked.length];
    startPull(pick);
  }, periodicIntervalMs) : void 0;
  unrefTimer(periodicTimer);
  const destroy = () => {
    schedulerPhase = "closed";
    if (periodicTimer !== void 0) clearInterval(periodicTimer);
    for (const state of peerStates.values()) if (state.phase === "in-flight") resetTimer(state.timer);
    peerStates.clear();
  };
  return {
    pullPeer,
    onSyncPage,
    onPeerJoined,
    onPeerDisconnected,
    scheduleRepull,
    isPullInFlight: (peerId) => peerStates.get(peerId)?.phase === "in-flight",
    destroy
  };
};

// ../node_modules/@trystero-p2p/core/dist/crypto.mjs
var ecdsaKeyAlgo = {
  name: "ECDSA",
  namedCurve: "P-256"
};
var ecdsaSignAlgo = {
  name: "ECDSA",
  hash: "SHA-256"
};
var algo = "AES-GCM";
var gcmIvBytes = 12;
var hmacAlgo = "HMAC";
var pbkdf2Iterations = 6e5;
var emptyHkdfSalt = /* @__PURE__ */ new Uint8Array(32);
var roomAesInfo = /* @__PURE__ */ encodeBytes(domainTag("room-aes", 3));
var roomHmacInfo = /* @__PURE__ */ encodeBytes(domainTag("room-hmac", 3));
var topicHashCache = /* @__PURE__ */ createBoundedCache(4096);
var derivedRoomKeysCache = /* @__PURE__ */ createBoundedCache(64);
var p256N = 115792089210356248762697446949407573529996955224135760342422259061068512044369n;
var p256HalfN = p256N >> 1n;
var normalizeLowSP256Signature = (sig) => {
  if (sig.byteLength !== 64) return sig;
  const s = bytesToBigInt(sig.subarray(32, 64));
  if (s <= p256HalfN) return sig;
  const out = sig.slice();
  let lowS = p256N - s;
  for (let i = 63; i >= 32; i--) {
    out[i] = Number(lowS & 255n);
    lowS >>= 8n;
  }
  return out;
};
var isLowSP256Signature = (sig) => {
  if (sig.byteLength !== 64) return false;
  const r = bytesToBigInt(sig.subarray(0, 32));
  const s = bytesToBigInt(sig.subarray(32, 64));
  return r > 0n && r < p256N && s > 0n && s <= p256HalfN;
};
var sha256 = async (input) => new Uint8Array(await crypto.subtle.digest("SHA-256", typeof input === "string" ? encodeBytes(input) : input));
var ecdsaSign = async (privateKey, data) => normalizeLowSP256Signature(new Uint8Array(await crypto.subtle.sign(ecdsaSignAlgo, privateKey, data)));
var ecdsaVerify = (publicKey, sig, data) => crypto.subtle.verify(ecdsaSignAlgo, publicKey, sig, data);
var hashTopic = async (str) => {
  const cached = topicHashCache.get(str);
  if (cached !== void 0) return cached;
  const digest = toBase64Url(await sha256(str));
  topicHashCache.set(str, digest);
  return digest;
};
var derivePasswordRoomKeys = (secret, appId, roomId) => {
  const cacheKey = toJson([
    secret,
    appId,
    roomId
  ]);
  const existing = derivedRoomKeysCache.get(cacheKey);
  if (existing) return existing;
  const deriveP = (async () => {
    const [baseKey, salt] = await Promise.all([crypto.subtle.importKey("raw", encodeBytes(secret), "PBKDF2", false, ["deriveBits"]), sha256(toJson([
      domainTag("pbkdf2-master", 3),
      appId,
      roomId
    ]))]);
    const masterBits = new Uint8Array(await crypto.subtle.deriveBits({
      name: "PBKDF2",
      salt,
      iterations: pbkdf2Iterations,
      hash: "SHA-256"
    }, baseKey, 256));
    try {
      const hkdfKey = await crypto.subtle.importKey("raw", masterBits, "HKDF", false, ["deriveKey"]);
      const [aesKey, hmacKey] = await Promise.all([crypto.subtle.deriveKey({
        name: "HKDF",
        hash: "SHA-256",
        salt: emptyHkdfSalt,
        info: roomAesInfo
      }, hkdfKey, {
        name: algo,
        length: 256
      }, false, ["encrypt", "decrypt"]), crypto.subtle.deriveKey({
        name: "HKDF",
        hash: "SHA-256",
        salt: emptyHkdfSalt,
        info: roomHmacInfo
      }, hkdfKey, {
        name: hmacAlgo,
        hash: "SHA-256",
        length: 256
      }, false, ["sign", "verify"])]);
      return {
        aesKey,
        hmacKey
      };
    } finally {
      masterBits.fill(0);
    }
  })();
  deriveP.catch(() => {
    derivedRoomKeysCache.delete(cacheKey);
  });
  derivedRoomKeysCache.set(cacheKey, deriveP);
  return deriveP;
};
var genKey = async (secret, appId, roomId) => {
  if (!secret) {
    const aesRaw = await sha256(toJson([
      domainTag("room-aes", 3),
      appId,
      roomId
    ]));
    return crypto.subtle.importKey("raw", aesRaw, { name: algo }, false, ["encrypt", "decrypt"]);
  }
  return (await derivePasswordRoomKeys(secret, appId, roomId)).aesKey;
};
var gcmParams = (iv, aad) => aad === void 0 ? {
  name: algo,
  iv
} : {
  name: algo,
  iv,
  additionalData: encodeBytes(aad)
};
var encrypt = async (keyP, plaintext, aad) => {
  const iv = crypto.getRandomValues(new Uint8Array(gcmIvBytes));
  const ct = new Uint8Array(await crypto.subtle.encrypt(gcmParams(iv, aad), await keyP, encodeBytes(plaintext)));
  const packed = new Uint8Array(gcmIvBytes + ct.byteLength);
  packed.set(iv, 0);
  packed.set(ct, gcmIvBytes);
  return toBase64Url(packed);
};
var decrypt = async (keyP, raw, aad) => {
  if (typeof raw !== "string" || !base64UrlRe.test(raw)) throw mkErr("invalid ciphertext");
  const packed = fromBase64Url(raw);
  if (packed.byteLength < 28 || toBase64Url(packed) !== raw) throw mkErr("invalid ciphertext");
  return decodeBytes(await crypto.subtle.decrypt(gcmParams(packed.subarray(0, gcmIvBytes), aad), await keyP, packed.subarray(gcmIvBytes)));
};

// ../node_modules/@trystero-p2p/core/dist/identity-idb.mjs
var lockPrefix = `${libId}:user_identity:v1:`;
var idbDbName = `${libId}_identity_v1`;
var idbStoreName = "identities";
var idbErr = (op) => mkErr(`IndexedDB ${op} failed`);
var idbProbeBytes = /* @__PURE__ */ encodeBytes(domainTag("idb-key-probe", 1));
var buildUserIdentityFromIdbRecord = (rec) => ({
  userId: rec.userId,
  signPubJwk: rec.signPubJwk,
  sign: (payload) => ecdsaSign(rec.privateKey, payload)
});
var openIdentityDb = () => new Promise((resolve, reject) => {
  const req = indexedDB.open(idbDbName, 1);
  req.onupgradeneeded = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains(idbStoreName)) db.createObjectStore(idbStoreName);
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error ?? idbErr("open"));
});
var idbGetRecord = (db, appId) => new Promise((resolve, reject) => {
  const req = db.transaction(idbStoreName, "readonly").objectStore(idbStoreName).get(appId);
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error ?? idbErr("get"));
});
var idbWriteTx = (db, run, op) => new Promise((resolve, reject) => {
  const tx = db.transaction(idbStoreName, "readwrite");
  let state;
  const stageResult = (value) => {
    switch (state.phase) {
      case "pending":
      case "staged":
        state = {
          phase: "staged",
          value
        };
        return;
      case "done":
        return;
      default:
        unreachable(state);
    }
  };
  const fail = (err) => {
    switch (state.phase) {
      case "pending":
      case "staged":
        state = { phase: "done" };
        reject(err instanceof Error ? err : tx.error ?? idbErr(op));
        return;
      case "done":
        return;
      default:
        unreachable(state);
    }
  };
  state = { phase: "pending" };
  tx.oncomplete = () => {
    switch (state.phase) {
      case "staged": {
        const { value } = state;
        state = { phase: "done" };
        resolve(value);
        return;
      }
      case "pending":
        state = { phase: "done" };
        reject(idbErr(op));
        return;
      case "done":
        return;
      default:
        unreachable(state);
    }
  };
  tx.onabort = () => fail(tx.error);
  tx.onerror = (event) => fail(event?.target?.error ?? tx.error);
  try {
    run(tx.objectStore(idbStoreName), stageResult);
  } catch (err) {
    fail(err);
  }
});
var idbPutRecord = (db, appId, candidate) => idbWriteTx(db, (store, setResult) => {
  setResult(candidate);
  store.put(candidate, appId);
}, "put");
var checkThenAddIdbRecord = (db, idbKey, candidate) => idbWriteTx(db, (store, setResult) => {
  const getReq = store.get(idbKey);
  getReq.onsuccess = () => {
    const found = getReq.result;
    if (found !== void 0) {
      setResult([found, true]);
      return;
    }
    setResult([candidate, false]);
    store.add(candidate, idbKey);
  };
}, "add");
var isValidStoredIdbRecord = async (rec, verifyUserIdKey2, verifyWithP2562) => {
  if (!rec || typeof rec !== "object" || !rec.userId || !rec.signPubJwk || !rec.privateKey || !await verifyUserIdKey2(rec.userId, rec.signPubJwk)) return false;
  try {
    return await verifyWithP2562(await ecdsaSign(rec.privateKey, idbProbeBytes), idbProbeBytes, rec.signPubJwk);
  } catch {
    return false;
  }
};
var withNavigatorLock = async (appId, fn2) => {
  const lockName = `${lockPrefix}${appId}`;
  const run = async () => {
    const db = await openIdentityDb();
    try {
      return await fn2(db);
    } finally {
      db.close();
    }
  };
  const locks = typeof navigator !== "undefined" ? navigator.locks : void 0;
  return typeof locks?.request === "function" ? locks.request(lockName, run) : run();
};
var loadOrCreateIdbIdentity = (idbKey, generateRecord, verifyUserIdKey2, verifyWithP2562) => withNavigatorLock(idbKey, async (db) => {
  const validateOrRepair = async (rec) => await isValidStoredIdbRecord(rec, verifyUserIdKey2, verifyWithP2562) ? rec : idbPutRecord(db, idbKey, await generateRecord());
  const existing = await idbGetRecord(db, idbKey);
  if (existing !== void 0) return buildUserIdentityFromIdbRecord(await validateOrRepair(existing));
  const candidate = await generateRecord();
  const [record, wasExisting] = await checkThenAddIdbRecord(db, idbKey, candidate);
  return buildUserIdentityFromIdbRecord(wasExisting ? await validateOrRepair(record) : record);
});

// ../node_modules/@trystero-p2p/core/dist/identity.mjs
var base62Radix = 62n;
var userKeyPrefix = `${libId}_uk_`;
var maxCachedSigPayloadBytes = 4096;
var maxSigCacheTotalBytes = 2097152;
var maxSigCacheEntries = 8192;
var keyPairTestPayload = /* @__PURE__ */ encodeBytes(domainTag("identity-self-test", 1));
var userIdMismatchErr = /* @__PURE__ */ mkErr("invalid custom user identity; userId does not match signPubJwk");
var invalidCustomIdentityErr = /* @__PURE__ */ mkErr('invalid custom user identity; use "local", "none", loader, or importUserIdentity()');
var invalidCustomSignatureErr = /* @__PURE__ */ mkErr("invalid custom user identity signature; sign() must return a valid 64-byte IEEE P1363 ECDSA P-256 SHA-256 signature");
var encodeBase62 = (bytes, length) => {
  const modulus = base62Radix ** BigInt(length);
  let val = bytesToBigInt(bytes) % modulus;
  let out = "";
  for (let i = 0; i < length; i++) {
    out = base62Alphabet[Number(val % base62Radix)] + out;
    val /= base62Radix;
  }
  return out;
};
var pubJwkToUncompressedBytes = (pubKeyOrJwk) => {
  let x2;
  let y;
  if (typeof pubKeyOrJwk === "string") {
    if (pubKeyOrJwk.length !== 87 || pubKeyOrJwk[43] !== ".") return null;
    x2 = pubKeyOrJwk.slice(0, 43);
    y = pubKeyOrJwk.slice(44);
  } else {
    if (!pubKeyOrJwk || typeof pubKeyOrJwk !== "object" || pubKeyOrJwk.d !== void 0 || pubKeyOrJwk.kty && pubKeyOrJwk.kty !== "EC" || pubKeyOrJwk.crv && pubKeyOrJwk.crv !== "P-256" || typeof pubKeyOrJwk.x !== "string" || typeof pubKeyOrJwk.y !== "string" || !pubKeyOrJwk.x || !pubKeyOrJwk.y) return null;
    x2 = pubKeyOrJwk.x;
    y = pubKeyOrJwk.y;
  }
  try {
    const xBytes = fromBase64Url(x2);
    const yBytes = fromBase64Url(y);
    if (xBytes.byteLength !== 32 || yBytes.byteLength !== 32 || toBase64Url(xBytes) !== x2 || toBase64Url(yBytes) !== y) return null;
    const uncompressed = /* @__PURE__ */ new Uint8Array(65);
    uncompressed[0] = 4;
    uncompressed.set(xBytes, 1);
    uncompressed.set(yBytes, 33);
    return uncompressed;
  } catch {
    return null;
  }
};
var makeP256Jwk = (x2 = "", y = "", crv = "P-256", kty = "EC") => ({
  crv,
  kty,
  x: x2,
  y
});
var toCompactPub = (pubKeyOrJwk) => {
  if (typeof pubKeyOrJwk === "object" && pubKeyOrJwk !== null) {
    const byRef = cleanJwkRecordCache.get(pubKeyOrJwk);
    if (byRef) return byRef.compactPub;
  }
  if (!pubJwkToUncompressedBytes(pubKeyOrJwk)) return null;
  return typeof pubKeyOrJwk === "string" ? pubKeyOrJwk : `${pubKeyOrJwk.x}.${pubKeyOrJwk.y}`;
};
var jwkToCompactPub = (pubKeyOrJwk) => {
  const compact = toCompactPub(pubKeyOrJwk);
  if (!compact) throw invalidP256KeyErr;
  return compact;
};
var compactPubToJwk = (pub) => typeof pub === "string" && pubJwkToUncompressedBytes(pub) ? makeP256Jwk(pub.slice(0, 43), pub.slice(44)) : null;
var resolvedPubKeyCache = /* @__PURE__ */ createBoundedCache();
var cleanJwkRecordCache = /* @__PURE__ */ new WeakMap();
var pendingPubKeyCache = /* @__PURE__ */ new Map();
var getCachedPubKeyRecord = (pubKeyOrJwk) => {
  if (typeof pubKeyOrJwk === "object" && pubKeyOrJwk !== null) {
    const byRef = cleanJwkRecordCache.get(pubKeyOrJwk);
    if (byRef) return byRef;
  }
  const compactPub = toCompactPub(pubKeyOrJwk);
  return compactPub ? resolvedPubKeyCache.get(compactPub) : void 0;
};
var getVerifiedPubKeyRecord = (pubKeyOrJwk, preimportedVerifyKey) => {
  if (typeof pubKeyOrJwk === "object" && pubKeyOrJwk !== null) {
    const byRef = cleanJwkRecordCache.get(pubKeyOrJwk);
    if (byRef) return Promise.resolve(byRef);
  }
  const uncompressed = pubJwkToUncompressedBytes(pubKeyOrJwk);
  if (!uncompressed) return Promise.resolve(null);
  const x2 = typeof pubKeyOrJwk === "string" ? pubKeyOrJwk.slice(0, 43) : pubKeyOrJwk.x;
  const y = typeof pubKeyOrJwk === "string" ? pubKeyOrJwk.slice(44) : pubKeyOrJwk.y;
  const compactPub = `${x2}.${y}`;
  const existing = resolvedPubKeyCache.get(compactPub);
  if (existing) return Promise.resolve(existing);
  const inflight = pendingPubKeyCache.get(compactPub);
  if (inflight) return inflight;
  const p = (async () => {
    try {
      const [verifyKey, peerDigest, userDigest] = await Promise.all([
        preimportedVerifyKey ? Promise.resolve(preimportedVerifyKey) : crypto.subtle.importKey("raw", uncompressed, ecdsaKeyAlgo, false, ["verify"]),
        sha256(`${domainTag("pid", 1)}:${compactPub}`),
        sha256(`${domainTag("uid", 1)}:${compactPub}`)
      ]);
      const cleanJwk = Object.freeze(makeP256Jwk(x2, y));
      const record = {
        compactPub,
        cleanJwk,
        verifyKey,
        peerId: encodeBase62(peerDigest, 20),
        userId: encodeBase62(userDigest, 22)
      };
      cleanJwkRecordCache.set(cleanJwk, record);
      resolvedPubKeyCache.set(compactPub, record);
      return record;
    } catch {
      return null;
    } finally {
      pendingPubKeyCache.delete(compactPub);
    }
  })();
  pendingPubKeyCache.set(compactPub, p);
  return p;
};
var isValidUserId = (id) => typeof id === "string" && userIdRegex.test(id);
var createByteBoundedPayloadCache = () => {
  const map = /* @__PURE__ */ new Map();
  let totalBytes = 0;
  return {
    get: (key) => {
      const val = map.get(key);
      if (val !== void 0) {
        map.delete(key);
        map.set(key, val);
      }
      return val;
    },
    set: (key, val) => {
      const prev = map.get(key);
      if (prev !== void 0) {
        totalBytes -= prev.byteLength;
        map.delete(key);
      }
      while (map.size >= maxSigCacheEntries || map.size > 0 && totalBytes + val.byteLength > maxSigCacheTotalBytes) {
        const oldestKey = map.keys().next().value;
        if (oldestKey === void 0) break;
        const oldestVal = map.get(oldestKey);
        if (oldestVal) totalBytes -= oldestVal.byteLength;
        map.delete(oldestKey);
      }
      map.set(key, val);
      totalBytes += val.byteLength;
    }
  };
};
var verifiedSigPayloads = /* @__PURE__ */ createByteBoundedPayloadCache();
var inFlightSigVerifies = /* @__PURE__ */ new Map();
var verifyWithP256 = (sigBytes, payload, pubKeyOrJwk) => {
  if (!sigBytes || sigBytes.byteLength !== 64) return false;
  const cachedRec = getCachedPubKeyRecord(pubKeyOrJwk);
  if (cachedRec && payload.byteLength <= maxCachedSigPayloadBytes) {
    const cached = verifiedSigPayloads.get(`${cachedRec.compactPub}:${toBase64Url(sigBytes)}`);
    if (cached) return bytesMatch(cached, payload);
  }
  return verifyWithP256Async(sigBytes, payload, pubKeyOrJwk, cachedRec);
};
var verifyWithP256Async = async (sigBytes, payload, pubKeyOrJwk, cachedRec) => {
  const rec = cachedRec ?? await getVerifiedPubKeyRecord(pubKeyOrJwk);
  if (!rec) return false;
  if (payload.byteLength > maxCachedSigPayloadBytes) {
    if (!isLowSP256Signature(sigBytes)) return false;
    try {
      return await ecdsaVerify(rec.verifyKey, sigBytes, payload);
    } catch {
      return false;
    }
  }
  const cacheKey = `${rec.compactPub}:${toBase64Url(sigBytes)}`;
  const cached = verifiedSigPayloads.get(cacheKey);
  if (cached) return bytesMatch(cached, payload);
  if (!isLowSP256Signature(sigBytes)) return false;
  const inFlight = inFlightSigVerifies.get(cacheKey);
  if (inFlight && bytesMatch(inFlight[0], payload)) return inFlight[1];
  const snapshot = payload.slice();
  const promise = ecdsaVerify(rec.verifyKey, sigBytes, snapshot).then((ok) => {
    if (ok) {
      verifiedSigPayloads.set(cacheKey, snapshot);
      if (inFlightSigVerifies.get(cacheKey)?.[1] === promise) inFlightSigVerifies.delete(cacheKey);
      return true;
    }
    if (inFlightSigVerifies.get(cacheKey)?.[1] === promise) inFlightSigVerifies.delete(cacheKey);
    return false;
  }, () => {
    if (inFlightSigVerifies.get(cacheKey)?.[1] === promise) inFlightSigVerifies.delete(cacheKey);
    return false;
  });
  inFlightSigVerifies.set(cacheKey, [snapshot, promise]);
  return promise;
};
var verifyIdKey = (id, pubKeyOrJwk, field) => {
  const cached = getCachedPubKeyRecord(pubKeyOrJwk);
  return cached ? cached[field] === id : getVerifiedPubKeyRecord(pubKeyOrJwk).then((rec) => Boolean(rec && rec[field] === id));
};
var verifyPeerIdKey = (peerId, pubKeyOrJwk) => Boolean(peerId && typeof peerId === "string") && verifyIdKey(peerId, pubKeyOrJwk, "peerId");
var verifyUserIdKey = (userId, pubKeyOrJwk) => isValidUserId(userId) && verifyIdKey(userId, pubKeyOrJwk, "userId");
var generateP256KeyMaterial = async (extractable) => {
  const keyPair = await crypto.subtle.generateKey(ecdsaKeyAlgo, extractable, ["sign", "verify"]);
  const rawJwk = await crypto.subtle.exportKey("jwk", extractable ? keyPair.privateKey : keyPair.publicKey);
  const rec = await getVerifiedPubKeyRecord(makeP256Jwk(rawJwk.x, rawJwk.y), keyPair.publicKey);
  if (!rec) throw invalidP256KeyErr;
  return [
    keyPair,
    rawJwk,
    rec
  ];
};
var defaultAppKey = "__default__";
var maxEpochResolveRetries = 8;
var normalizeAppId = (appId) => appId || defaultAppKey;
var appControllers = /* @__PURE__ */ new Map();
var appEndpointCache = /* @__PURE__ */ createBoundedCache();
var runtimeUserIdentityBySlot = /* @__PURE__ */ createBoundedCache();
var getAppController = (appKey) => {
  let ctrl = appControllers.get(appKey);
  if (!ctrl) {
    ctrl = {
      epoch: 0,
      inFlightLoad: null,
      opTail: Promise.resolve()
    };
    appControllers.set(appKey, ctrl);
  }
  return ctrl;
};
var enqueueControllerOp = (ctrl, fn2) => {
  const next = ctrl.opTail.catch(noOp2).then(fn2);
  ctrl.opTail = next.catch(noOp2);
  return next;
};
var nextIdentityClientSeq = 0;
var createIdentityClientId = () => `c${++nextIdentityClientSeq}`;
var slotForAppKey = (appKey, clientId = "", epoch = getAppController(appKey).epoch) => `${clientId}\0${epoch}\0${appKey}`;
var createEndpointIdentity = () => generateP256KeyMaterial(false).then(([keyPair, , rec]) => ({
  peerId: rec.peerId,
  signPrivateKey: keyPair.privateKey,
  signPublicKey: keyPair.publicKey,
  signPubJwk: rec.cleanJwk,
  sign: (payload) => ecdsaSign(keyPair.privateKey, payload)
}));
var getDefaultEndpointIdentity = (appId, clientId) => {
  const appKey = normalizeAppId(appId);
  const slot = slotForAppKey(appKey, clientId);
  const existing = appEndpointCache.get(slot);
  if (existing) return existing;
  const created = createEndpointIdentity();
  created.catch(() => {
    if (appEndpointCache.get(slot) === created) appEndpointCache.delete(slot);
  });
  appEndpointCache.set(slot, created);
  return created;
};
var extractableUserKeys = /* @__PURE__ */ new WeakMap();
var trustedUserIdentities = /* @__PURE__ */ new WeakSet();
var generateNonExtractableIdbRecord = async () => {
  const [keyPair, , rec] = await generateP256KeyMaterial(false);
  return {
    userId: rec.userId,
    signPubJwk: rec.cleanJwk,
    privateKey: keyPair.privateKey
  };
};
var createNonExtractableUserIdentity = () => generateNonExtractableIdbRecord().then((rec) => {
  const id = buildUserIdentityFromIdbRecord(rec);
  trustedUserIdentities.add(id);
  return id;
});
var isUserIdentityObjectStructural = (val) => Boolean(val && typeof val === "object" && typeof val.userId === "string" && isValidUserId(val.userId) && val.signPubJwk && pubJwkToUncompressedBytes(val.signPubJwk) && typeof val.sign === "function");
var withPersistence = (val, persistence, cleanJwk = val.signPubJwk) => {
  const isKnownTrusted = trustedUserIdentities.has(val);
  const wrapped = {
    userId: val.userId,
    signPubJwk: cleanJwk,
    sign: isKnownTrusted ? val.sign : async (payload) => normalizeLowSP256Signature(new Uint8Array(await val.sign(payload))),
    persistence
  };
  const userKey = extractableUserKeys.get(val);
  if (userKey !== void 0) extractableUserKeys.set(wrapped, userKey);
  if (isKnownTrusted) trustedUserIdentities.add(wrapped);
  return wrapped;
};
var coerceCustomUserIdentity = async (val) => {
  if (!isUserIdentityObjectStructural(val)) throw invalidCustomIdentityErr;
  const rec = await getVerifiedPubKeyRecord(val.signPubJwk);
  if (!rec || rec.userId !== val.userId) throw userIdMismatchErr;
  if (!trustedUserIdentities.has(val)) {
    let rawSig;
    try {
      rawSig = new Uint8Array(await val.sign(keyPairTestPayload.slice()));
    } catch (cause) {
      throw mkErr(`custom user identity sign() failed startup check: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
    const normalizedSig = normalizeLowSP256Signature(rawSig);
    if (normalizedSig.byteLength !== 64 || !await ecdsaVerify(rec.verifyKey, normalizedSig, keyPairTestPayload)) throw invalidCustomSignatureErr;
  }
  return withPersistence(val, val.persistence ?? "custom", rec.cleanJwk);
};
var hasIndexedDB = () => {
  try {
    return typeof globalThis !== "undefined" && "indexedDB" in globalThis && Boolean(globalThis.indexedDB);
  } catch {
    return false;
  }
};
var isEphemeralIdentityConfig = (identity) => identity === "none" || (identity === void 0 || identity === "local") && !hasIndexedDB();
var validateIdentityConfig = (config) => {
  const raw = config?.identity;
  if (raw === void 0 || raw === "none" || raw === "local" || typeof raw === "function") return;
  if (isUserIdentityObjectStructural(raw)) {
    const cached = getCachedPubKeyRecord(raw.signPubJwk);
    if (cached && cached.userId !== raw.userId) throw userIdMismatchErr;
    return;
  }
  throw invalidCustomIdentityErr;
};
var getOrCreateEphemeralIdentity = (appKey, clientId = "", epoch = getAppController(appKey).epoch) => {
  const slot = slotForAppKey(appKey, clientId, epoch);
  const existing = runtimeUserIdentityBySlot.get(slot);
  if (existing) return existing;
  const created = createNonExtractableUserIdentity().then((id) => withPersistence(id, "none"));
  created.catch(() => {
    if (runtimeUserIdentityBySlot.get(slot) === created) runtimeUserIdentityBySlot.delete(slot);
  });
  runtimeUserIdentityBySlot.set(slot, created);
  return created;
};
var epochSupersededErr = /* @__PURE__ */ mkErr("identity epoch superseded by clearUserIdentity");
var startAppLocalLoad = (appKey, ctrl, targetEpoch) => {
  const promise = enqueueControllerOp(ctrl, async () => {
    if (ctrl.epoch !== targetEpoch) throw epochSupersededErr;
    const id = await loadOrCreateIdbIdentity(appKey, generateNonExtractableIdbRecord, verifyUserIdKey, verifyWithP256);
    trustedUserIdentities.add(id);
    return withPersistence(id, "local");
  }).finally(() => {
    if (ctrl.inFlightLoad?.promise === promise) ctrl.inFlightLoad = null;
  });
  ctrl.inFlightLoad = {
    epoch: targetEpoch,
    promise
  };
  return promise;
};
var resolveUserIdentity = async (appId, roomId, config, clientId) => {
  const raw = config?.identity;
  if (typeof raw === "function") return coerceCustomUserIdentity(await raw({
    appId,
    roomId
  }));
  if (raw !== void 0 && raw !== "none" && raw !== "local") return coerceCustomUserIdentity(raw);
  const appKey = normalizeAppId(appId);
  const ctrl = getAppController(appKey);
  if ((raw === "none" || raw === "local" ? raw : hasIndexedDB() ? "local" : "none") === "none") return getOrCreateEphemeralIdentity(appKey, clientId, ctrl.epoch);
  if (!hasIndexedDB()) {
    warn("IndexedDB unavailable; falling back to identity: 'none'");
    return getOrCreateEphemeralIdentity(appKey, clientId, ctrl.epoch);
  }
  for (let attempt = 0; attempt < maxEpochResolveRetries; attempt++) {
    const targetEpoch = ctrl.epoch;
    const loadPromise = ctrl.inFlightLoad?.epoch === targetEpoch ? ctrl.inFlightLoad.promise : startAppLocalLoad(appKey, ctrl, targetEpoch);
    try {
      const resolved = await loadPromise;
      if (ctrl.epoch === targetEpoch) return resolved;
    } catch {
      if (ctrl.epoch !== targetEpoch) continue;
      warn("IndexedDB unavailable; falling back to identity: 'none'");
      return getOrCreateEphemeralIdentity(appKey, clientId, targetEpoch);
    }
  }
  return getOrCreateEphemeralIdentity(appKey, clientId, ctrl.epoch);
};

// ../node_modules/@trystero-p2p/core/dist/signed-record.mjs
var zeroHlc = [0, 0];
var defaultMaxClockSkewMs = 6e4;
var stateMaxFutureSkewMs = 1e4;
var maxObservedClockDragMs = 5e3;
var maxJsonDepth = 64;
var canonTag = (tag, items, version = 1) => toJson([domainTag(tag, version), ...items]);
var isValidHlc = (v) => Array.isArray(v) && v.length === 2 && isPosSafeInt(v[0]) && typeof v[1] === "number" && Number.isSafeInteger(v[1]) && v[1] >= 0;
var compareHlc = (a, b) => a[0] - b[0] || a[1] - b[1];
var signWith = async (signer, payload) => {
  const bytes = encodeBytes(payload);
  const signature = typeof signer === "function" ? normalizeLowSP256Signature(await signer(bytes)) : await ecdsaSign(signer, bytes);
  return toBase64Url(signature);
};
var verifySig = (pub, payload, sig) => {
  try {
    const res = verifyWithP256(fromBase64Url(sig), encodeBytes(payload), pub);
    return typeof res === "boolean" ? res : res.catch(() => false);
  } catch {
    return false;
  }
};
var canonicalizeAndMeasureJson = (value, maxBytes = Number.POSITIVE_INFINITY) => {
  const seen = /* @__PURE__ */ new Set();
  const walk = (item, depth) => {
    if (depth > maxJsonDepth) return null;
    if (item === null || typeof item === "boolean") return String(item);
    if (typeof item === "number") return Number.isFinite(item) ? toJson(item) : null;
    if (typeof item === "string") return toJson(item);
    if (typeof item !== "object") return null;
    const obj = item;
    if (seen.has(obj)) return null;
    const isArr = Array.isArray(obj);
    if (!isArr) {
      const proto = Object.getPrototypeOf(obj);
      if (proto !== Object.prototype && proto !== null) return null;
    }
    seen.add(obj);
    try {
      if (isArr) {
        const parts2 = [];
        for (let i = 0; i < obj.length; i++) {
          const serialized = walk(obj[i], depth + 1);
          if (serialized === null) return null;
          parts2.push(serialized);
        }
        return `[${parts2.join(",")}]`;
      }
      const record = obj;
      const sortedKeys = keys(record).sort();
      const parts = [];
      for (let i = 0; i < sortedKeys.length; i++) {
        const key = sortedKeys[i];
        const prop = record[key];
        if (prop === void 0) continue;
        const serialized = walk(prop, depth + 1);
        if (serialized === null) return null;
        parts.push(`${toJson(key)}:${serialized}`);
      }
      return `{${parts.join(",")}}`;
    } finally {
      seen.delete(obj);
    }
  };
  const json = walk(value, 0);
  if (json === null) return 0;
  const bytes = utf8ByteLength(json);
  return bytes > maxBytes ? 1 : [json, bytes];
};
var canonicalizeJson = (value) => {
  const res = canonicalizeAndMeasureJson(value);
  if (!Array.isArray(res)) throw mkErr("value must be valid finite JSON");
  return res[0];
};
var createMonotonicClock = (initial = 0) => {
  let lastWall = initial;
  let lastCounter = 0;
  return {
    peek: () => lastWall,
    observe: (ts, maxForwardMs = maxObservedClockDragMs) => {
      const bounded = Math.min(ts, Date.now() + maxForwardMs);
      if (bounded > lastWall) {
        lastWall = bounded;
        lastCounter = 0;
      }
    },
    next: (minTs = 0) => {
      const now2 = Date.now();
      const target = Math.max(now2, lastWall + 1, minTs);
      const maxGlobal = now2 + maxObservedClockDragMs;
      if (target <= maxGlobal) lastWall = target;
      else if (maxGlobal > lastWall) lastWall = maxGlobal;
      lastCounter = 0;
      return target;
    },
    nextHlc: (ns, minHlc = zeroHlc, maxSkewMs = stateMaxFutureSkewMs) => {
      const now2 = Date.now();
      const targetWall = Math.max(now2, lastWall, minHlc[0]);
      if (targetWall > now2 + maxSkewMs) throw mkErr(`state clock skew exceeded for "${ns}"`);
      const counter = targetWall > lastWall && targetWall > minHlc[0] ? 0 : Math.max(targetWall === lastWall ? lastCounter : -1, targetWall === minHlc[0] ? minHlc[1] : -1) + 1;
      const maxGlobal = now2 + maxObservedClockDragMs;
      if (targetWall <= maxGlobal) {
        lastWall = targetWall;
        lastCounter = counter;
      } else if (maxGlobal > lastWall) {
        lastWall = maxGlobal;
        lastCounter = 0;
      }
      return [targetWall, counter];
    }
  };
};
var createTokenBucketLimiter = (ratePerSec, burst, maxKeys = 512) => {
  const buckets = createBoundedCache(maxKeys);
  return {
    consume: (key, cost = 1) => {
      const now2 = Date.now();
      const cur = buckets.get(key);
      if (!cur) {
        if (burst < cost) return false;
        buckets.set(key, [burst - cost, now2]);
        return true;
      }
      const elapsedSec = Math.max(0, now2 - cur[1]) / 1e3;
      if (elapsedSec > 0) {
        cur[0] = Math.min(burst, cur[0] + elapsedSec * ratePerSec);
        cur[1] = now2;
      }
      if (cur[0] < cost) return false;
      cur[0] -= cost;
      return true;
    },
    delete: (key) => {
      buckets.delete(key);
    },
    clear: () => {
      buckets.clear();
    }
  };
};

// ../node_modules/@trystero-p2p/core/dist/relay-manager.mjs
var { min } = Math;
var defaultRetryMs = 3333;
var maxRetryMs = 6e4;
var socketClosedErr = /* @__PURE__ */ mkErr("relay socket closed");
var socketRetryPeriods = /* @__PURE__ */ createBoundedCache(256);
var hasLiveSocket = (s) => s.phase === "connecting" || s.phase === "open";
var isSocketDormant = (s) => s.phase === "backoff-wait" || s.phase === "parked-offline";
var socketControllers = /* @__PURE__ */ new Set();
var socketWakeFns = /* @__PURE__ */ new WeakMap();
var defaultIsRelayClosed = (relay) => Boolean(relay.isClosed);
var relayConnectivity = "auto";
var isRelayOffline = false;
var stopWatchingOnline = null;
var getRelays = (config, defaults, defaultN, deriveFromAppId = false) => config.relayConfig?.urls || (deriveFromAppId ? shuffle(defaults, strToNum(config.appId)) : defaults).slice(0, config.relayConfig?.redundancy ?? defaultN);
var holdRelaySockets = () => {
  isRelayOffline = true;
  socketControllers.forEach((c) => c[0]());
};
var reconnectRelaySockets = () => {
  isRelayOffline = false;
  socketRetryPeriods.clear();
  socketControllers.forEach((c) => c[1]());
};
var attachOnlineWatcher = () => {
  if (stopWatchingOnline || typeof addEventListener !== "function") return;
  const controller = new AbortController();
  const { signal } = controller;
  addEventListener("online", reconnectRelaySockets, { signal });
  addEventListener("offline", holdRelaySockets, { signal });
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("visibilitychange", () => {
    if (!isRelayOffline && document.visibilityState === "visible") reconnectRelaySockets();
  }, { signal });
  stopWatchingOnline = () => controller.abort();
};
var detachWebSocket = (socket) => {
  socket.onopen = socket.onclose = socket.onmessage = null;
  socket.close();
};
var makeSocket = (url, onMessage, onReconnect) => {
  const client = {
    url,
    isClosed: false,
    send: noOp2
  };
  const failureWaiters = /* @__PURE__ */ new Set();
  let lifecycle = {
    phase: "parked-offline",
    didOpen: false
  };
  const settleAttempt = (err) => {
    failureWaiters.forEach((w) => w(err));
    failureWaiters.clear();
  };
  const createReadyGate = () => {
    const { promise, resolve, reject } = Promise.withResolvers();
    promise.catch(noOp2);
    Object.defineProperty(promise, socketInitialFailureSymbol, {
      value: () => {
        if (lifecycle.phase === "open" || lifecycle.phase === "closed" || isRelayOffline) return Promise.resolve(null);
        if (lifecycle.phase === "backoff-wait" && lifecycle.attemptFailure) return Promise.resolve(lifecycle.attemptFailure);
        return new Promise((res) => {
          failureWaiters.add(res);
        });
      },
      enumerable: false,
      configurable: true
    });
    return {
      promise,
      resolve,
      reject
    };
  };
  let readyGate = createReadyGate();
  client.ready = readyGate.promise;
  const rotateReadyGateAfterDisconnect = () => {
    readyGate = createReadyGate();
    client.ready = readyGate.promise;
  };
  if (relayConnectivity === "auto") attachOnlineWatcher();
  const getDidOpen = (state) => state.phase === "open" ? true : state.didOpen;
  const init = () => {
    switch (lifecycle.phase) {
      case "closed":
      case "connecting":
      case "open":
        return;
      case "backoff-wait":
        clearTimeout(lifecycle.timer);
        if (isRelayOffline) {
          lifecycle = {
            phase: "parked-offline",
            didOpen: lifecycle.didOpen
          };
          return;
        }
        break;
      case "parked-offline":
        if (isRelayOffline) return;
        break;
      default:
        unreachable(lifecycle);
    }
    const didOpen = lifecycle.didOpen;
    const socket = new WebSocket(url);
    client.socket = socket;
    client.url = socket.url ?? url;
    lifecycle = {
      phase: "connecting",
      socket,
      didOpen
    };
    socket.onclose = () => {
      if (!hasLiveSocket(lifecycle) || lifecycle.socket !== socket) return;
      const wasOpen = lifecycle.phase === "open";
      const nextDidOpen = getDidOpen(lifecycle);
      client.send = noOp2;
      if (wasOpen) rotateReadyGateAfterDisconnect();
      if (isRelayOffline) {
        lifecycle = {
          phase: "parked-offline",
          didOpen: nextDidOpen
        };
        if (!wasOpen) settleAttempt(null);
        return;
      }
      const attemptFailure = wasOpen ? null : mkErr(`failed to connect to relay ${client.url}`);
      if (attemptFailure) settleAttempt(attemptFailure);
      const period = socketRetryPeriods.get(url) ?? defaultRetryMs;
      socketRetryPeriods.set(url, period);
      const timer = setTimeout(init, Math.random() * period);
      socketRetryPeriods.set(url, min(period * 2, maxRetryMs));
      lifecycle = {
        phase: "backoff-wait",
        didOpen: nextDidOpen,
        timer,
        attemptFailure
      };
    };
    socket.onmessage = (e) => {
      try {
        onMessage(String(e.data));
      } catch {
      }
    };
    socket.onopen = () => {
      if (lifecycle.phase !== "connecting" || lifecycle.socket !== socket) return;
      const isReconnect = lifecycle.didOpen;
      lifecycle = {
        phase: "open",
        socket
      };
      settleAttempt(null);
      readyGate.resolve(client);
      socketRetryPeriods.set(url, defaultRetryMs);
      if (isReconnect) onReconnect?.();
    };
    client.send = (data) => {
      if (socket.readyState === 1) socket.send(data);
    };
  };
  const controller = [() => {
    switch (lifecycle.phase) {
      case "closed":
      case "parked-offline":
        return;
      case "backoff-wait":
        clearTimeout(lifecycle.timer);
        lifecycle = {
          phase: "parked-offline",
          didOpen: lifecycle.didOpen
        };
        settleAttempt(null);
        return;
      case "connecting":
      case "open": {
        const wasOpen = lifecycle.phase === "open";
        const didOpen = getDidOpen(lifecycle);
        const activeSocket = lifecycle.socket;
        client.send = noOp2;
        lifecycle = {
          phase: "parked-offline",
          didOpen
        };
        if (wasOpen) rotateReadyGateAfterDisconnect();
        settleAttempt(null);
        detachWebSocket(activeSocket);
        return;
      }
      default:
        unreachable(lifecycle);
    }
  }, () => {
    if (lifecycle.phase === "closed") return;
    socketRetryPeriods.set(url, defaultRetryMs);
    if (isSocketDormant(lifecycle)) init();
  }];
  socketControllers.add(controller);
  socketWakeFns.set(client, () => {
    if (!isRelayOffline && isSocketDormant(lifecycle)) controller[1]();
  });
  client.close = () => {
    if (lifecycle.phase === "closed") return;
    const prev = lifecycle;
    client.isClosed = true;
    client.send = noOp2;
    lifecycle = { phase: "closed" };
    settleAttempt(null);
    readyGate.reject(socketClosedErr);
    socketControllers.delete(controller);
    socketWakeFns.delete(client);
    socketRetryPeriods.delete(url);
    switch (prev.phase) {
      case "parked-offline":
        break;
      case "backoff-wait":
        clearTimeout(prev.timer);
        break;
      case "connecting":
      case "open":
        detachWebSocket(prev.socket);
        break;
      default:
        unreachable(prev);
    }
  };
  if (!isRelayOffline) init();
  return client;
};
var createRelayScopedStore = () => {
  const store = /* @__PURE__ */ new WeakMap();
  return { forRelay: (relay) => {
    let map = store.get(relay);
    if (!map) {
      map = /* @__PURE__ */ Object.create(null);
      store.set(relay, map);
    }
    return map;
  } };
};
var relayLeaseReleases = /* @__PURE__ */ new WeakMap();
var releaseRelayLease = (leaseTarget) => {
  if (leaseTarget && typeof leaseTarget === "object") {
    const release = relayLeaseReleases.get(leaseTarget);
    if (release) {
      relayLeaseReleases.delete(leaseTarget);
      release();
    }
  }
};
var createRelayManager = (getSocket, closeRelay, isRelayClosed) => {
  const pooledByKey = /* @__PURE__ */ new Map();
  const relayKeys = /* @__PURE__ */ new WeakMap();
  const leaseCounts = /* @__PURE__ */ new WeakMap();
  const closedRelays = /* @__PURE__ */ new WeakSet();
  const checkClosed = isRelayClosed ?? defaultIsRelayClosed;
  const unpool = (relay) => {
    const key = relayKeys.get(relay);
    if (key !== void 0 && pooledByKey.get(key) === relay) pooledByKey.delete(key);
  };
  return {
    register: (key, createRelay) => {
      let relay = pooledByKey.get(key);
      if (relay && checkClosed(relay)) {
        unpool(relay);
        leaseCounts.delete(relay);
        relay = void 0;
      }
      if (!relay) {
        relay = createRelay();
        pooledByKey.set(key, relay);
        relayKeys.set(relay, key);
      } else socketWakeFns.get(relay)?.();
      return relay;
    },
    lease: (relay, readyP) => {
      socketWakeFns.get(relay)?.();
      leaseCounts.set(relay, (leaseCounts.get(relay) ?? 0) + 1);
      const leasedP = Promise.resolve(readyP).then((r) => r);
      leasedP.catch(noOp2);
      const getInitialFailure = readyP[socketInitialFailureSymbol];
      if (typeof getInitialFailure === "function") Object.defineProperty(leasedP, socketInitialFailureSymbol, {
        value: getInitialFailure,
        enumerable: false,
        configurable: true
      });
      let released = false;
      relayLeaseReleases.set(leasedP, () => {
        if (released) return;
        released = true;
        const prev = leaseCounts.get(relay);
        if (!prev || prev <= 0) return;
        if (prev > 1) {
          leaseCounts.set(relay, prev - 1);
          return;
        }
        leaseCounts.delete(relay);
        unpool(relay);
        if (!closedRelays.has(relay) && !checkClosed(relay)) {
          closedRelays.add(relay);
          closeRelay?.(relay);
        }
      });
      return leasedP;
    },
    evict: unpool,
    getSockets: () => fromEntries([...pooledByKey.entries()].flatMap(([key, relay]) => {
      const socket = checkClosed(relay) ? void 0 : getSocket(relay);
      return socket ? [[key, socket]] : [];
    }))
  };
};

// ../node_modules/@trystero-p2p/core/dist/data-limits.mjs
var maxActionFrameBytes = 16384;
var maxBulkFrameBytes = 65536;
var maxRoomFrameBytes = 17408;
var pendingDataTimeoutMs = 1e4;
var transferTimeoutMs = 12e4;

// ../node_modules/@trystero-p2p/core/dist/action-wire.mjs
var inlineKind = 0;
var offerKind = 1;
var chunkKind = 2;
var acceptedKind = 3;
var rejectedKind = 4;
var cancelledKind = 5;
var wideBulkFlag = 64;
var inlineHeaderSize = 36;
var offerHeaderSize = 48;
var controlHeaderSize = 6;
var chunkHeaderSize = 14;
var minChunkSize = maxActionFrameBytes - chunkHeaderSize;
var maxChunkSize = maxBulkFrameBytes - chunkHeaderSize;
var defaultMaxReceiveBytes = 256 * 1024 ** 2;
var maxControlBufferedBytes = 1024 ** 2;
var maxPendingTransfers = 1024;
var maxPendingPerPeer = 64;
var maxDecisions = 128;
var maxDecisionsPerPeer = 8;
var maxPreListenerMessages = 32;
var sizeLimitMsg = "payload exceeds receiver size limit";
var invalidPayloadMsg = invalidActionMsg("payload");
var textFormat = 0;
var jsonFormat = 1;
var binaryFormat = 2;
var bulkPhaseClass = {
  pending: {
    waiting: true,
    reserved: false,
    active: false,
    admitted: false
  },
  deciding: {
    waiting: true,
    reserved: false,
    active: false,
    admitted: false
  },
  queued: {
    waiting: true,
    reserved: false,
    active: false,
    admitted: true
  },
  accepted: {
    waiting: false,
    reserved: true,
    active: true,
    admitted: true
  },
  receiving: {
    waiting: false,
    reserved: true,
    active: true,
    admitted: true
  },
  buffered: {
    waiting: false,
    reserved: true,
    active: false,
    admitted: true
  },
  closed: {
    waiting: false,
    reserved: false,
    active: false,
    admitted: false
  }
};
var isBulkSettled = (s) => s.phase === "failed" || s.phase === "done";
var makeActionError = (kind, message) => {
  const error = Object.assign(mkErr(message), { kind });
  if (kind === "aborted") error.name = "AbortError";
  return error;
};
var throwIfAborted = (signal) => {
  if (signal?.aborted) throw makeActionError("aborted", operationAbortedMsg);
};
var viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
var buildControlPacket = (kind, id, size = controlHeaderSize) => {
  const bytes = new Uint8Array(size);
  bytes[0] = 3;
  bytes[1] = kind;
  viewOf(bytes).setUint32(2, id);
  return bytes;
};
var startIdleTimer = (getLast, onTimeout, onReschedule) => {
  const tick = () => {
    const remaining = transferTimeoutMs - (Date.now() - getLast());
    if (remaining > 0) {
      const next = setTimeout(tick, remaining);
      unrefTimer(next);
      onReschedule(next);
    } else onTimeout();
  };
  const initial = setTimeout(tick, transferTimeoutMs);
  unrefTimer(initial);
  return initial;
};
var decodeActionType = (frame) => decodeBytes(frame.subarray(2, 34)).replaceAll("\0", "");
var decideReceive = (decide, settle) => {
  let result;
  try {
    result = decide();
  } catch {
    return settle(false);
  }
  return typeof result === "boolean" ? settle(result) : Promise.resolve(result).then((value) => settle(value === true), () => settle(false));
};
var decodePayload = (bytes, format, copy) => format === binaryFormat ? copy ? bytes.slice() : bytes : format === jsonFormat ? fromJson(decodeBytes(bytes)) : decodeBytes(bytes);
var emitRxProgress = (registration, value, peerId, metadata) => {
  try {
    registration.onProgress(value, peerId, metadata);
  } catch (error) {
    logErr("progress handler", error);
  }
};
var deliverPayload = (registration, data, peerId, metadata) => {
  emitRxProgress(registration, 1, peerId, metadata);
  try {
    registration.receiver?.(data, peerId, metadata);
  } catch (error) {
    logActionHandlerErr(error);
  }
};
var createActionWireManager = ({ resolveTransport, getPeerIds, canReceiveFromPeer, onPeerError, broadcastInline, checkAborted = throwIfAborted, onUnknownType, maxReceiveBytes = defaultMaxReceiveBytes }) => {
  if (!Number.isSafeInteger(maxReceiveBytes) || maxReceiveBytes <= 0) throw posSafeIntErr("maxReceiveBytes");
  const actions = /* @__PURE__ */ new Map();
  const rxActions = /* @__PURE__ */ new Map();
  const outgoing = /* @__PURE__ */ new Map();
  const outgoingInlineQueues = /* @__PURE__ */ new Map();
  const peers = /* @__PURE__ */ new Map();
  const preListenerQueues = /* @__PURE__ */ new Map();
  const waitingBulk = /* @__PURE__ */ new Set();
  const decisions = /* @__PURE__ */ new Map();
  const failedTransports = /* @__PURE__ */ new WeakSet();
  let preListenerSweepTimer = null;
  let nextTransferId = 0;
  let pendingCount = 0;
  let decisionCount = 0;
  let reservedBytes = 0;
  let draining = false;
  let drainDirty = false;
  const disconnectedTransferErr = () => makeActionError("disconnected", peerDisconnectedMsg);
  const invalidFrameMsg = invalidActionMsg("frame");
  const isCurrent = (transfer) => transfer.state.phase !== "closed";
  const payloadLimit = (registration) => Math.min(maxReceiveBytes, registration?.maxPayloadBytes ?? maxReceiveBytes);
  const markDrainDirty = () => {
    if (draining) drainDirty = true;
  };
  const failPeer = (peerId, reason, protocolViolation = true) => {
    const target = resolveTransport(peerId, true);
    if (target && !failedTransports.has(target)) {
      failedTransports.add(target);
      warn(`${reason}; disconnecting peer ${peerId}`);
      onPeerError(peerId, protocolViolation ? mkViolationErr(reason) : mkErr(reason));
    }
  };
  const sendControlFrame = (peerId, target, id, kind, reason = "") => {
    if (!target || !target.isOpen) return;
    const text = encodeBytes(reason).subarray(0, 200);
    const bytes = buildControlPacket(kind, id, controlHeaderSize + text.length);
    bytes.set(text, controlHeaderSize);
    try {
      if (target.bufferedAmount > maxControlBufferedBytes) throw mkErr("control send buffer is full");
      target.sendFrame(bytes, id);
    } catch {
      failPeer(peerId, "unable to send action control", false);
    }
  };
  const sendControl = (peerId, id, kind, reason = "") => {
    sendControlFrame(peerId, resolveTransport(peerId, true), id, kind, reason);
  };
  const notifyRejected = (message, reason, scope, bulkId) => {
    scope?.[3](reason);
    rxActions.get(message.type)?.onReject?.(message.peerId, message.metadata, reason);
    if (bulkId !== void 0) sendControl(message.peerId, bulkId, rejectedKind, reason);
  };
  const rotateWaitingForPeer = (peerId) => {
    for (const queued of Array.from(waitingBulk)) if (queued.message.peerId === peerId) {
      waitingBulk.delete(queued);
      waitingBulk.add(queued);
    }
  };
  const releaseDecisionSlot = (peerId) => {
    decisionCount--;
    const count = (decisions.get(peerId) ?? 1) - 1;
    if (count > 0) decisions.set(peerId, count);
    else decisions.delete(peerId);
  };
  const transitionBulk = (transfer, next) => {
    const from = bulkPhaseClass[transfer.state.phase];
    const to = bulkPhaseClass[next.phase];
    const { peerId, size } = transfer.message;
    const peer = peers.get(peerId);
    if (from.reserved !== to.reserved) {
      reservedBytes += to.reserved ? size : -size;
      if (!to.reserved) markDrainDirty();
    }
    if (from.waiting !== to.waiting) {
      if (to.waiting) waitingBulk.add(transfer);
      else waitingBulk.delete(transfer);
    }
    if (from.active !== to.active && peer) {
      if (to.active) peer.activeBulk = transfer;
      else if (peer.activeBulk === transfer) {
        peer.activeBulk = null;
        rotateWaitingForPeer(peerId);
      }
    }
    transfer.state = next;
    if (next.phase === "buffered") markDrainDirty();
  };
  const releaseTransfer = (transfer) => {
    if (transfer.state.phase === "closed") return false;
    const { peerId } = transfer.message;
    const peer = peers.get(peerId);
    transfer.unbindScopeAbort?.();
    transfer.unbindScopeAbort = null;
    transfer.timer = resetTimer(transfer.timer);
    const admissionController = transfer.controller;
    transfer.controller = null;
    if (transfer.kind === "inline") {
      transfer.state = { phase: "closed" };
      const queue = peer?.inlineQueues.get(transfer.queueKey);
      if (queue) {
        const idx = queue.indexOf(transfer);
        if (idx >= 0) queue.splice(idx, 1);
        if (!queue.length) peer.inlineQueues.delete(transfer.queueKey);
      }
    } else {
      peer?.bulkTransfers.delete(transfer.transferId);
      transitionBulk(transfer, { phase: "closed" });
    }
    if (peer) {
      peer.pendingCount--;
      pendingCount--;
      if (!peer.pendingCount) peers.delete(peerId);
    }
    admissionController?.abort();
    return true;
  };
  const rejectRx = (transfer, reason) => {
    if (!releaseTransfer(transfer)) return;
    notifyRejected(transfer.message, reason, transfer.scope, transfer.kind === "bulk" ? transfer.transferId : void 0);
  };
  const enterDeciding = (transfer) => {
    if (transfer.state.phase !== "pending") return null;
    const { peerId } = transfer.message;
    if (decisionCount >= maxDecisions || (decisions.get(peerId) ?? 0) >= maxDecisionsPerPeer) {
      rejectRx(transfer, "too many pending receive decisions");
      return null;
    }
    const controller = new AbortController();
    transfer.controller = controller;
    decisionCount++;
    decisions.set(peerId, (decisions.get(peerId) ?? 0) + 1);
    if (transfer.kind === "inline") transfer.state = {
      phase: "deciding",
      data: transfer.state.data
    };
    else transitionBulk(transfer, { phase: "deciding" });
    return controller;
  };
  const enterReady = (transfer) => {
    if (transfer.kind === "inline") switch (transfer.state.phase) {
      case "pending":
      case "deciding":
        transfer.state = {
          phase: "ready",
          data: transfer.state.data
        };
        return true;
      case "ready":
        return true;
      case "closed":
        return false;
      default:
        return unreachable(transfer.state);
    }
    switch (transfer.state.phase) {
      case "pending":
      case "deciding":
        transitionBulk(transfer, { phase: "queued" });
        return true;
      case "queued":
      case "accepted":
      case "receiving":
      case "buffered":
        return true;
      case "closed":
        return false;
      default:
        return unreachable(transfer.state);
    }
  };
  const acceptBulk = (transfer) => {
    if (transfer.state.phase !== "queued") return;
    const peer = peers.get(transfer.message.peerId);
    if (!peer || peer.activeBulk !== null || reservedBytes + transfer.message.size > maxReceiveBytes) return;
    transfer.lastSeenAt = Date.now();
    transitionBulk(transfer, { phase: "accepted" });
    sendControl(transfer.message.peerId, transfer.transferId, acceptedKind);
  };
  const beginReceivingChunks = (transfer) => {
    switch (transfer.state.phase) {
      case "receiving":
        return transfer.state;
      case "accepted": {
        const totalSize = transfer.message.size;
        try {
          const nextState = {
            phase: "receiving",
            data: new Uint8Array(totalSize),
            seenChunks: new Uint8Array(Math.ceil(Math.ceil(totalSize / transfer.chunkSize) / 8)),
            offset: 0
          };
          transitionBulk(transfer, nextState);
          return nextState;
        } catch {
          rejectRx(transfer, "unable to allocate receive buffer");
          drain();
          return null;
        }
      }
      case "pending":
      case "deciding":
      case "queued":
      case "buffered":
      case "closed":
        return null;
      default:
        return unreachable(transfer.state);
    }
  };
  const parkCompletedBulk = (transfer) => {
    if (transfer.state.phase !== "receiving") return;
    const { data } = transfer.state;
    transitionBulk(transfer, {
      phase: "buffered",
      data
    });
  };
  const isAdmittedTransfer = (transfer) => transfer.kind === "inline" ? transfer.state.phase === "ready" : bulkPhaseClass[transfer.state.phase].admitted;
  const admit = (transfer, registration) => {
    if (transfer.state.phase !== "pending") return isAdmittedTransfer(transfer);
    if (transfer.message.size > payloadLimit(registration)) {
      rejectRx(transfer, sizeLimitMsg);
      return false;
    }
    const receive = transfer.scope ? transfer.scope[2] : registration.receiveGate;
    if (!receive) {
      if (!registration.receiver) return false;
      return enterReady(transfer);
    }
    const controller = enterDeciding(transfer);
    if (!controller) return false;
    const { peerId } = transfer.message;
    let settled = false;
    const result = decideReceive(() => receive({
      byteLength: transfer.message.size,
      peerId,
      signal: controller.signal,
      ...transfer.message.metadata === void 0 ? {} : { metadata: transfer.message.metadata }
    }), (allow) => {
      if (!settled) {
        settled = true;
        releaseDecisionSlot(peerId);
      }
      if (transfer.state.phase !== "deciding") return false;
      if (allow) return enterReady(transfer);
      rejectRx(transfer, "payload rejected by receiver");
      return false;
    });
    if (typeof result === "boolean") return result;
    result.then(() => drain());
    return false;
  };
  const complete = (transfer, registration, bytes, copyBinary) => {
    let payload;
    try {
      payload = decodePayload(bytes, transfer.message.format, copyBinary);
    } catch {
      releaseTransfer(transfer);
      failPeer(transfer.message.peerId, invalidPayloadMsg);
      return;
    }
    releaseTransfer(transfer);
    deliverPayload(registration, payload, transfer.message.peerId, transfer.message.metadata);
  };
  const tryInline = (transfer) => {
    const registration = rxActions.get(transfer.message.type);
    if (!registration) return;
    if (transfer.state.phase === "pending" && !admit(transfer, registration)) return;
    if (transfer.state.phase !== "ready") return;
    if (registration.receiver) complete(transfer, registration, transfer.state.data, true);
    else if (!transfer.scope) {
      const { data } = transfer.state;
      const { lastSeenAt, message } = transfer;
      releaseTransfer(transfer);
      bufferPreListenerInline(message, data, true, true, lastSeenAt);
    }
  };
  const tryBulk = (transfer) => {
    const registration = rxActions.get(transfer.message.type);
    if (!registration) return;
    switch (transfer.state.phase) {
      case "pending":
        if (admit(transfer, registration) && registration.receiver) acceptBulk(transfer);
        return;
      case "queued":
        if (registration.receiver) acceptBulk(transfer);
        return;
      case "buffered":
        if (registration.receiver) complete(transfer, registration, transfer.state.data, false);
        return;
      case "deciding":
      case "accepted":
      case "receiving":
      case "closed":
        return;
      default:
        unreachable(transfer.state);
    }
  };
  const drainInline = (peerId, queueKey) => {
    const queue = peers.get(peerId)?.inlineQueues.get(queueKey);
    while (queue?.[0]) {
      const head = queue[0];
      tryInline(head);
      if (isCurrent(head)) break;
    }
  };
  const drain = () => {
    if (draining) {
      drainDirty = true;
      return;
    }
    draining = true;
    try {
      do {
        drainDirty = false;
        for (const transfer of waitingBulk) tryBulk(transfer);
        for (const [id, peer] of peers) {
          for (const transfer of peer.bulkTransfers.values()) if (transfer.state.phase === "buffered") tryBulk(transfer);
          for (const key of peer.inlineQueues.keys()) drainInline(id, key);
        }
      } while (drainDirty);
    } finally {
      draining = false;
      drainDirty = false;
    }
  };
  const ensurePreListenerSweepTimer = () => {
    if (!preListenerSweepTimer) {
      preListenerSweepTimer = setTimeout(sweepPreListenerQueues, pendingDataTimeoutMs);
      unrefTimer(preListenerSweepTimer);
    }
  };
  const sweepPreListenerQueues = () => {
    preListenerSweepTimer = resetTimer(preListenerSweepTimer);
    const now2 = Date.now();
    let hasRemaining = false;
    for (const [peerId, byType] of preListenerQueues) {
      for (const [type, ring] of byType) {
        while (ring.length > 0 && now2 - ring[0].receivedAt > 1e4) ring.shift();
        if (ring.length === 0) byType.delete(type);
        else hasRemaining = true;
      }
      if (byType.size === 0) preListenerQueues.delete(peerId);
    }
    if (hasRemaining) ensurePreListenerSweepTimer();
  };
  const bufferPreListenerInline = (message, dataSlice, admitted = false, alreadyOwned = false, receivedAt = Date.now()) => {
    const now2 = Date.now();
    let byType = preListenerQueues.get(message.peerId);
    if (!byType) {
      byType = /* @__PURE__ */ new Map();
      preListenerQueues.set(message.peerId, byType);
    }
    let ring = byType.get(message.type);
    if (!ring) {
      ring = [];
      byType.set(message.type, ring);
    }
    while (ring.length > 0 && now2 - ring[0].receivedAt > 1e4) ring.shift();
    if (ring.length >= maxPreListenerMessages) ring.shift();
    ring.push({
      admitted,
      message,
      data: alreadyOwned ? dataSlice : dataSlice.slice(),
      receivedAt
    });
    ensurePreListenerSweepTimer();
  };
  const createTransferBase = (message, scope) => ({
    message,
    scope,
    unbindScopeAbort: null,
    controller: null,
    lastSeenAt: Date.now(),
    timer: null
  });
  const ensureIdleTimer = (transfer) => {
    if (!isCurrent(transfer) || transfer.timer) return;
    transfer.timer = startIdleTimer(() => transfer.lastSeenAt, () => {
      rejectRx(transfer, "action transfer timed out");
      drain();
    }, (nextTimer) => {
      if (isCurrent(transfer)) transfer.timer = nextTimer;
      else clearTimeout(nextTimer);
    });
  };
  const enqueueTransfer = (transfer, deferTimer = false) => {
    const { peerId } = transfer.message;
    let peer = peers.get(peerId);
    if (pendingCount >= maxPendingTransfers || (peer?.pendingCount ?? 0) >= maxPendingPerPeer) {
      notifyRejected(transfer.message, "too many pending transfers", transfer.scope, transfer.kind === "bulk" ? transfer.transferId : void 0);
      return false;
    }
    if (!peer) {
      peer = {
        bulkTransfers: /* @__PURE__ */ new Map(),
        inlineQueues: /* @__PURE__ */ new Map(),
        activeBulk: null,
        pendingCount: 0
      };
      peers.set(peerId, peer);
    }
    peer.pendingCount++;
    pendingCount++;
    if (transfer.kind === "inline") {
      const queue = peer.inlineQueues.get(transfer.queueKey) ?? [];
      queue.push(transfer);
      peer.inlineQueues.set(transfer.queueKey, queue);
    } else {
      peer.bulkTransfers.set(transfer.transferId, transfer);
      transitionBulk(transfer, { phase: "pending" });
    }
    if (!deferTimer) ensureIdleTimer(transfer);
    if (transfer.scope) {
      const sig = transfer.scope[1];
      const cancel = () => {
        rejectRx(transfer, "receive cancelled");
        drain();
      };
      if (sig.aborted) {
        cancel();
        return false;
      }
      const ac2 = new AbortController();
      sig.addEventListener("abort", cancel, {
        once: true,
        signal: ac2.signal
      });
      transfer.unbindScopeAbort = () => ac2.abort();
    }
    return true;
  };
  const flushPreListenerType = (type, registration) => {
    const isFlushable = () => Boolean(registration.receiver || registration.receiveGate);
    if (!isFlushable()) return;
    const now2 = Date.now();
    for (const peerId of Array.from(preListenerQueues.keys())) {
      if (!isFlushable()) break;
      while (isFlushable()) {
        const byType = preListenerQueues.get(peerId);
        const ring = byType?.get(type);
        if (!ring || ring.length === 0) {
          if (byType) {
            byType.delete(type);
            if (byType.size === 0) preListenerQueues.delete(peerId);
          }
          break;
        }
        if (now2 - ring[0].receivedAt > 1e4) {
          ring.shift();
          continue;
        }
        if (ring[0].admitted && !registration.receiver) break;
        const entry = ring.shift();
        if (ring.length === 0) {
          byType.delete(type);
          if (byType.size === 0) preListenerQueues.delete(peerId);
        }
        if (entry.message.size > payloadLimit(registration)) {
          notifyRejected(entry.message, sizeLimitMsg);
          continue;
        }
        if (entry.admitted || registration.receiver && !registration.receiveGate && !peers.get(peerId)?.inlineQueues.has(type)) {
          let payload;
          try {
            payload = decodePayload(entry.data, entry.message.format, false);
          } catch {
            if (byType) {
              byType.delete(type);
              if (byType.size === 0) preListenerQueues.delete(peerId);
            }
            failPeer(peerId, invalidPayloadMsg);
            break;
          }
          deliverPayload(registration, payload, peerId, entry.message.metadata);
        } else {
          const transfer = {
            ...createTransferBase(entry.message),
            kind: "inline",
            queueKey: type,
            state: {
              phase: "pending",
              data: entry.data
            }
          };
          if (enqueueTransfer(transfer, true)) {
            drainInline(peerId, type);
            ensureIdleTimer(transfer);
          }
        }
      }
    }
  };
  const resolveAdmission = (message, bulkId) => {
    const registration = rxActions.get(message.type);
    if (!registration) {
      if (bulkId !== void 0) sendControl(message.peerId, bulkId, rejectedKind, "unregistered action");
      return null;
    }
    const scope = registration.receiveScope?.(message.peerId, message.metadata);
    if (scope === null || scope?.[1].aborted) {
      if (bulkId !== void 0) sendControl(message.peerId, bulkId, rejectedKind, "unexpected response");
      return null;
    }
    if (message.size > payloadLimit(registration)) {
      notifyRejected(message, sizeLimitMsg, scope, bulkId);
      return null;
    }
    return [registration, scope];
  };
  const clearPeer = (peerId) => {
    for (const transfer of outgoing.get(peerId)?.values() ?? []) transfer.fail(disconnectedTransferErr());
    outgoing.delete(peerId);
    outgoingInlineQueues.delete(peerId);
    preListenerQueues.delete(peerId);
    const peer = peers.get(peerId);
    if (peer) {
      for (const transfer of Array.from(peer.bulkTransfers.values())) releaseTransfer(transfer);
      for (const queue of Array.from(peer.inlineQueues.values())) queue.slice().forEach((transfer) => {
        releaseTransfer(transfer);
      });
    }
    drain();
  };
  const raceAbort = (p, signal) => new Promise((resolve, reject) => {
    const onAbort = () => {
      try {
        checkAborted(signal);
      } catch (err) {
        reject(err);
      }
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    const ac2 = new AbortController();
    signal.addEventListener("abort", onAbort, {
      once: true,
      signal: ac2.signal
    });
    p.then(resolve, reject).finally(() => {
      ac2.abort();
    });
  });
  const sendFrameToTransport = async (transport, bytes, check, signal, transferId, isOffer, initialDrain, onBeforeSend, onSendFailed) => {
    check();
    const drainRes = initialDrain ?? transport.waitForDrain(signal);
    if (drainRes !== true) {
      if (!await drainRes) {
        checkAborted(signal);
        throw makeActionError("disconnected", "data channel stopped draining");
      }
      check();
    }
    onBeforeSend?.();
    try {
      transport.sendFrame(bytes, transferId, isOffer);
    } catch {
      const err = disconnectedTransferErr();
      onSendFailed?.(err);
      throw err;
    }
  };
  const sendBulkToPeer = async (peerId, transport, offerFrame, transferId, source, size, metadata, progressCb, signal) => {
    const { promise: permission, resolve: acceptOffer, reject: rejectOffer } = Promise.withResolvers();
    permission.catch(noOp2);
    const transfers = outgoing.get(peerId) ?? /* @__PURE__ */ new Map();
    if (transfers.has(transferId)) throw mkErr("action transfer id in use");
    outgoing.set(peerId, transfers);
    const failTransfer = (error, fromReceiver = false, didSendOfferOverride) => {
      if (isBulkSettled(bulkState)) return;
      let didSendOffer = true;
      if (bulkState.phase === "offering") {
        didSendOffer = bulkState.sent;
        clearTimeout(bulkState.timer);
        bulkState = {
          phase: "failed",
          error,
          fromReceiver,
          didSendOffer: didSendOfferOverride ?? didSendOffer
        };
        rejectOffer(error);
        return;
      }
      bulkState = {
        phase: "failed",
        error,
        fromReceiver,
        didSendOffer: didSendOfferOverride ?? didSendOffer
      };
    };
    let bulkState = {
      phase: "offering",
      sent: false,
      timer: startIdleTimer(() => bulkState.phase === "offering" ? bulkState.lastSeen : 0, () => failTransfer(makeActionError("timeout", "action offer timed out")), (nextTimer) => {
        if (bulkState.phase === "offering") bulkState.timer = nextTimer;
        else clearTimeout(nextTimer);
      }),
      lastSeen: Date.now()
    };
    const currentBulkState = () => bulkState;
    const check = () => {
      if (bulkState.phase === "failed") throw bulkState.error;
      try {
        checkAborted(signal);
        if (!transport.isOpen) throw disconnectedTransferErr();
      } catch (err) {
        failTransfer(err);
        throw err;
      }
    };
    transfers.set(transferId, {
      accept: () => {
        if (bulkState.phase === "offering" && bulkState.sent) {
          clearTimeout(bulkState.timer);
          bulkState = { phase: "streaming" };
          acceptOffer();
          return true;
        }
        return false;
      },
      fail: (error, fromReceiver = false) => {
        failTransfer(error, fromReceiver);
      },
      touch: () => {
        if (bulkState.phase === "offering") bulkState.lastSeen = Date.now();
      }
    });
    const abortCleanup = signal ? new AbortController() : null;
    if (abortCleanup && signal) signal.addEventListener("abort", () => {
      try {
        checkAborted(signal);
      } catch (error) {
        failTransfer(error);
      }
    }, {
      once: true,
      signal: abortCleanup.signal
    });
    try {
      const useWideChunks = (transport.maxBulkFrameBytes ?? 16384) >= maxBulkFrameBytes;
      const txChunkSize = useWideChunks ? maxChunkSize : minChunkSize;
      let peerOfferFrame = offerFrame;
      if (useWideChunks) {
        peerOfferFrame = offerFrame.slice();
        peerOfferFrame[1] = peerOfferFrame[1] | wideBulkFlag;
      }
      await sendFrameToTransport(transport, peerOfferFrame, check, signal, transferId, true, void 0, () => {
        if (bulkState.phase === "offering") bulkState.sent = true;
      }, (err) => {
        failTransfer(err, false, false);
      });
      await permission;
      for (let offset = 0; offset < size; offset += txChunkSize) {
        check();
        const length = Math.min(txChunkSize, size - offset);
        const bytes = buildControlPacket(chunkKind, transferId, chunkHeaderSize + length);
        viewOf(bytes).setFloat64(controlHeaderSize, offset);
        bytes.set(source instanceof Uint8Array ? source.subarray(offset, offset + length) : new Uint8Array(await source.slice(offset, offset + length).arrayBuffer()), chunkHeaderSize);
        await sendFrameToTransport(transport, bytes, check, signal, transferId);
        transfers.forEach((t) => t.touch());
        progressCb?.((offset + length) / size, peerId, metadata);
      }
      check();
      if (currentBulkState().phase === "streaming") bulkState = { phase: "done" };
    } catch (error) {
      failTransfer(error);
      const failedState = currentBulkState();
      if (failedState.phase === "failed" && failedState.didSendOffer && !failedState.fromReceiver && transport.isOpen && transport.bufferedAmount <= maxControlBufferedBytes) sendControlFrame(peerId, transport, transferId, cancelledKind);
      throw failedState.phase === "failed" ? failedState.error : error;
    } finally {
      const finalState = currentBulkState();
      if (finalState.phase === "offering") clearTimeout(finalState.timer);
      abortCleanup?.abort();
      transfers.delete(transferId);
      if (!transfers.size && outgoing.get(peerId) === transfers) outgoing.delete(peerId);
    }
  };
  const handleControlOrChunk = (peerId, bytes, kind, view) => {
    if (bytes.length < controlHeaderSize || (kind === acceptedKind || kind === cancelledKind) && bytes.length !== controlHeaderSize || kind === rejectedKind && bytes.length > 206) {
      failPeer(peerId, invalidActionMsg("control"));
      return;
    }
    const id = view.getUint32(2);
    if (kind === acceptedKind) {
      const transfers = outgoing.get(peerId);
      if (transfers?.get(id)?.accept()) transfers.forEach((t) => t.touch());
      return;
    }
    if (kind === rejectedKind) {
      outgoing.get(peerId)?.get(id)?.fail(makeActionError("rejected", decodeBytes(bytes.subarray(controlHeaderSize))), true);
      return;
    }
    if (kind === cancelledKind) {
      const transfer2 = peers.get(peerId)?.bulkTransfers.get(id);
      if (transfer2) {
        releaseTransfer(transfer2);
        transfer2.scope?.[3]("response cancelled by sender");
      }
      drain();
      return;
    }
    const offset = bytes.length >= chunkHeaderSize ? view.getFloat64(controlHeaderSize) : NaN;
    const chunkData = bytes.subarray(chunkHeaderSize);
    const transfer = peers.get(peerId)?.bulkTransfers.get(id);
    if (!transfer) return;
    const totalSize = transfer.message.size;
    const rxChunkSize = transfer.chunkSize;
    if (!bulkPhaseClass[transfer.state.phase].active || !Number.isSafeInteger(offset) || offset < 0 || offset >= totalSize || offset % rxChunkSize !== 0 || !chunkData.length || chunkData.length !== Math.min(rxChunkSize, totalSize - offset)) {
      failPeer(peerId, invalidActionMsg("chunk"));
      return;
    }
    const rxState = beginReceivingChunks(transfer);
    if (!rxState) return;
    const chunkIdx = offset / rxChunkSize;
    const byteIdx = chunkIdx >>> 3;
    const bitMask = 1 << (chunkIdx & 7);
    if ((rxState.seenChunks[byteIdx] & bitMask) !== 0) {
      failPeer(peerId, invalidActionMsg("chunk"));
      return;
    }
    rxState.seenChunks[byteIdx] |= bitMask;
    rxState.data.set(chunkData, offset);
    rxState.offset += chunkData.length;
    const now2 = Date.now();
    transfer.lastSeenAt = now2;
    for (const queued of waitingBulk) if (queued.state.phase === "queued" && rxActions.get(queued.message.type)?.receiver) queued.lastSeenAt = now2;
    if (rxState.offset === totalSize) {
      const registration = rxActions.get(transfer.message.type);
      if (registration?.receiver) complete(transfer, registration, rxState.data, false);
      else parkCompletedBulk(transfer);
      drain();
    } else {
      const registration = rxActions.get(transfer.message.type);
      if (registration) emitRxProgress(registration, rxState.offset / totalSize, peerId, transfer.message.metadata);
    }
  };
  const makeWireAction = (type, options = {}) => {
    const sendToPending = Boolean(options.sendToPending);
    const receiveWhilePending = Boolean(options.receiveWhilePending);
    const { maxPayloadBytes, receiveScope } = options;
    const cached = actions.get(type);
    if (cached) {
      if (cached.sendToPending !== sendToPending || cached.receiveWhilePending !== receiveWhilePending || cached.maxPayloadBytes !== maxPayloadBytes || cached.receiveScope !== receiveScope) throw actionRedefinedErr(type);
      return cached.action;
    }
    const typeBytes = encodeBytes(type);
    if (!type || type.includes("\0") || typeBytes.length > 32) throw mkErr("action type must be 1\u201332 non-null UTF-8 bytes");
    const registration = {
      ...maxPayloadBytes === void 0 ? {} : { maxPayloadBytes },
      ...receiveScope ? { receiveScope } : {},
      receiver: null,
      receiveGate: null,
      onReject: null,
      onProgress: noOp2
    };
    rxActions.set(type, registration);
    const actionObj = {
      onMessage: (handler) => {
        registration.receiver = handler;
        flushPreListenerType(type, registration);
        drain();
      },
      onReceive: (handler) => {
        registration.receiveGate = handler;
        if (handler) flushPreListenerType(type, registration);
        drain();
      },
      onReject: (handler) => {
        registration.onReject = handler;
      },
      onProgress: (handler) => {
        registration.onProgress = handler;
      },
      send: async (data, targets, metadata, progressCb, signal) => {
        checkAborted(signal);
        if (data === void 0) throw mkErr("action data cannot be undefined");
        const [format, source] = toPayloadSource(data);
        const size = source instanceof Uint8Array ? source.byteLength : source.size;
        const metaJson = metadata === void 0 ? "" : toJson(metadata);
        const metaByteLen = metadata === void 0 ? 0 : utf8ByteLength(metaJson);
        if (metaByteLen > 16384 - offerHeaderSize) throw mkErr("action metadata is too large");
        const isSmall = inlineHeaderSize + metaByteLen + size <= maxActionFrameBytes;
        const transferId = isSmall ? 0 : nextTransferId++ >>> 0;
        const headerSize = isSmall ? inlineHeaderSize : offerHeaderSize;
        const startFrame = new Uint8Array(headerSize + metaByteLen + (isSmall ? size : 0));
        startFrame[0] = 3;
        startFrame[1] = (isSmall ? inlineKind : offerKind) | format << 4;
        startFrame.set(typeBytes, 2);
        const view = viewOf(startFrame);
        view.setUint16(34, metaByteLen);
        if (!isSmall) {
          view.setUint32(36, transferId);
          view.setFloat64(40, size);
        }
        if (metaByteLen > 0) encodeBytesInto(metaJson, startFrame.subarray(headerSize, headerSize + metaByteLen));
        if (isSmall) startFrame.set(source instanceof Uint8Array ? source : new Uint8Array(await source.arrayBuffer()), headerSize + metaByteLen);
        const isExplicitTarget = targets !== void 0 && targets !== null;
        if (!isExplicitTarget && isSmall && !sendToPending && broadcastInline) {
          const bcastResult = broadcastInline(startFrame, (peerId) => progressCb?.(1, peerId, metadata), signal);
          if (typeof bcastResult === "boolean" ? bcastResult : await bcastResult) return;
        }
        const rawIds = isExplicitTarget ? [targets].flat() : getPeerIds(sendToPending);
        const uniqueIds = [...new Set(rawIds)];
        if (isExplicitTarget && uniqueIds.length === 0) throw makeActionError("disconnected", "target peer list must not be empty");
        const resolvedTargets = [];
        for (const peerId of uniqueIds) {
          const transport = resolveTransport(peerId, sendToPending);
          if (!transport || !transport.isOpen) {
            if (isExplicitTarget) throw makeActionError("disconnected", noActivePeerMsg(peerId));
            continue;
          }
          resolvedTargets.push([peerId, transport]);
        }
        const pendingPromises = [];
        const pushPending = (p) => {
          p.catch(noOp2);
          pendingPromises.push(p);
        };
        for (const [peerId, transport] of resolvedTargets) if (isSmall) {
          checkAborted(signal);
          const prevQueue = outgoingInlineQueues.get(peerId);
          const drainRes = prevQueue ? void 0 : transport.waitForDrain(signal);
          if (drainRes === true) {
            try {
              transport.sendFrame(startFrame);
            } catch {
              throw disconnectedTransferErr();
            }
            progressCb?.(1, peerId, metadata);
            continue;
          }
          const task = (async () => {
            await prevQueue;
            await sendFrameToTransport(transport, startFrame, () => {
              checkAborted(signal);
              if (!transport.isOpen) throw disconnectedTransferErr();
            }, signal, void 0, void 0, drainRes);
            progressCb?.(1, peerId, metadata);
          })();
          const tail = task.catch(noOp2).finally(() => {
            if (outgoingInlineQueues.get(peerId) === tail) outgoingInlineQueues.delete(peerId);
          });
          outgoingInlineQueues.set(peerId, tail);
          pushPending(prevQueue && signal ? raceAbort(task, signal) : task);
        } else pushPending(sendBulkToPeer(peerId, transport, startFrame, transferId, source, size, metadata, progressCb, signal));
        if (pendingPromises.length > 0) await all(pendingPromises);
      }
    };
    actions.set(type, {
      sendToPending,
      receiveWhilePending,
      maxPayloadBytes,
      receiveScope,
      action: actionObj
    });
    return actionObj;
  };
  const handleData = (peerId, data) => {
    if (data.byteLength < 2 || data.byteLength > 65536) {
      failPeer(peerId, invalidFrameMsg);
      return;
    }
    const bytes = new Uint8Array(data);
    if (bytes[0] !== 3) {
      failPeer(peerId, "incompatible action protocol version");
      return;
    }
    const kind = bytes[1] & 15;
    const format = bytes[1] >>> 4 & 3;
    const flags = bytes[1] >>> 6;
    const view = viewOf(bytes);
    if (kind > cancelledKind || format > binaryFormat || flags > (kind === offerKind ? 1 : 0) || kind > offerKind && format !== textFormat || kind !== chunkKind && bytes.length > 16384) {
      failPeer(peerId, invalidFrameMsg);
      return;
    }
    if (kind >= chunkKind) {
      handleControlOrChunk(peerId, bytes, kind, view);
      return;
    }
    const headerSize = kind === inlineKind ? inlineHeaderSize : offerHeaderSize;
    if (bytes.length < headerSize) {
      failPeer(peerId, invalidActionMsg("header"));
      return;
    }
    const type = decodeActionType(bytes);
    let registered = actions.get(type);
    if (!registered && onUnknownType) {
      onUnknownType(type);
      registered = actions.get(type);
    }
    if (!canReceiveFromPeer(peerId, Boolean(registered?.receiveWhilePending))) return;
    const metaLength = view.getUint16(34);
    const payloadIndex = headerSize + metaLength;
    const size = kind === inlineKind ? bytes.length - payloadIndex : view.getFloat64(40);
    const transferId = kind === offerKind ? view.getUint32(36) : 0;
    if (!type || payloadIndex > bytes.length || !Number.isSafeInteger(size) || size < 0 || kind === offerKind && (size === 0 || payloadIndex !== bytes.length)) {
      failPeer(peerId, invalidActionMsg("proposal"));
      return;
    }
    let metadata;
    try {
      if (metaLength) metadata = fromJson(decodeBytes(bytes.subarray(headerSize, payloadIndex)));
    } catch {
      failPeer(peerId, invalidActionMsg("metadata"));
      return;
    }
    const message = {
      peerId,
      type,
      format,
      size,
      metadata
    };
    if (kind === inlineKind) {
      const dataSlice = bytes.subarray(payloadIndex);
      const resolved2 = resolveAdmission(message);
      if (!resolved2) return;
      const [registration, scope] = resolved2;
      const queueKey = scope ? `${type}\0${scope[0]}` : type;
      const hasGate = Boolean(scope ? scope[2] : registration.receiveGate);
      if (registration.receiver && !hasGate && !peers.get(peerId)?.inlineQueues.has(queueKey)) {
        let payload;
        try {
          payload = decodePayload(dataSlice, format, true);
        } catch {
          failPeer(peerId, invalidPayloadMsg);
          return;
        }
        deliverPayload(registration, payload, peerId, metadata);
        return;
      }
      if (!registration.receiver && !hasGate && !peers.get(peerId)?.inlineQueues.has(queueKey)) {
        bufferPreListenerInline(message, dataSlice);
        return;
      }
      const transfer2 = {
        ...createTransferBase(message, scope),
        kind: "inline",
        queueKey,
        state: {
          phase: "pending",
          data: dataSlice.slice()
        }
      };
      if (enqueueTransfer(transfer2, true)) {
        drainInline(peerId, queueKey);
        ensureIdleTimer(transfer2);
      }
      return;
    }
    if (peers.get(peerId)?.bulkTransfers.has(transferId)) {
      failPeer(peerId, "duplicate action offer");
      return;
    }
    const resolved = resolveAdmission(message, transferId);
    if (!resolved) return;
    const transfer = {
      ...createTransferBase(message, resolved[1]),
      kind: "bulk",
      transferId,
      chunkSize: flags === 1 ? maxChunkSize : minChunkSize,
      state: { phase: "closed" }
    };
    if (enqueueTransfer(transfer)) drain();
  };
  return {
    makeWireAction,
    handleData,
    clearPeer
  };
};

// ../node_modules/@trystero-p2p/core/dist/peer-transport.mjs
var backpressureWaitTimeoutMs = 1e4;
var waitForBufferedAmountLow = (channel, signal, timeoutMs = backpressureWaitTimeoutMs) => {
  if (signal?.aborted) return false;
  if (channel.readyState !== "open" || channel.bufferedAmount <= (channel.bufferedAmountLowThreshold ?? 0)) return channel.readyState === "open";
  return new Promise((res) => {
    let settled = false;
    let timeout = null;
    const abortCleanup = new AbortController();
    const onBufferLow = () => finish(true);
    const onCloseOrError = () => finish(false);
    const toggleChannel = (op) => {
      channel[op]("bufferedamountlow", onBufferLow);
      channel[op]("close", onCloseOrError);
      channel[op]("error", onCloseOrError);
    };
    const finish = (didDrain) => {
      if (settled) return;
      settled = true;
      toggleChannel("removeEventListener");
      abortCleanup.abort();
      timeout = resetTimer(timeout);
      res(didDrain);
    };
    timeout = setTimeout(() => finish(false), timeoutMs);
    unrefTimer(timeout);
    toggleChannel("addEventListener");
    signal?.addEventListener("abort", onCloseOrError, {
      once: true,
      signal: abortCleanup.signal
    });
    if (channel.readyState !== "open" || signal?.aborted) {
      finish(false);
      return;
    }
    if (channel.bufferedAmount <= (channel.bufferedAmountLowThreshold ?? 0)) finish(true);
  });
};
var destroyAfterFlush = (peer, graceMs = 40, capMs = 150, onDone) => {
  if (peer.isDead) {
    onDone?.();
    return noOp2;
  }
  peer.setHandlers({
    connect: noOp2,
    data: noOp2,
    stream: noOp2,
    close: noOp2,
    error: noOp2
  });
  const channel = peer.channel;
  if (!channel || channel.readyState !== "open") {
    peer.destroy();
    onDone?.();
    return noOp2;
  }
  const hasEventTarget = typeof channel.addEventListener === "function";
  let state;
  const finish = () => {
    switch (state.phase) {
      case "done":
        return;
      case "grace-hold":
        resetTimer(state.graceTimer);
        resetTimer(state.capTimer);
        break;
      case "draining":
        resetTimer(state.capTimer);
        break;
      default:
        unreachable(state);
    }
    state = { phase: "done" };
    if (hasEventTarget) {
      channel.removeEventListener("bufferedamountlow", maybeFinish);
      channel.removeEventListener("close", finish);
      channel.removeEventListener("error", finish);
    }
    peer.destroy();
    onDone?.();
  };
  const isBufferDrained = () => channel.readyState !== "open" || typeof channel.bufferedAmount !== "number" || channel.bufferedAmount <= 0;
  const maybeFinish = () => {
    if (state.phase === "draining" && isBufferDrained()) finish();
  };
  const capTimer = setTimeout(finish, Math.max(graceMs, capMs));
  unrefTimer(capTimer);
  if (graceMs > 0) {
    const graceTimer = setTimeout(() => {
      if (state.phase === "grace-hold") {
        state = {
          phase: "draining",
          capTimer: state.capTimer
        };
        maybeFinish();
      }
    }, graceMs);
    unrefTimer(graceTimer);
    state = {
      phase: "grace-hold",
      graceTimer,
      capTimer
    };
  } else state = {
    phase: "draining",
    capTimer
  };
  if (hasEventTarget) {
    try {
      channel.bufferedAmountLowThreshold = 0;
    } catch {
    }
    channel.addEventListener("bufferedamountlow", maybeFinish);
    channel.addEventListener("close", finish);
    channel.addEventListener("error", finish);
  }
  if (graceMs <= 0) maybeFinish();
  return finish;
};
var createDirectPeerTransport = (peer, isCurrent) => ({
  get isOpen() {
    const channelState = peer.channel?.readyState;
    return (!isCurrent || isCurrent()) && !peer.isDead && channelState !== "closing" && channelState !== "closed";
  },
  get bufferedAmount() {
    return typeof peer.channel?.bufferedAmount === "number" ? peer.channel.bufferedAmount : 0;
  },
  get maxBulkFrameBytes() {
    const sctpMax = peer.connection?.sctp?.maxMessageSize;
    return typeof sctpMax === "number" && Number.isFinite(sctpMax) && sctpMax >= 65536 ? maxBulkFrameBytes : maxActionFrameBytes;
  },
  sendFrame: (bytes) => {
    peer.sendData(bytes);
  },
  waitForDrain: (signal) => {
    if (signal?.aborted || isCurrent && !isCurrent() || peer.isDead) return false;
    if (!peer.channel) return true;
    return waitForBufferedAmountLow(peer.channel, signal);
  },
  close: () => peer.destroy()
});

// ../node_modules/@trystero-p2p/core/dist/signal-handler.mjs
var signalKeys = [
  "offer",
  "answer",
  "candidate"
];
var maxSignalMessageChars = 131072;
var maxSignalOfferIdChars = 64;
var maxSignalSdpChars = 65536;
var maxSignalCandidateChars = 4096;
var maxTrackedSignalPeers = 256;
var decryptErrDedupeTtlMs = 6e4;
var signalPeerIdPattern = /^[0-9A-Za-z]{20}$/;
var signalIdPattern = /^[\w.~:!-]{1,64}$/;
var buildSignalAad = (type, peerId, offerId) => `${type}|${peerId}|${offerId}`;
var isValidSignalId = (value, maxLen) => typeof value === "string" && value.length > 0 && value.length <= maxLen && signalIdPattern.test(value);
var isValidSignalPeerId = (value) => typeof value === "string" && signalPeerIdPattern.test(value);
var isValidSignalOfferId = (value) => isValidSignalId(value, maxSignalOfferIdChars);
var toPayload = (msg) => {
  if (typeof msg === "string") {
    if (msg.length > maxSignalMessageChars) return null;
    try {
      const parsed = fromJson(msg);
      return isObj(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return isObj(msg) ? msg : null;
};
var getString = (payload, key) => typeof payload[key] === "string" && payload[key] ? payload[key] : void 0;
var isPeerHandle = (value) => Boolean(value && typeof value === "object" && typeof value.signal === "function" && typeof value.destroy === "function" && typeof value.setHandlers === "function");
var parseSignalEnvelope = (msg) => {
  const payload = toPayload(msg);
  if (!payload) return null;
  const isRawString = typeof msg === "string";
  const hasSignalContent = signalKeys.some((k) => k in payload);
  if ("peerId" in payload && !isValidSignalPeerId(payload["peerId"]) || (hasSignalContent || payload["offerId"] !== void 0) && !isValidSignalOfferId(payload["offerId"]) || signalKeys.some((k) => {
    if (!(k in payload)) return false;
    const val = payload[k];
    return typeof val !== "string" || val === "" || val.length > (k === "candidate" ? maxSignalCandidateChars : maxSignalSdpChars);
  }) || "peer" in payload && (isRawString || payload["peer"] !== void 0 && !isPeerHandle(payload["peer"]))) return null;
  return [
    getString(payload, "peerId") ?? "",
    getString(payload, "offer"),
    getString(payload, "answer"),
    getString(payload, "candidate"),
    getString(payload, "offerId"),
    isPeerHandle(payload["peer"]) ? payload["peer"] : void 0
  ];
};
var hasTurnServer = (config) => hasIceUrl([...config.turnConfig ?? [], ...config.rtcConfig?.iceServers ?? []], /^turns?:/i);
var isDeadConnState = (s) => s === "closed" || s === "failed";
var getConnectedPeerHealth = (peer) => {
  const { connection: pc2, channel: ch } = peer;
  return peer.isDead || isDeadConnState(pc2.connectionState) || isDeadConnState(pc2.iceConnectionState) || ch?.readyState === "closing" || ch?.readyState === "closed" ? "stale" : !ch || ch.readyState !== "open" ? "transient" : "live";
};
var offerPostAnswerTtlMs = 23333;
var offerTtl = 57333;
var offerIdSize = 12;
var disconnectedPeerGraceMs = 7533;
var answeringTtlMs = 23333;
var isSlotAnnounceable = (slot) => !slot || slot.phase === "exhausted";
var hasCandidateSender = (slot) => slot?.phase === "retrying" || slot?.phase === "exhausted";
var clearRelaySlots = (slots) => {
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (slot?.phase === "retrying") resetTimer(slot.retryTimer);
    slots[i] = void 0;
  }
  slots.length = 0;
};
var freezeRelayRetriesKeepSenders = (slots) => {
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (!slot) continue;
    switch (slot.phase) {
      case "reserved":
        slots[i] = void 0;
        break;
      case "retrying":
        resetTimer(slot.retryTimer);
        slots[i] = {
          phase: "exhausted",
          sendCandidate: slot.sendCandidate
        };
        break;
      case "exhausted":
        break;
      default:
        unreachable(slot);
    }
  }
};
var clearOfferRelaySlot = (state, relayId) => {
  const current = state.relaySlots[relayId];
  if (!current) return;
  if (current.phase === "retrying") resetTimer(current.retryTimer);
  state.relaySlots[relayId] = void 0;
};
var clearOfferRelayIfReserved = (state, relayId) => {
  if (state?.relaySlots[relayId]?.phase === "reserved") state.relaySlots[relayId] = void 0;
};
var hasLiveOutboundOffer = (state, peer, offerId) => (state.outbound.phase === "advertising" || state.outbound.phase === "answered") && (!peer || state.outbound.peer === peer) && (offerId === void 0 || state.outbound.offerId === offerId);
var hasOutboundActivity = (state) => {
  switch (state.outbound.phase) {
    case "idle":
      return state.relaySlots.some(Boolean);
    case "allocating":
    case "advertising":
    case "answered":
      return true;
    default:
      return unreachable(state.outbound);
  }
};
var countPendingPeerConnections = (peerStates, excludePeerId) => {
  let count = 0;
  for (const [id, s] of peerStates) {
    if (id === excludePeerId || s.connection.phase === "connected") continue;
    if (s.outbound.phase === "allocating" || hasLiveOutboundOffer(s) && !s.outbound.peer.isDead) count++;
    if (s.inbound.phase === "answering" && !s.inbound.peer.isDead) count++;
  }
  return count;
};
var isPeerStateIdle = (s) => s.connection.phase === "disconnected" && s.inbound.phase === "idle" && !hasOutboundActivity(s);
var prunePeerStates = (peerStates) => {
  for (const [peerId, s] of peerStates) if (isPeerStateIdle(s)) peerStates.delete(peerId);
};
var counterAnnounceTimestamps = /* @__PURE__ */ new WeakMap();
var destroyAlive = (peer) => {
  if (peer && !peer.isDead) peer.destroy();
};
var resetAnsweringState = (state) => {
  counterAnnounceTimestamps.delete(state);
  if (state.inbound.phase === "answering") resetTimer(state.inbound.expiryTimer);
  state.inbound = { phase: "idle" };
};
var clearAnswering = (state, peer) => {
  if (state.inbound.phase === "answering" && state.inbound.peer === peer) {
    resetAnsweringState(state);
    if (state.connectedPeer !== peer) destroyAlive(peer);
  }
};
var markPeerConnected = (state, physical) => {
  if (state.inbound.phase === "answering" && state.inbound.peer !== physical) destroyAlive(state.inbound.peer);
  resetAnsweringState(state);
  state.connection = {
    phase: "connected",
    peer: physical,
    unhealthySince: null
  };
};
var detachConnectedPeer = (state, physical) => {
  if (state?.connection.phase === "connected" && state.connection.peer === physical) state.connection = { phase: "disconnected" };
};
var clearConnectedPeer = (state) => {
  if (state.connection.phase !== "connected") return;
  const { peer } = state.connection;
  state.connection = { phase: "disconnected" };
  destroyAlive(peer);
};
var resetOfferState = (state) => {
  counterAnnounceTimestamps.delete(state);
  clearRelaySlots(state.relaySlots);
  switch (state.outbound.phase) {
    case "idle":
    case "allocating":
      break;
    case "advertising":
    case "answered":
      resetTimer(state.outbound.expiryTimer);
      if (state.outbound.peer !== state.connectedPeer) destroyAlive(state.outbound.peer);
      break;
    default:
      unreachable(state.outbound);
  }
  state.outbound = { phase: "idle" };
  state.didReportFailure = false;
};
var createPeerState = () => ({
  outbound: { phase: "idle" },
  inbound: { phase: "idle" },
  connection: { phase: "disconnected" },
  relaySlots: [],
  didReportFailure: false,
  get offerPeer() {
    return hasLiveOutboundOffer(this) ? this.outbound.peer : null;
  },
  get answeringPeer() {
    return this.inbound.phase === "answering" ? this.inbound.peer : null;
  },
  get connectedPeer() {
    return this.connection.phase === "connected" ? this.connection.peer : null;
  }
});
var getState = (peerStates, peerId) => {
  const existing = peerStates.get(peerId);
  if (existing) return existing;
  if (peerStates.size >= maxTrackedSignalPeers) {
    let evictKey;
    let fallbackKey;
    for (const [k, s] of peerStates) {
      if (isPeerStateIdle(s)) {
        evictKey = k;
        break;
      }
      if (fallbackKey === void 0 && s.connection.phase === "disconnected") fallbackKey = k;
    }
    const targetKey = evictKey ?? fallbackKey;
    if (targetKey !== void 0) {
      const evicted = peerStates.get(targetKey);
      if (evicted) {
        destroyAlive(evicted.answeringPeer);
        resetOfferState(evicted);
        resetAnsweringState(evicted);
      }
      peerStates.delete(targetKey);
    }
  }
  const created = createPeerState();
  peerStates.set(peerId, created);
  return created;
};
var createSignalHandler = (ctx) => {
  const { appId, getRoomId, config, peerStates, getRootTopicPlaintext, rootTopicP, selfTopicP, toPlain, toCipher, isLeaving, onError, checkoutOffers, claimLeasedOffer, reclaimLeasedOffer, encryptOffer, initPeer: initPeerFn, connectPeer, disconnectPeer, announceIntervals, announceIntervalMs: announceIntervalMs2, getSelfIdNow, selfIdP, onPeerDiscovered, shouldConnectPeer } = ctx;
  const relaySignalPeers = [];
  const recentDecryptErrors = createBoundedCache(512);
  const dialBackoffs = createBoundedCache(512);
  const inFlightOfferDecrypts = /* @__PURE__ */ new Map();
  const getSelfId = () => selfIdP;
  const peerTopicOf = (peerId) => hashTopic(topicPath(getRootTopicPlaintext(), peerId));
  const atPendingCap = (peerId) => countPendingPeerConnections(peerStates, peerId) >= 64;
  const reportSdpFailure = (state, peerId) => {
    if (isLeaving() || state.connection.phase === "connected" || state.didReportFailure) return;
    state.didReportFailure = true;
    const turnConfigured = hasTurnServer(config);
    onError?.({
      code: "peer-connect-failed",
      peerId,
      turnConfigured,
      message: `could not connect to peer ${peerId} after exchanging SDP; ${turnConfigured ? "verify TURN server URLs and credentials" : "configure TURN via turnConfig or rtcConfig.iceServers"}`,
      appId,
      roomId: getRoomId()
    });
  };
  const reportDecryptErr = (peerId, stage, cause) => {
    const key = `${peerId}:${stage}`;
    const now2 = Date.now();
    const prev = recentDecryptErrors.get(key);
    if (prev !== void 0 && now2 - prev < decryptErrDedupeTtlMs) return;
    recentDecryptErrors.set(key, now2);
    onError?.({
      code: "decrypt-failed",
      peerId,
      stage,
      message: `failed to decrypt ${stage} (incorrect password or corrupted signal)`,
      appId,
      roomId: getRoomId(),
      cause
    });
  };
  const createAnsweringExpiryTimer = (peerId, peer) => {
    const timer = setTimeout(() => {
      const current = peerStates.get(peerId);
      if (!current || current.connection.phase === "connected" || current.inbound.phase !== "answering" || current.inbound.peer !== peer) return;
      if (current.inbound.didSendAnswer) reportSdpFailure(current, peerId);
      clearAnswering(current, peer);
      prunePeerStates(peerStates);
    }, answeringTtlMs);
    unrefTimer(timer);
    return timer;
  };
  const createOfferExpiryTimer = (peerId, offerId, ttlMs = offerTtl) => {
    const timer = setTimeout(() => {
      const current = peerStates.get(peerId);
      if (!current || current.connection.phase === "connected" || !hasLiveOutboundOffer(current, void 0, offerId)) return;
      if (current.outbound.phase === "answered") reportSdpFailure(current, peerId);
      resetOfferState(current);
      prunePeerStates(peerStates);
    }, ttlMs);
    unrefTimer(timer);
    return timer;
  };
  const bindOfferPeerHandlers = (state, peerId, peer, onSignal) => {
    const onClosedOrError = () => {
      if (state.offerPeer === peer && state.connection.phase !== "connected") {
        if (state.outbound.phase === "answered") reportSdpFailure(state, peerId);
        resetOfferState(state);
      }
      disconnectPeer(peer, peerId);
      prunePeerStates(peerStates);
    };
    peer.setHandlers({
      connect: () => {
        dialBackoffs.delete(peerId);
        connectPeer(peer, peerId);
      },
      ...onSignal ? { signal: onSignal } : {},
      close: onClosedOrError,
      error: onClosedOrError
    });
  };
  const ensureOffer = (state, peerId) => {
    switch (state.outbound.phase) {
      case "advertising":
        return Promise.resolve([
          state.outbound.peer,
          state.outbound.offerSdp,
          state.outbound.offerId
        ]);
      case "allocating":
        return state.outbound.promise;
      case "answered":
        return Promise.resolve(null);
      case "idle":
        break;
      default:
        return unreachable(state.outbound);
    }
    if (atPendingCap(peerId)) return Promise.resolve(null);
    const isAllocCanceled = () => isLeaving() || state.outbound.phase !== "allocating" || state.outbound.promise !== pending;
    const allocateOffer = async () => {
      const localSelfId = getSelfIdNow() ?? await getSelfId();
      let firstOffer;
      try {
        firstOffer = (await checkoutOffers(1, false, (peer2, oid) => encryptOffer(peer2, localSelfId, oid), offerIdSize))[0];
      } catch (error) {
        if (isAllocCanceled()) return null;
        throw error;
      }
      if (!firstOffer) {
        if (isAllocCanceled()) return null;
        throw mkErr("failed to allocate offer peer");
      }
      const { peer, offer } = firstOffer;
      const offerId = firstOffer.offerId || genId(offerIdSize);
      if (isAllocCanceled()) {
        peer.destroy();
        return null;
      }
      const bufferedCandidates = [];
      const expiryTimer = createOfferExpiryTimer(peerId, offerId);
      state.didReportFailure = false;
      state.outbound = {
        phase: "advertising",
        peer,
        offerId,
        offerSdp: offer,
        expiryTimer,
        bufferedCandidates
      };
      bindOfferPeerHandlers(state, peerId, peer, (signal) => {
        if (state.connection.phase !== "connected" && hasLiveOutboundOffer(state, peer, offerId)) {
          state.outbound.bufferedCandidates.push(signal);
          for (const slot of state.relaySlots) if (hasCandidateSender(slot)) slot.sendCandidate(signal);
        }
      });
      return [
        peer,
        offer,
        offerId
      ];
    };
    const pending = allocateOffer().finally(() => {
      if (state.outbound.phase === "allocating" && state.outbound.promise === pending) state.outbound = { phase: "idle" };
    });
    state.outbound = {
      phase: "allocating",
      promise: pending
    };
    return pending;
  };
  const transitionOutboundToAnswered = (state, peerId, peer, offerId) => {
    let bufferedCandidates = [];
    if (hasLiveOutboundOffer(state)) {
      resetTimer(state.outbound.expiryTimer);
      if (state.outbound.peer === peer && state.outbound.offerId === offerId) {
        bufferedCandidates = state.outbound.bufferedCandidates;
        freezeRelayRetriesKeepSenders(state.relaySlots);
      } else {
        clearRelaySlots(state.relaySlots);
        if (state.connectedPeer !== state.outbound.peer) destroyAlive(state.outbound.peer);
      }
    } else clearRelaySlots(state.relaySlots);
    state.outbound = {
      phase: "answered",
      peer,
      offerId,
      expiryTimer: createOfferExpiryTimer(peerId, offerId, offerPostAnswerTtlMs),
      bufferedCandidates
    };
  };
  const handleAnnouncement = async (relayId, peerId, signalPeer, retryAttempt = 0) => {
    const state = peerStates.get(peerId);
    if (!state || state.connection.phase === "connected" || state.inbound.phase !== "idle" || state.outbound.phase === "answered") {
      clearOfferRelayIfReserved(state, relayId);
      return;
    }
    if (state.relaySlots[relayId]?.phase !== "reserved") return;
    let peerTopic;
    let offerInfo;
    let localSelfId;
    try {
      [peerTopic, offerInfo, localSelfId] = await all([
        peerTopicOf(peerId),
        ensureOffer(state, peerId),
        getSelfId()
      ]);
    } catch (err) {
      clearOfferRelayIfReserved(state, relayId);
      prunePeerStates(peerStates);
      throw err;
    }
    if (!offerInfo) {
      clearOfferRelayIfReserved(state, relayId);
      return;
    }
    if (isLeaving()) {
      resetOfferState(state);
      return;
    }
    const isStateConnected = (s) => s.connection.phase === "connected";
    if (isStateConnected(state) || state.inbound.phase !== "idle" || state.outbound.phase !== "advertising" || state.relaySlots[relayId]?.phase !== "reserved") {
      clearOfferRelayIfReserved(state, relayId);
      return;
    }
    const [offerPeer, offerSdp, offerId] = offerInfo;
    const sendCandidate = (signal) => {
      if (isLeaving() || state.connection.phase === "connected" || !hasLiveOutboundOffer(state, offerPeer, offerId) || signal.type !== "candidate") return;
      toCipher(signal, localSelfId, offerId).then((enc2) => {
        if (!isLeaving() && state.connection.phase !== "connected" && hasLiveOutboundOffer(state, offerPeer, offerId)) signalPeer(peerTopic, toJson({
          peerId: localSelfId,
          offerId,
          candidate: enc2.sdp
        }));
      }).catch(noOp2);
    };
    const retryTimer = setTimeout(() => {
      if (retryAttempt >= 2 || isLeaving() || state.connection.phase === "connected" || state.inbound.phase !== "idle" || state.outbound.phase !== "advertising" || state.outbound.peer !== offerPeer || state.outbound.offerId !== offerId) {
        const cur = peerStates.get(peerId);
        if (cur && cur.connection.phase !== "connected") {
          if (retryAttempt >= 2 && hasLiveOutboundOffer(cur, offerPeer, offerId)) cur.relaySlots[relayId] = {
            phase: "exhausted",
            sendCandidate
          };
          else clearOfferRelaySlot(cur, relayId);
          prunePeerStates(peerStates);
        }
        return;
      }
      state.relaySlots[relayId] = { phase: "reserved" };
      handleAnnouncement(relayId, peerId, signalPeer, retryAttempt + 1).catch((err) => {
        if (!isLeaving()) logErr("signal", err);
      });
    }, retryAttempt === 0 && announceIntervals[relayId] === void 0 ? 2e3 : (announceIntervals[relayId] ?? announceIntervalMs2) * 0.9);
    unrefTimer(retryTimer);
    signalPeer(peerTopic, toJson({
      peerId: localSelfId,
      offerId,
      offer: offerSdp
    }));
    state.relaySlots[relayId] = {
      phase: "retrying",
      retryTimer,
      sendCandidate
    };
    state.outbound.bufferedCandidates.forEach(sendCandidate);
  };
  const replayExistingAnswerIfMatch = async (state, relayId, peerId, offer, offerId, signalPeer) => {
    if (state.inbound.phase !== "answering" || state.inbound.peer.isDead || state.inbound.replay.offer !== offer || state.inbound.replay.offerId !== offerId) return;
    const { replay } = state.inbound;
    const lastSentAt = replay.lastSentAt[relayId];
    if (lastSentAt !== void 0 && Date.now() - lastSentAt < 1e3) return;
    replay.lastSentAt[relayId] = Date.now();
    const peerTopic = await peerTopicOf(peerId);
    if (!isLeaving() && state.connection.phase !== "connected" && state.inbound.phase === "answering" && state.inbound.replay === replay) {
      const send = (message) => {
        signalPeer(peerTopic, message);
      };
      replay.relays[relayId] = send;
      replay.messages.forEach(send);
    }
  };
  const decryptOfferDeduped = (peerId, offer, offerId) => {
    const key = `${peerId}|${offerId}|${offer}`;
    const existing = inFlightOfferDecrypts.get(key);
    if (existing) return existing;
    const task = toPlain({
      type: "offer",
      sdp: offer
    }, peerId, offerId).catch((err) => {
      reportDecryptErr(peerId, "offer", err);
      return null;
    }).finally(() => {
      inFlightOfferDecrypts.delete(key);
    });
    inFlightOfferDecrypts.set(key, task);
    return task;
  };
  const handleOffer = async (relayId, peerId, offer, offerId, signalPeer) => {
    if (!offerId) return;
    const localSelfId = getSelfIdNow() ?? await getSelfId();
    if (shouldConnectPeer && !shouldConnectPeer(peerId, "inbound")) return;
    const existingState = peerStates.get(peerId);
    if (existingState && (existingState.inbound.phase === "answering" || existingState.outbound.phase === "answered")) return replayExistingAnswerIfMatch(existingState, relayId, peerId, offer, offerId, signalPeer);
    if (existingState && hasOutboundActivity(existingState) && localSelfId < peerId) return;
    if (atPendingCap(peerId)) return;
    const plainOffer = await decryptOfferDeduped(peerId, offer, offerId);
    if (!plainOffer || isLeaving()) return;
    const state = getState(peerStates, peerId);
    if (state.connection.phase === "connected") return;
    if (state.inbound.phase === "answering" || state.outbound.phase === "answered") return replayExistingAnswerIfMatch(state, relayId, peerId, offer, offerId, signalPeer);
    if (hasOutboundActivity(state)) {
      if (localSelfId < peerId) return;
      resetOfferState(state);
    }
    if (atPendingCap(peerId)) {
      prunePeerStates(peerStates);
      return;
    }
    const answerPeer = initPeerFn(false, config);
    const replay = {
      offer,
      offerId,
      messages: [],
      lastSentAt: [],
      relays: []
    };
    replay.lastSentAt[relayId] = Date.now();
    const expiryTimer = createAnsweringExpiryTimer(peerId, answerPeer);
    let preAnswerCandidates = [];
    state.didReportFailure = false;
    state.inbound = {
      phase: "answering",
      peer: answerPeer,
      offerId,
      expiryTimer,
      didSendAnswer: false,
      replay
    };
    const isActiveAnswering = (s) => !isLeaving() && s.inbound.phase === "answering" && s.inbound.peer === answerPeer && !answerPeer.isDead;
    const onClosedOrError = () => {
      if (state.inbound.phase === "answering" && state.inbound.peer === answerPeer && state.connection.phase !== "connected" && state.inbound.didSendAnswer) reportSdpFailure(state, peerId);
      clearAnswering(state, answerPeer);
      disconnectPeer(answerPeer, peerId);
      prunePeerStates(peerStates);
    };
    answerPeer.setHandlers({
      connect: () => {
        dialBackoffs.delete(peerId);
        connectPeer(answerPeer, peerId);
      },
      close: onClosedOrError,
      error: onClosedOrError
    });
    if (answerPeer.isDead) {
      clearAnswering(state, answerPeer);
      prunePeerStates(peerStates);
      return;
    }
    const peerTopic = await peerTopicOf(peerId);
    if (!isActiveAnswering(state) || state.inbound.replay !== replay) return;
    replay.relays[relayId] = (message) => {
      signalPeer(peerTopic, message);
    };
    let publishQueue = Promise.resolve();
    const enqueueEncryptedPublish = (signal) => {
      publishQueue = publishQueue.then(async () => {
        const enc2 = await toCipher(signal, localSelfId, offerId);
        if (!isActiveAnswering(state)) return;
        const isAnswer = signal.type === "answer";
        const message = toJson({
          peerId: localSelfId,
          offerId,
          ...isAnswer ? { answer: enc2.sdp } : { candidate: enc2.sdp }
        });
        const now2 = Date.now();
        replay.messages.push(message);
        replay.relays.forEach((send, id) => {
          if (send) {
            replay.lastSentAt[id] = now2;
            send(message);
          }
        });
        if (isAnswer && preAnswerCandidates) {
          state.inbound.didSendAnswer = true;
          const queued = preAnswerCandidates;
          preAnswerCandidates = null;
          queued.forEach(enqueueEncryptedPublish);
        }
      }).catch(noOp2);
    };
    answerPeer.setHandlers({ signal: (signal) => {
      if (!isActiveAnswering(state) || signal.type !== "answer" && signal.type !== "candidate") return;
      if (signal.type === "candidate" && preAnswerCandidates) preAnswerCandidates.push(signal);
      else enqueueEncryptedPublish(signal);
    } });
    await answerPeer.signal(plainOffer);
  };
  const handleCandidate = async (peerId, candidate, offerId, peer) => {
    if (!offerId) return;
    const state = peerStates.get(peerId);
    if (!peer && !state?.offerPeer && !state?.answeringPeer) return;
    let plainCandidate;
    try {
      plainCandidate = await toPlain({
        type: candidateType,
        sdp: candidate
      }, peerId, offerId);
    } catch {
      return;
    }
    const currentState = peerStates.get(peerId);
    const targetPeer = peer && !peer.isDead ? peer : currentState && hasLiveOutboundOffer(currentState, void 0, offerId) ? currentState.outbound.peer : currentState?.inbound.phase === "answering" && currentState.inbound.offerId === offerId ? currentState.inbound.peer : null;
    if (targetPeer && !targetPeer.isDead) targetPeer.signal(plainCandidate);
  };
  const handleAnswer = async (peerId, answer, offerId, peer) => {
    if (!offerId) return;
    if (shouldConnectPeer && !shouldConnectPeer(peerId, peer ? "outbound" : "inbound")) {
      if (peer) {
        reclaimLeasedOffer(peer);
        destroyAlive(peer);
      } else {
        const currentState = peerStates.get(peerId);
        if (currentState && hasLiveOutboundOffer(currentState, void 0, offerId)) resetOfferState(currentState);
      }
      return;
    }
    const localSelfId = getSelfIdNow() ?? await getSelfId();
    let plainAnswer;
    try {
      plainAnswer = await toPlain({
        type: "answer",
        sdp: answer
      }, peerId, offerId);
    } catch (err) {
      if (peer) {
        reclaimLeasedOffer(peer);
        destroyAlive(peer);
      }
      reportDecryptErr(peerId, "answer", err);
      return;
    }
    if (peer) {
      if (!claimLeasedOffer(peer) || peer.isDead) {
        destroyAlive(peer);
        return;
      }
      const state2 = getState(peerStates, peerId);
      if (state2.connection.phase === "connected" || state2.outbound.phase === "answered" || state2.inbound.phase === "answering" && !state2.inbound.peer.isDead && localSelfId > peerId) {
        peer.destroy();
        return;
      }
      if (state2.inbound.phase === "answering") clearAnswering(state2, state2.inbound.peer);
      resetOfferState(state2);
      transitionOutboundToAnswered(state2, peerId, peer, offerId);
      bindOfferPeerHandlers(state2, peerId, peer);
      peer.signal(plainAnswer);
      return;
    }
    const state = peerStates.get(peerId);
    if (!state || state.outbound.phase !== "advertising" || state.outbound.offerId !== offerId || state.outbound.peer.isDead) return;
    const offerPeer = state.outbound.peer;
    transitionOutboundToAnswered(state, peerId, offerPeer, offerId);
    offerPeer.signal(plainAnswer);
  };
  const sendDirectPing = (peerId, localSelfId, state, signalPeer) => peerTopicOf(peerId).then((peerSelfTopic) => {
    if (!isLeaving() && state.connection.phase !== "connected" && state.inbound.phase === "idle" && state.outbound.phase !== "answered") signalPeer(peerSelfTopic, toJson({ peerId: localSelfId }));
  });
  return {
    handleMessage: (relayId) => async (topic, msg, signalPeer) => {
      try {
        if (isLeaving()) return;
        relaySignalPeers[relayId] = signalPeer;
        const parsed = parseSignalEnvelope(msg);
        if (!parsed) return;
        const [peerId, offer, answer, candidate, offerId, peer] = parsed;
        const knownSelfId = getSelfIdNow();
        if (!peerId || knownSelfId && peerId === knownSelfId) return;
        const [rootTopic, selfTopic, localSelfId] = await all([
          rootTopicP,
          selfTopicP,
          getSelfId()
        ]);
        if (peerId === localSelfId || isLeaving() || topic !== rootTopic && topic !== selfTopic) return;
        onPeerDiscovered?.(peerId, relayId, signalPeer);
        const state = peerStates.get(peerId);
        if (state?.connection.phase === "connected") {
          const health = getConnectedPeerHealth(state.connection.peer);
          if (health === "live") {
            state.connection.unhealthySince = null;
            return;
          }
          if (health === "stale") clearConnectedPeer(state);
          else {
            const nowMs = Date.now();
            if (nowMs - (state.connection.unhealthySince ??= nowMs) < disconnectedPeerGraceMs) return;
            clearConnectedPeer(state);
          }
        }
        if (!offer && !answer && !candidate) {
          if (shouldConnectPeer && !shouldConnectPeer(peerId, "outbound") || !peerStates.has(peerId) && atPendingCap(peerId)) return;
          const announceState = getState(peerStates, peerId);
          if (announceState.inbound.phase !== "idle" || announceState.connection.phase === "connected" || announceState.outbound.phase === "answered") return;
          if (localSelfId >= peerId && !announceState.offerPeer) {
            let lastSentByRelay = counterAnnounceTimestamps.get(announceState);
            if (!lastSentByRelay) {
              lastSentByRelay = [];
              counterAnnounceTimestamps.set(announceState, lastSentByRelay);
            }
            const lastSentAt = lastSentByRelay[relayId];
            if (lastSentAt !== void 0 && Date.now() - lastSentAt < 1e3) return;
            lastSentByRelay[relayId] = Date.now();
            await sendDirectPing(peerId, localSelfId, announceState, signalPeer);
            return;
          }
          if (isSlotAnnounceable(announceState.relaySlots[relayId])) {
            announceState.relaySlots[relayId] = { phase: "reserved" };
            await handleAnnouncement(relayId, peerId, signalPeer);
          }
          return;
        }
        if (offer) {
          await handleOffer(relayId, peerId, offer, offerId, signalPeer);
          return;
        }
        if (candidate) {
          await handleCandidate(peerId, candidate, offerId, peer);
          return;
        }
        if (answer) await handleAnswer(peerId, answer, offerId, peer);
      } catch (err) {
        if (!isLeaving()) logErr("signal", err);
      }
    },
    dialPeer: (peerId) => {
      if (!isValidSignalPeerId(peerId)) return;
      getSelfId().then((localSelfId) => {
        if (isLeaving() || !peerId || peerId === localSelfId || shouldConnectPeer && !shouldConnectPeer(peerId, "outbound") || !peerStates.has(peerId) && atPendingCap(peerId)) return;
        const state = getState(peerStates, peerId);
        if (state.connection.phase === "connected" || state.inbound.phase !== "idle" || state.outbound.phase !== "idle" || !relaySignalPeers.some(Boolean)) return;
        const now2 = Date.now();
        const backoff = dialBackoffs.get(peerId);
        if (backoff && now2 < backoff[1]) return;
        const attempts = (backoff?.[0] ?? 0) + 1;
        dialBackoffs.set(peerId, [attempts, now2 + Math.min(6e4, 2e3 * 2 ** (attempts - 1))]);
        relaySignalPeers.forEach((signalPeer, relayId) => {
          if (!signalPeer) return;
          if (localSelfId < peerId) {
            if (state.outbound.phase !== "answered" && isSlotAnnounceable(state.relaySlots[relayId])) {
              state.relaySlots[relayId] = { phase: "reserved" };
              handleAnnouncement(relayId, peerId, signalPeer).catch((err) => {
                if (!isLeaving()) logErr("signal", err);
              });
            }
          } else sendDirectPing(peerId, localSelfId, state, signalPeer).catch(noOp2);
        });
      }).catch((err) => {
        if (!isLeaving()) logErr("signal", err);
      });
    }
  };
};

// ../node_modules/@trystero-p2p/core/dist/offer-manager.mjs
var offerLeaseTtlMs = 18e4;
var defaultOfferIdSize = 20;
var offerRoomLeftErr = /* @__PURE__ */ mkErr("room left while preparing offer");
var createOfferManager = (makeOffer) => {
  const leaseStates = /* @__PURE__ */ new WeakMap();
  const activeLeases = /* @__PURE__ */ new Set();
  let destroyed = false;
  const closeLease = (peer) => {
    const entry = leaseStates.get(peer);
    if (entry?.phase === "leased") resetTimer(entry.timer);
    activeLeases.delete(peer);
    leaseStates.set(peer, { phase: "closed" });
    peer.destroy();
  };
  const claimLeased = (peer) => {
    if (destroyed || peer.isDead) return false;
    const entry = leaseStates.get(peer);
    if (!entry) return true;
    switch (entry.phase) {
      case "leased":
        resetTimer(entry.timer);
        activeLeases.delete(peer);
        leaseStates.set(peer, { phase: "claimed" });
        return true;
      case "claimed":
        return true;
      case "closed":
        return false;
      default:
        return unreachable(entry);
    }
  };
  const reclaimLeased = (peer) => {
    if (leaseStates.get(peer)?.phase === "leased") closeLease(peer);
  };
  const checkout = (n, leaseOffers, encryptOffer, offerIdSize2 = defaultOfferIdSize) => {
    const toRecord = async (didRetry = false) => {
      if (destroyed) throw offerRoomLeftErr;
      const peer = makeOffer();
      const offerId = genId(offerIdSize2);
      try {
        const offer = await encryptOffer(peer, offerId);
        if (destroyed) throw offerRoomLeftErr;
        if (leaseOffers) {
          const timer = setTimeout(() => {
            if (leaseStates.get(peer)?.phase === "leased") closeLease(peer);
          }, offerLeaseTtlMs);
          unrefTimer(timer);
          leaseStates.set(peer, {
            phase: "leased",
            timer
          });
          activeLeases.add(peer);
          return {
            peer,
            offer,
            offerId,
            claim: () => {
              claimLeased(peer);
            },
            reclaim: () => reclaimLeased(peer)
          };
        }
        return {
          peer,
          offer,
          offerId
        };
      } catch (error) {
        peer.destroy();
        if (!didRetry && !destroyed) return toRecord(true);
        throw error;
      }
    };
    return all(alloc(n, () => toRecord()));
  };
  return {
    checkout,
    getOffers: (n, encryptOffer) => checkout(n, true, encryptOffer),
    claimLeased,
    reclaimLeased,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      for (const peer of Array.from(activeLeases)) closeLease(peer);
    }
  };
};

// ../node_modules/@trystero-p2p/core/dist/peer.mjs
var iceTimeout = 15e3;
var iceCandidateSettleMs = 150;
var disconnectedCloseDelayMs = 5e3;
var iceCandidateEvent = "icecandidate";
var iceStateEvent = "icegatheringstatechange";
var iceConnectionStateEvent = "iceconnectionstatechange";
var offerType = "offer";
var answerType = "answer";
var outOfRangePattern = /out of range/i;
var maxPendingRemoteCandidates = 128;
var maxRemoteCandidateSdpLength = 8192;
var peer_default = (initiator, config) => {
  const { trickleIce, rtcConfig, rtcPolyfill, turnConfig } = config;
  const iceServers = [...rtcConfig?.iceServers ?? defaultIceServers, ...turnConfig ?? []];
  const pc2 = new (rtcPolyfill ?? RTCPeerConnection)({
    ...rtcConfig,
    iceServers
  });
  let connectHandler;
  let closeHandler;
  let errorHandler;
  const pendingIceGathering = /* @__PURE__ */ new Set();
  const shouldTrickleIce = trickleIce !== false;
  const pendingRemoteCandidates = [];
  let activeCandidateFlush = null;
  const streamSenders = /* @__PURE__ */ new WeakMap();
  const trackSender = (stream, sender) => {
    let senders = streamSenders.get(stream);
    if (!senders) {
      senders = /* @__PURE__ */ new Set();
      streamSenders.set(stream, senders);
    }
    senders.add(sender);
  };
  let lifecycle = { phase: "open" };
  let negotiation = { phase: "idle" };
  let offerGeneration = 0;
  let dataState = { phase: "unbound-idle" };
  let signalHandler;
  const pendingSignals = [];
  let streamHandler;
  const pendingStreams = [];
  let dataChannel = null;
  let settledOffer;
  let resolveInitialOffer = null;
  const initialOfferP = initiator ? new Promise((resolve) => {
    resolveInitialOffer = resolve;
  }) : void 0;
  const settleInitialOffer = (signal) => {
    if (resolveInitialOffer) {
      const resolve = resolveInitialOffer;
      resolveInitialOffer = null;
      settledOffer = signal;
      resolve(signal);
    }
  };
  const clearDisconnectedGrace = () => {
    if (lifecycle.phase === "disconnected-grace") {
      resetTimer(lifecycle.timer);
      lifecycle = { phase: "open" };
    }
  };
  const emitClose = () => {
    if (lifecycle.phase === "closed") return;
    if (lifecycle.phase === "disconnected-grace") resetTimer(lifecycle.timer);
    lifecycle = { phase: "closed" };
    offerGeneration += 1;
    negotiation = { phase: "idle" };
    settleInitialOffer();
    if (dataState.phase === "unbound-buffering") {
      resetTimer(dataState.deadlineTimer);
      dataState.queue.length = 0;
    }
    dataState = { phase: "closed" };
    signalHandler = void 0;
    pendingSignals.length = 0;
    streamHandler = void 0;
    pendingStreams.length = 0;
    pendingRemoteCandidates.length = 0;
    pendingIceGathering.forEach((finish) => finish());
    closeHandler?.();
  };
  const isClosed = () => {
    if (lifecycle.phase !== "closed" && pc2.connectionState === "closed") emitClose();
    return lifecycle.phase === "closed";
  };
  const emitSignal = (signal) => {
    if (isClosed()) return;
    if (signal.type === offerType) {
      const wasInitialOfferPending = resolveInitialOffer !== null;
      settleInitialOffer(signal);
      if (wasInitialOfferPending && !signalHandler && !pc2.remoteDescription) return;
    }
    if (signalHandler) signalHandler(signal);
    else pendingSignals.push(signal);
  };
  const appendSignalHandler = (handler) => {
    if (isClosed()) return;
    if (signalHandler) {
      const prev = signalHandler;
      signalHandler = (sig) => {
        prev(sig);
        handler(sig);
      };
      return;
    }
    signalHandler = handler;
    for (const queued of pendingSignals.splice(0)) {
      if (isClosed() || !signalHandler) break;
      signalHandler(queued);
    }
  };
  const localDescriptionSignal = (peerConnection) => ({
    type: peerConnection.localDescription?.type ?? offerType,
    sdp: peerConnection.localDescription?.sdp ?? ""
  });
  const getRemoteUfrag = () => pc2.remoteDescription?.sdp?.match(/a=ice-ufrag:(\S+)/)?.[1] ?? null;
  const canApplyRemoteCandidate = (candidate) => {
    if (!pc2.remoteDescription) return false;
    const remoteMLineCount = (pc2.remoteDescription.sdp?.match(/^m=/gm) ?? []).length;
    if (typeof candidate.sdpMLineIndex === "number" && remoteMLineCount > 0 && candidate.sdpMLineIndex >= remoteMLineCount) return false;
    const remoteUfrag = getRemoteUfrag();
    return !(remoteUfrag && candidate.usernameFragment && candidate.usernameFragment !== remoteUfrag);
  };
  const addIceCandidateSafe = async (candidate) => {
    try {
      await pc2.addIceCandidate(candidate);
      return true;
    } catch (err) {
      if (err instanceof Error && outOfRangePattern.test(err.message) && typeof candidate.sdpMLineIndex === "number") return false;
      throw err;
    }
  };
  const queueRemoteCandidate = (candidate) => {
    if (isClosed()) return;
    if (pendingRemoteCandidates.length >= maxPendingRemoteCandidates) pendingRemoteCandidates.shift();
    pendingRemoteCandidates.push(candidate);
  };
  const flushPendingRemoteCandidates = async () => {
    if (isClosed() || !pc2.remoteDescription) return;
    if (activeCandidateFlush) {
      await activeCandidateFlush;
      if (isClosed() || !pc2.remoteDescription) return;
    }
    if (!pendingRemoteCandidates.length) return;
    const runFlush = (async () => {
      const stillPending = [];
      try {
        while (!isClosed() && pc2.remoteDescription && pendingRemoteCandidates.length > 0) {
          const remoteUfrag = getRemoteUfrag();
          for (const candidate of pendingRemoteCandidates.splice(0)) {
            if (isClosed()) return;
            if (remoteUfrag && candidate.usernameFragment && candidate.usernameFragment !== remoteUfrag) continue;
            if (!canApplyRemoteCandidate(candidate) || !await addIceCandidateSafe(candidate)) stillPending.push(candidate);
          }
        }
      } finally {
        if (!isClosed() && stillPending.length > 0) {
          const tail = pendingRemoteCandidates.splice(0);
          for (const item of [...stillPending, ...tail]) queueRemoteCandidate(item);
        }
        activeCandidateFlush = null;
      }
    })();
    activeCandidateFlush = runFlush;
    await runFlush;
  };
  const addRemoteCandidate = async (candidate) => {
    if (activeCandidateFlush || !canApplyRemoteCandidate(candidate)) {
      queueRemoteCandidate(candidate);
      return;
    }
    if (!await addIceCandidateSafe(candidate)) queueRemoteCandidate(candidate);
  };
  const setupDataChannel = (channel) => {
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = 65535;
    const failData = () => {
      warn("excessive pre-handler data; disconnecting peer");
      channel.close();
      pc2.close();
      emitClose();
    };
    channel.onmessage = (e) => {
      if (dataChannel !== channel || dataState.phase === "closed") return;
      const data = e.data;
      const maxFrameBytes = dataState.phase === "bound" ? maxBulkFrameBytes : maxRoomFrameBytes;
      if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data) || data.byteLength > maxFrameBytes) {
        failData();
        return;
      }
      switch (dataState.phase) {
        case "bound":
          dataState.handler(data);
          break;
        case "unbound-idle": {
          const deadlineTimer = setTimeout(failData, pendingDataTimeoutMs);
          unrefTimer(deadlineTimer);
          dataState = {
            phase: "unbound-buffering",
            queue: [data],
            deadlineTimer
          };
          break;
        }
        case "unbound-buffering":
          if (dataState.queue.length >= 64) {
            failData();
            return;
          }
          dataState.queue.push(data);
          break;
        default:
          unreachable(dataState);
      }
    };
    channel.onopen = () => {
      if (dataChannel === channel && !isClosed()) connectHandler?.();
    };
    channel.onclose = () => {
      if (dataChannel === channel) emitClose();
    };
    channel.onerror = ({ error }) => {
      if (dataChannel !== channel || isClosed() || error?.errorDetail === "sctp-failure" && (error.sctpCauseCode === 12 || /^User-Initiated Abort\b/.test(error.message))) return;
      errorHandler?.(toError(error, "data channel error"));
    };
  };
  const expectsTurnCandidate = hasIceUrl(iceServers, /^turns?:/i);
  const expectsStunCandidate = !expectsTurnCandidate && hasIceUrl(iceServers, /^stuns?:/i);
  const targetCandidatePattern = expectsTurnCandidate ? /\btyp relay\b/ : expectsStunCandidate ? /\btyp (?:srflx|relay|prflx)\b/ : /\btyp (?:host|srflx|relay|prflx)\b/;
  const waitForIceGathering = async (peerConnection) => {
    await new Promise((resolve) => {
      let done = false;
      let settleTimeout = null;
      const finish = () => {
        if (done) return;
        done = true;
        resetTimer(timeout);
        resetTimer(settleTimeout);
        peerConnection.removeEventListener(iceStateEvent, checkState);
        peerConnection.removeEventListener(iceCandidateEvent, onCandidate);
        pendingIceGathering.delete(finish);
        resolve();
      };
      const scheduleSettle = (candidateLine = "") => {
        if (done) return;
        const sdp = `${peerConnection.localDescription?.sdp ?? ""}
${candidateLine}`;
        if (targetCandidatePattern.test(sdp)) {
          resetTimer(settleTimeout);
          settleTimeout = setTimeout(finish, iceCandidateSettleMs);
          unrefTimer(settleTimeout);
        }
      };
      const checkState = () => {
        if (peerConnection.iceGatheringState === "complete" || isClosed()) finish();
        else scheduleSettle();
      };
      const onCandidate = (event) => {
        const { candidate } = event;
        if (candidate) scheduleSettle(candidate.candidate);
        else finish();
      };
      const timeout = setTimeout(finish, iceTimeout);
      unrefTimer(timeout);
      pendingIceGathering.add(finish);
      peerConnection.addEventListener(iceStateEvent, checkState);
      peerConnection.addEventListener(iceCandidateEvent, onCandidate);
      checkState();
    });
    return localDescriptionSignal(peerConnection);
  };
  const readLocalDescription = () => shouldTrickleIce ? localDescriptionSignal(pc2) : waitForIceGathering(pc2);
  const emitLocalDescriptionSignal = async (expectedGen) => {
    const signal = await readLocalDescription();
    if (isClosed() || expectedGen !== void 0 && offerGeneration !== expectedGen) return;
    emitSignal(signal);
    return signal;
  };
  if (initiator) {
    dataChannel = pc2.createDataChannel("data");
    setupDataChannel(dataChannel);
  } else pc2.ondatachannel = ({ channel }) => {
    if (dataChannel && dataChannel !== channel) {
      dataChannel.onopen = dataChannel.onclose = dataChannel.onmessage = dataChannel.onerror = null;
      dataChannel.close();
    }
    dataChannel = channel;
    setupDataChannel(channel);
  };
  const createOffer = async () => {
    if (isClosed() || negotiation.phase !== "idle" || pc2.signalingState !== "stable") {
      if (isClosed()) settleInitialOffer();
      return;
    }
    const gen = ++offerGeneration;
    negotiation = {
      phase: "making-offer",
      gen
    };
    try {
      await pc2.setLocalDescription();
      if (isClosed() || offerGeneration !== gen) return;
      return await emitLocalDescriptionSignal(gen);
    } catch (err) {
      if (offerGeneration !== gen) return;
      settleInitialOffer();
      errorHandler?.(toError(err, "failed to create local offer"));
    } finally {
      if (negotiation.phase === "making-offer" && negotiation.gen === gen) negotiation = { phase: "idle" };
    }
  };
  pc2.onnegotiationneeded = () => {
    createOffer();
  };
  pc2.onicecandidate = ({ candidate }) => {
    if (!shouldTrickleIce || !candidate || isClosed()) return;
    const candidatePayload = typeof candidate.toJSON === "function" ? candidate.toJSON() : {
      candidate: candidate.candidate,
      sdpMid: candidate.sdpMid,
      sdpMLineIndex: candidate.sdpMLineIndex,
      usernameFragment: candidate.usernameFragment
    };
    emitSignal({
      type: candidateType,
      sdp: JSON.stringify(candidatePayload)
    });
  };
  const isDisconnectedState = () => pc2.connectionState === "disconnected" || pc2.iceConnectionState === "disconnected";
  const handleConnectionStateChange = () => {
    if (lifecycle.phase === "closed") return;
    const cs = pc2.connectionState;
    const is = pc2.iceConnectionState;
    if (cs === "failed" || cs === "closed" || is === "failed" || is === "closed") {
      emitClose();
      return;
    }
    if (cs === "connected" || cs === "connecting" || is === "connected" || is === "completed" || is === "checking") {
      clearDisconnectedGrace();
      return;
    }
    if (isDisconnectedState() && lifecycle.phase === "open") {
      const timer = setTimeout(() => {
        if (lifecycle.phase !== "disconnected-grace") return;
        lifecycle = { phase: "open" };
        if (isDisconnectedState()) emitClose();
      }, disconnectedCloseDelayMs);
      unrefTimer(timer);
      lifecycle = {
        phase: "disconnected-grace",
        timer
      };
    }
  };
  pc2.onconnectionstatechange = handleConnectionStateChange;
  pc2.addEventListener(iceConnectionStateEvent, handleConnectionStateChange);
  pc2.ontrack = (e) => {
    const stream = e.streams[0];
    if (stream && !isClosed()) {
      if (streamHandler) streamHandler(stream);
      else pendingStreams.push(stream);
    }
  };
  if (initiator) queueMicrotask(() => {
    if (!isClosed() && negotiation.phase === "idle" && pc2.signalingState === "stable" && !pc2.localDescription) pc2.onnegotiationneeded?.(new Event("negotiationneeded"));
  });
  return {
    connection: pc2,
    get channel() {
      return dataChannel;
    },
    get isDead() {
      return isClosed();
    },
    getOffer: async () => {
      if (!initiator) return;
      if (resolveInitialOffer !== null) return initialOfferP;
      if (settledOffer && !pc2.remoteDescription) return settledOffer;
      return pc2.localDescription?.type === offerType ? readLocalDescription() : settledOffer;
    },
    async signal(sdp) {
      if (isClosed()) return;
      if (sdp.type === "candidate") {
        if (sdp.sdp.length > maxRemoteCandidateSdpLength) return;
        try {
          const candidate = JSON.parse(sdp.sdp);
          if (candidate && typeof candidate === "object") await addRemoteCandidate(candidate);
        } catch (err) {
          errorHandler?.(toError(err, "failed to parse remote candidate"));
        }
        return;
      }
      if (dataChannel?.readyState === "open" && !sdp.sdp?.includes("a=rtpmap")) return;
      try {
        const rtcSdp = { ...sdp };
        if (sdp.type === offerType) {
          const isCollision = negotiation.phase === "making-offer" || pc2.signalingState !== "stable" && negotiation.phase !== "applying-remote-answer";
          if (isCollision && initiator) return;
          offerGeneration += 1;
          if (negotiation.phase === "making-offer") negotiation = { phase: "idle" };
          if (isCollision && pc2.signalingState !== "stable") await all([pc2.setLocalDescription({ type: "rollback" }), pc2.setRemoteDescription(rtcSdp)]);
          else await pc2.setRemoteDescription(rtcSdp);
          await flushPendingRemoteCandidates();
          await pc2.setLocalDescription();
          return await emitLocalDescriptionSignal();
        }
        if (sdp.type === answerType) {
          negotiation = { phase: "applying-remote-answer" };
          try {
            await pc2.setRemoteDescription(rtcSdp);
            await flushPendingRemoteCandidates();
          } finally {
            if (negotiation.phase === "applying-remote-answer") negotiation = { phase: "idle" };
          }
        }
      } catch (err) {
        if (!isClosed()) errorHandler?.(toError(err, "failed to apply remote signal"));
      }
    },
    sendData: (data) => {
      if (isClosed() || !dataChannel || dataChannel.readyState === "closing" || dataChannel.readyState === "closed") throw mkErr(peerDisconnectedMsg);
      dataChannel.send(data);
    },
    destroy: () => {
      clearDisconnectedGrace();
      settleInitialOffer();
      dataChannel?.close();
      if (pc2.connectionState !== "closed") pc2.close();
      emitClose();
    },
    setHandlers: (newHandlers) => {
      if ("connect" in newHandlers) connectHandler = newHandlers.connect;
      if ("close" in newHandlers) closeHandler = newHandlers.close;
      if ("error" in newHandlers) errorHandler = newHandlers.error;
      if ("data" in newHandlers && dataState.phase !== "closed") {
        const nextDataHandler = newHandlers.data;
        if (nextDataHandler) {
          let queuedData = [];
          if (dataState.phase === "unbound-buffering") {
            resetTimer(dataState.deadlineTimer);
            queuedData = dataState.queue.splice(0);
          }
          dataState = {
            phase: "bound",
            handler: nextDataHandler
          };
          for (const frame of queuedData) {
            if (dataState.phase !== "bound") break;
            dataState.handler(frame);
          }
        } else {
          if (dataState.phase === "unbound-buffering") resetTimer(dataState.deadlineTimer);
          dataState = { phase: "unbound-idle" };
        }
      }
      if (newHandlers.signal) appendSignalHandler(newHandlers.signal);
      if ("stream" in newHandlers && !isClosed()) {
        streamHandler = newHandlers.stream;
        if (streamHandler) for (const stream of pendingStreams.splice(0)) {
          if (isClosed() || !streamHandler) break;
          streamHandler(stream);
        }
      }
    },
    addStream: (stream) => {
      stream.getTracks().forEach((track) => {
        const sender = pc2.addTrack(track, stream);
        if (sender) trackSender(stream, sender);
      });
    },
    removeStream: (stream) => {
      const senders = streamSenders.get(stream);
      if (senders) {
        streamSenders.delete(stream);
        senders.forEach((sender) => pc2.removeTrack(sender));
        return;
      }
      const tracks = stream.getTracks();
      pc2.getSenders().forEach((sender) => {
        if (sender.track && tracks.includes(sender.track)) pc2.removeTrack(sender);
      });
    },
    addTrack: (track, stream) => {
      const sender = pc2.addTrack(track, stream);
      if (sender && stream) trackSender(stream, sender);
    },
    removeTrack: (track, stream) => {
      const sender = pc2.getSenders().find((s) => s.track === track);
      if (sender) {
        if (stream) streamSenders.get(stream)?.delete(sender);
        pc2.removeTrack(sender);
      }
    },
    replaceTrack: (oldTrack, newTrack) => {
      const sender = pc2.getSenders().find((s) => s.track === oldTrack);
      if (sender) return sender.replaceTrack(newTrack);
    }
  };
};
var defaultIceServers = [...alloc(3, (_, i) => `stun:stun${i || ""}.l.google.com:19302`), "stun:stun.cloudflare.com:3478"].map((url) => ({ urls: url }));

// ../node_modules/@trystero-p2p/core/dist/actions.mjs
var maxConcurrentRequestsPerPeer = 64;
var requestFailedMsg = "request failed";
var getEnvelopeRecord = (metadata) => isObj(metadata) && typeof metadata["r"] === "string" ? metadata : null;
var getRequestMetadata = (metadata) => {
  const record = getEnvelopeRecord(metadata);
  return record ? [record.r, Object.hasOwn(record, "m") ? record.m : void 0] : null;
};
var getResponseMetadata = (metadata) => {
  const record = getEnvelopeRecord(metadata);
  return record ? [record.r, typeof record.e === "string" ? record.e : void 0] : null;
};
var withMetadata = (context, metadata) => metadata === void 0 ? context : {
  ...context,
  metadata
};
var wrapAuthMetadata = (cert, userMetadata) => cert ? {
  [authMetaKey]: cert,
  ...userMetadata === void 0 ? {} : { m: userMetadata }
} : userMetadata;
var extractAuthMetadata = (wireMeta) => {
  if (isObj(wireMeta) && authMetaKey in wireMeta) {
    const rawCert = wireMeta[authMetaKey];
    return [validateRoleCertificateShape(rawCert) ? rawCert : void 0, Object.hasOwn(wireMeta, "m") ? wireMeta["m"] : void 0];
  }
  return [void 0, wireMeta];
};
var normalizeRequiredRoles = (roles2) => {
  if (roles2 === void 0) return [];
  const list = [roles2].flat().filter(Boolean);
  if (list.length === 0) throw mkErr("action roles must contain at least one non-empty role name");
  return [...new Set(list)].sort();
};
var sameSortedRoles = (a, b) => a.length === b.length && a.every((role, idx) => role === b[idx]);
var createActionManager = (deps) => {
  const resolveTransport = deps.getTransport;
  const userIdOf = (peerId) => deps.getPeerUserId ? deps.getPeerUserId(peerId) : peerId;
  const rolesOf = (peerId) => deps.getPeerRoles ? [...deps.getPeerRoles(peerId)] : [];
  const hasActivePeer = (peerId) => Boolean(resolveTransport(peerId, false)?.isOpen);
  const publicActions = /* @__PURE__ */ Object.create(null);
  const internalActions = /* @__PURE__ */ new Map();
  const requestWaiters = /* @__PURE__ */ new Map();
  const activeRequestControllers = /* @__PURE__ */ new Map();
  const { makeWireAction, handleData, clearPeer: clearWirePeer } = createActionWireManager({
    resolveTransport,
    getPeerIds: deps.getPeerIds,
    canReceiveFromPeer: deps.canReceiveFromPeer,
    onPeerError: deps.onPeerError,
    ...deps.broadcastInline ? { broadcastInline: deps.broadcastInline } : {},
    ...deps.onUnknownType ? { onUnknownType: deps.onUnknownType } : {},
    ...deps.maxReceiveBytes === void 0 ? {} : { maxReceiveBytes: deps.maxReceiveBytes }
  });
  const toProgressBridge = (handler, metadata) => handler ? (progress, peerId) => {
    const res = handler(progress, withMetadata({
      peerId,
      userId: userIdOf(peerId)
    }, metadata));
    if (res && typeof res.then === "function") Promise.resolve(res).catch((err) => logErr("progress handler", err));
  } : void 0;
  const makeInternalAction = (type, options = {}) => {
    const wireType = type.startsWith("@_") ? type : `${"@_"}${type}`;
    const sendToPending = Boolean(options.sendToPending);
    const wireAction = makeWireAction(wireType, options);
    const existing = internalActions.get(wireType);
    if (existing) return existing;
    const [subProgress, emitProgress, , hasProgressListeners] = createEventEmitter("progress handler");
    const [subMessage, emitMessage] = createEventEmitter("internal action handler", (active) => {
      wireAction.onMessage(active ? (payload, peerId, metadata) => {
        emitMessage(payload, withMetadata({
          peerId,
          userId: userIdOf(peerId)
        }, metadata));
      } : null);
    });
    const [setReceiveGate, getReceiveGate] = initSingleHandler("onReceive", (handler) => {
      wireAction.onReceive(handler ? (ctx) => handler(withMetadata({
        peerId: ctx.peerId,
        userId: userIdOf(ctx.peerId),
        byteLength: ctx.byteLength,
        signal: ctx.signal
      }, ctx.metadata)) : null);
    });
    wireAction.onProgress((progress, peerId, metadata) => {
      if (hasProgressListeners()) emitProgress(progress, withMetadata({
        peerId,
        userId: userIdOf(peerId)
      }, metadata));
    });
    const action = lockMethods({
      send: (data, sendOpts = {}) => wireAction.send(data, deps.resolveSendTarget ? deps.resolveSendTarget(sendOpts.target, sendToPending) : sendOpts.target, sendOpts.metadata, toProgressBridge(sendOpts.onProgress, sendOpts.metadata), sendOpts.signal),
      onMessage: (handler, listenerOpts) => subMessage(handler, listenerOpts),
      onReceiveProgress: (handler, listenerOpts) => subProgress(handler, listenerOpts),
      onReceive: (handler, listenerOpts) => setReceiveGate(handler ?? getReceiveGate(), listenerOpts)
    }, [
      "onMessage",
      "onReceive",
      "onReceiveProgress"
    ]);
    internalActions.set(wireType, action);
    return action;
  };
  const closeWaiter = (waiter) => {
    const prev = waiter.state;
    switch (prev.phase) {
      case "done":
        return false;
      case "preparing":
        waiter.state = { phase: "done" };
        requestWaiters.delete(waiter.requestId);
        prev.controller.abort();
        return true;
      case "active":
        waiter.state = { phase: "done" };
        resetTimer(prev.timer);
        requestWaiters.delete(waiter.requestId);
        prev.controller.abort();
        return true;
      default:
        return unreachable(prev);
    }
  };
  const isWaiterSettled = (waiter) => waiter.state.phase === "done";
  const activateWaiter = (waiter, timeoutMs) => {
    if (waiter.state.phase !== "preparing") return false;
    let timer = null;
    if (timeoutMs !== void 0) {
      timer = setTimeout(() => {
        if (waiter.state.phase === "active") waiter.reject(makeActionError("timeout", "request timed out"));
      }, timeoutMs);
      unrefTimer(timer);
    }
    waiter.state = {
      phase: "active",
      controller: waiter.state.controller,
      timer
    };
    return true;
  };
  const clearPeer = (id, error) => {
    clearWirePeer(id);
    const controllers = activeRequestControllers.get(id);
    if (controllers) {
      activeRequestControllers.delete(id);
      controllers.forEach((controller) => controller.abort());
    }
    const disconnectedErr = makeActionError("disconnected", toErrorMessage(error, peerDisconnectedMsg));
    for (const waiter of Array.from(requestWaiters.values())) {
      if (waiter.peerId !== id) continue;
      switch (waiter.state.phase) {
        case "preparing":
        case "active":
          waiter.reject(disconnectedErr);
          break;
        case "done":
          break;
        default:
          unreachable(waiter.state);
      }
    }
  };
  const matchResponseWaiter = (peerId, metadata) => {
    const parsed = getResponseMetadata(metadata);
    const waiter = parsed ? requestWaiters.get(parsed[0]) : void 0;
    return parsed && waiter && waiter.state.phase === "active" && waiter.peerId === peerId ? [parsed, waiter] : null;
  };
  const responseAction = makeWireAction(`${"@_"}response`, { receiveScope: (peerId, metadata) => {
    const matched = matchResponseWaiter(peerId, metadata);
    if (!matched) return null;
    const [parsed, waiter] = matched;
    if (waiter.state.phase !== "active") return null;
    const receive = parsed[1] === void 0 ? waiter.getReceive() : null;
    return [
      parsed[0],
      waiter.state.controller.signal,
      receive ? (context) => receive({
        byteLength: context.byteLength,
        peerId: context.peerId,
        userId: userIdOf(context.peerId),
        kind: "response",
        signal: context.signal,
        roles: rolesOf(context.peerId)
      }) : null,
      (reason) => {
        waiter.reject(makeActionError("rejected", reason));
      }
    ];
  } });
  responseAction.onProgress((progress, id, metadata) => {
    const matched = matchResponseWaiter(id, metadata);
    if (matched && matched[0][1] === void 0) matched[1].emitReceiveProgress(progress, {
      peerId: id,
      userId: userIdOf(id)
    });
  });
  responseAction.onMessage((payload, id, metadata) => {
    const matched = matchResponseWaiter(id, metadata);
    if (!matched) return;
    const [parsed, waiter] = matched;
    if (parsed[1] !== void 0) waiter.reject(makeActionError("rejected", parsed[1]));
    else waiter.resolve(payload);
  });
  const makeActionCore = (type, config, internal) => {
    if (!internal && type.startsWith("@_")) throw mkErr(`action namespace "${type}" is reserved for internal protocol use`);
    if (config && ("onMessage" in config || "onRequest" in config || "onReceive" in config || "onReceiveProgress" in config)) throw mkErr("makeAction config does not accept event handlers; subscribe via action.on*(fn)");
    const kind = config?.kind ?? "message";
    const requiredRoles = normalizeRequiredRoles(config?.roles);
    const hasRoleGuard = requiredRoles.length > 0;
    const existing = publicActions[type];
    if (existing) {
      if (existing.kind !== kind || existing.internal !== internal || !sameSortedRoles(existing.requiredRoles, requiredRoles)) throw actionRedefinedErr(type);
      return existing.action;
    }
    if (hasRoleGuard) deps.registerActionAuthority?.(type, requiredRoles);
    const rawAction = makeWireAction(type);
    const [subProgress, emitProgress, clearProgress, hasProgressListeners] = createEventEmitter("progress handler");
    const extractWireMeta = (metadata) => extractAuthMetadata(kind === "request" ? getRequestMetadata(metadata)?.[1] : metadata);
    const resolveReqPeer = (target) => (deps.resolveRequestTarget ? deps.resolveRequestTarget(target, false) : target) ?? target;
    const buildPeerContext = (peerId, userMeta) => withMetadata({
      peerId,
      userId: userIdOf(peerId),
      roles: rolesOf(peerId)
    }, userMeta);
    const buildGateContext = (context, userMeta) => ({
      ...buildPeerContext(context.peerId, userMeta),
      byteLength: context.byteLength,
      signal: context.signal,
      kind
    });
    const syncReceiveGate = () => {
      if (!Boolean(getReceiveGate()) && !hasRoleGuard) {
        rawAction.onReceive(null);
        return;
      }
      rawAction.onReceive((context) => {
        const [inlineCert, userMeta] = extractWireMeta(context.metadata);
        if (!hasRoleGuard) {
          const gate = getReceiveGate();
          return gate ? gate(buildGateContext(context, userMeta)) : true;
        }
        if (!deps.authorizePeerAction) return false;
        const authRes = deps.authorizePeerAction(context.peerId, requiredRoles, inlineCert);
        const afterAuth = (allowed) => {
          if (!allowed) return false;
          const gate = getReceiveGate();
          return gate ? gate(buildGateContext(context, userMeta)) : true;
        };
        return typeof authRes === "boolean" ? afterAuth(authRes) : authRes.then(afterAuth, () => false);
      });
    };
    const [setReceiveGate, getReceiveGate, clearReceiveGate] = initSingleHandler("onReceive", () => syncReceiveGate());
    syncReceiveGate();
    rawAction.onProgress((progress, peerId, metadata) => {
      if (hasProgressListeners()) {
        const [, userMeta] = extractWireMeta(metadata);
        emitProgress(progress, withMetadata({
          peerId,
          userId: userIdOf(peerId)
        }, userMeta));
      }
    });
    const prepareSendMeta = async (userMeta) => {
      if (!hasRoleGuard) return userMeta;
      if (!deps.getLocalActionCert) throw mkErr(`${insufficientAuthPrefix} for action "${type}": requires [${requiredRoles.join(", ")}]`);
      const cert = await deps.getLocalActionCert(requiredRoles, type);
      return wrapAuthMetadata(cert, userMeta);
    };
    if (kind === "message") {
      const receiveMessage = (payload, peerId, metadata) => {
        if (hasRoleGuard && (!deps.authorizePeerAction || deps.authorizePeerAction(peerId, requiredRoles) !== true)) return;
        const [, userMeta] = extractAuthMetadata(metadata);
        emitMessage(payload, buildPeerContext(peerId, userMeta));
      };
      const [subMessage, emitMessage, clearMessage] = createEventEmitter("action handler", (active) => rawAction.onMessage(active ? receiveMessage : null));
      const action = lockMethods({
        send: async (data, options = {}) => {
          throwIfAborted(options.signal);
          const wireMetadata = hasRoleGuard ? await prepareSendMeta(options.metadata) : options.metadata;
          await rawAction.send(data, deps.resolveSendTarget ? deps.resolveSendTarget(options.target, false) : options.target, wireMetadata, toProgressBridge(options.onProgress, options.metadata), options.signal);
        },
        onMessage: (handler, options) => subMessage(handler, options),
        onReceive: (handler, options) => setReceiveGate(handler, options),
        onReceiveProgress: (handler, options) => subProgress(handler, options)
      }, [
        "onMessage",
        "onReceive",
        "onReceiveProgress"
      ]);
      publicActions[type] = {
        kind,
        requiredRoles,
        action,
        internal,
        clear: () => {
          clearMessage();
          clearReceiveGate();
          clearProgress();
        }
      };
      return action;
    }
    rawAction.onReject((peerId, metadata, reason) => {
      const parsed = getRequestMetadata(metadata);
      if (parsed) responseAction.send(null, peerId, {
        r: parsed[0],
        e: reason
      }).catch(noOp2);
    });
    const receiveRequest = (payload, peerId, metadata) => {
      const parsed = getRequestMetadata(metadata);
      if (!parsed) return;
      const requestId = parsed[0];
      let peerControllers = activeRequestControllers.get(peerId);
      if ((peerControllers?.size ?? 0) >= maxConcurrentRequestsPerPeer) {
        responseAction.send(null, peerId, {
          r: requestId,
          e: "too many concurrent requests"
        }).catch(noOp2);
        return;
      }
      const controller = new AbortController();
      if (!peerControllers) {
        peerControllers = /* @__PURE__ */ new Set();
        activeRequestControllers.set(peerId, peerControllers);
      }
      peerControllers.add(controller);
      const runHandler = async () => {
        if (hasRoleGuard && (!deps.authorizePeerAction || await deps.authorizePeerAction(peerId, requiredRoles) !== true)) throw mkErr(`${insufficientAuthPrefix} for request`);
        const handler = getRequestGate();
        if (!handler) throw mkErr("no active request handler");
        const [, userMeta] = extractAuthMetadata(parsed[1]);
        const response = await handler(payload, {
          ...buildPeerContext(peerId, userMeta),
          signal: controller.signal
        });
        if (response === void 0) throw mkErr("request handler returned undefined");
        return response;
      };
      runHandler().then((response) => controller.signal.aborted ? void 0 : responseAction.send(response, peerId, { r: requestId }, void 0, controller.signal), (error) => controller.signal.aborted ? void 0 : responseAction.send(null, peerId, {
        r: requestId,
        e: toErrorMessage(error, requestFailedMsg).slice(0, 512)
      }, void 0, controller.signal)).catch(noOp2).finally(() => {
        const set = activeRequestControllers.get(peerId);
        set?.delete(controller);
        if (set && !set.size) activeRequestControllers.delete(peerId);
        controller.abort();
      });
    };
    const [setRequestGate, getRequestGate, clearRequestGate] = initSingleHandler("onRequest", (handler) => rawAction.onMessage(handler ? receiveRequest : null));
    const requestToResolvedPeer = async (data, resolvedTarget, displayTarget, options) => {
      const { metadata, onProgress, signal, timeoutMs } = options;
      throwIfAborted(signal);
      if (!hasActivePeer(resolvedTarget)) throw makeActionError("disconnected", noActivePeerMsg(displayTarget));
      const requestId = crypto.randomUUID();
      const controller = new AbortController();
      const { promise: responsePromise, resolve, reject } = Promise.withResolvers();
      responsePromise.catch(noOp2);
      const waiter = {
        requestId,
        peerId: resolvedTarget,
        state: {
          phase: "preparing",
          controller
        },
        getReceive: getReceiveGate,
        emitReceiveProgress: emitProgress,
        resolve: (payload) => {
          if (closeWaiter(waiter)) resolve(payload);
        },
        reject: (err) => {
          if (closeWaiter(waiter)) reject(err);
        }
      };
      requestWaiters.set(requestId, waiter);
      if (signal) {
        const rejectAsAborted = () => {
          waiter.reject(makeActionError("aborted", operationAbortedMsg));
        };
        if (signal.aborted) rejectAsAborted();
        else signal.addEventListener("abort", rejectAsAborted, {
          once: true,
          signal: controller.signal
        });
      }
      if (isWaiterSettled(waiter)) return await responsePromise;
      let innerMeta = metadata;
      if (hasRoleGuard) {
        try {
          innerMeta = await prepareSendMeta(metadata);
        } catch (err) {
          waiter.reject(toError(err, requestFailedMsg));
          return await responsePromise;
        }
        if (isWaiterSettled(waiter)) return await responsePromise;
        if (!hasActivePeer(resolvedTarget)) {
          waiter.reject(makeActionError("disconnected", noActivePeerMsg(displayTarget)));
          return await responsePromise;
        }
      }
      if (!activateWaiter(waiter, timeoutMs)) return await responsePromise;
      try {
        const sendSignal = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
        rawAction.send(data, resolvedTarget, innerMeta === void 0 ? { r: requestId } : {
          r: requestId,
          m: innerMeta
        }, toProgressBridge(onProgress, metadata), sendSignal).catch((err) => {
          waiter.reject(toError(err, requestFailedMsg));
        });
        return await responsePromise;
      } finally {
        waiter.reject(makeActionError("aborted", operationAbortedMsg));
      }
    };
    const requestOne = (data, options) => {
      const { target, ...rest } = options;
      return requestToResolvedPeer(data, resolveReqPeer(target), target, rest);
    };
    const lockedAction = lockMethods({
      request: requestOne,
      requestMany: async (data, options) => {
        const { targets, onResult, ...requestOptions } = options;
        throwIfAborted(requestOptions.signal);
        return all(targets.map(async (target) => {
          const resolvedTarget = resolveReqPeer(target);
          const base = {
            peerId: resolvedTarget,
            userId: userIdOf(resolvedTarget) || target
          };
          let result;
          try {
            result = {
              ...base,
              status: "fulfilled",
              value: await requestToResolvedPeer(data, resolvedTarget, target, requestOptions)
            };
          } catch (err) {
            const error = toError(err, requestFailedMsg);
            if (error.kind === "aborted" || !error.kind) throw error;
            result = error.kind === "timeout" || error.kind === "disconnected" ? {
              ...base,
              status: error.kind
            } : {
              ...base,
              status: "rejected",
              error
            };
          }
          onResult?.(result);
          return result;
        }));
      },
      onRequest: (handler, options) => setRequestGate(handler, options),
      onReceive: (handler, options) => setReceiveGate(handler, options),
      onReceiveProgress: (handler, options) => subProgress(handler, options)
    }, [
      "onRequest",
      "onReceive",
      "onReceiveProgress"
    ]);
    publicActions[type] = {
      kind,
      requiredRoles,
      action: lockedAction,
      internal,
      clear: () => {
        clearRequestGate();
        clearReceiveGate();
        clearProgress();
      }
    };
    return lockedAction;
  };
  return {
    makeAction: ((type, config) => makeActionCore(type, config, false)),
    makeInternalAction,
    makeInternalRequestAction: (type) => {
      const wireType = type.startsWith("@_") ? type : `${"@_"}${type}`;
      return makeActionCore(wireType, { kind: "request" }, true);
    },
    handleData,
    clearPeer,
    clearListeners: () => {
      values(publicActions).forEach((entry) => {
        if (!entry.internal) entry.clear();
      });
    }
  };
};

// ../node_modules/@trystero-p2p/core/dist/handshake.mjs
var peerIdentityErr = /* @__PURE__ */ mkErr("peer identity verification failed");
var handshakeDisconnectErr = /* @__PURE__ */ mkErr("peer disconnected during handshake");
var defaultHandshakeTimeoutMs = 1e4;
var maxBufferedHandshakeMessages = 16;
var hsStepKey = `__${libId}_id`;
var hsDomain = /* @__PURE__ */ domainTag("id-hs", 2);
var extractDtlsFingerprints = (sdp) => {
  if (!sdp || typeof sdp !== "string") return [];
  const matches = sdp.matchAll(/^a=fingerprint:([^\r\n]+)$/gm);
  const set = /* @__PURE__ */ new Set();
  for (const m of matches) {
    const val = m[1]?.trim().toLowerCase();
    if (val) set.add(val);
  }
  return [...set].sort();
};
var parseAndVerifyPeerIdentityClaims = async (raw, expectedStep, remotePeerId, expectedRemoteDtls, localDtls = []) => {
  if (!raw || typeof raw !== "object") throw peerIdentityErr;
  const msg = raw;
  if (msg[hsStepKey] !== expectedStep || typeof msg.n !== "string" || msg.n.length < 16 || !Array.isArray(msg.dtls) || !isStr(msg.uid) || typeof msg.pk !== "string" || typeof msg.uk !== "string" || expectedStep === 2 && (typeof msg.ps !== "string" || typeof msg.us !== "string")) throw peerIdentityErr;
  const dtls = msg.dtls.filter((x2) => typeof x2 === "string");
  if (expectedRemoteDtls.length > 0 && expectedRemoteDtls.join(",") !== dtls.join(",") || localDtls.length > 0 && dtls.length === 0) throw mkErr("DTLS fingerprint mismatch");
  const peerPubJwk = compactPubToJwk(msg.pk);
  const userPubJwk = compactPubToJwk(msg.uk);
  if (!peerPubJwk || !userPubJwk) throw peerIdentityErr;
  const [peerOk, userOk] = await all([verifyPeerIdKey(remotePeerId, peerPubJwk), verifyUserIdKey(msg.uid, userPubJwk)]);
  if (!peerOk || !userOk) throw peerIdentityErr;
  return [
    msg.n,
    dtls,
    msg.uid,
    peerPubJwk,
    userPubJwk,
    typeof msg.ps === "string" ? msg.ps : void 0,
    typeof msg.us === "string" ? msg.us : void 0
  ];
};
var verifyTranscriptDualSignatures = async (transcriptBytes, peerSigB64, userSigB64, peerPubJwk, userPubJwk) => {
  const [peerOk, userOk] = await all([verifyWithP256(fromBase64Url(peerSigB64), transcriptBytes, peerPubJwk), verifyWithP256(fromBase64Url(userSigB64), transcriptBytes, userPubJwk)]);
  if (!peerOk || !userOk) throw peerIdentityErr;
};
var createIdentityHandshake = (deps) => {
  const { endpointIdentityP, appId, roomId, getUserIdentity, onVerified } = deps;
  const signTranscript = async (transcriptBytes, localUser) => {
    const localEndpoint = await endpointIdentityP;
    const [psBytes, usBytes] = await all([localEndpoint.sign(transcriptBytes), localUser.sign(transcriptBytes)]);
    return {
      ps: toBase64Url(psBytes),
      us: toBase64Url(new Uint8Array(usBytes))
    };
  };
  const encodeTranscript = (resolvedRoomId, initPeerId, respPeerId, initNonce, respNonce, initDtls, respDtls, initUid, respUid) => encodeBytes(toJson([
    hsDomain,
    appId,
    resolvedRoomId,
    initPeerId,
    respPeerId,
    initNonce,
    respNonce,
    initDtls,
    respDtls,
    initUid,
    respUid
  ]));
  const run = async (remotePeerId, send, receive, isInitiator, peerHandle) => {
    const [resolvedRoomId, localUser, localEndpoint] = await all([
      roomId,
      getUserIdentity(),
      endpointIdentityP
    ]);
    const effectiveSelfId = localEndpoint.peerId;
    const peer = peerHandle ?? deps.getPeerHandle?.(remotePeerId);
    const localDtls = extractDtlsFingerprints(peer?.connection?.localDescription?.sdp);
    const remoteDtls = extractDtlsFingerprints(peer?.connection?.remoteDescription?.sdp);
    if (peer?.connection && (!localDtls.length || !remoteDtls.length)) throw mkErr("DTLS fingerprint missing");
    const sendClaims = (step, n, extra) => send({
      [hsStepKey]: step,
      n,
      dtls: localDtls,
      uid: localUser.userId,
      pk: jwkToCompactPub(localEndpoint.signPubJwk),
      uk: jwkToCompactPub(localUser.signPubJwk),
      ...extra
    });
    const verifyStep = (raw, step) => parseAndVerifyPeerIdentityClaims(raw, step, remotePeerId, remoteDtls, localDtls);
    const resolveRemoteDtls = (claimed) => remoteDtls.length > 0 ? remoteDtls : claimed;
    const toVerified = (userId, peerPubKey, userPubKey) => ({
      userId,
      peerPubKey,
      userPubKey
    });
    if (isInitiator) {
      const initNonce = crypto.randomUUID();
      await sendClaims(1, initNonce);
      const { data: step2 } = await receive();
      const [rNonce, rDtls, rUid, rPeerPub, rUserPub, rPs, rUs] = await verifyStep(step2, 2);
      const transcriptBytes2 = encodeTranscript(resolvedRoomId, effectiveSelfId, remotePeerId, initNonce, rNonce, localDtls, resolveRemoteDtls(rDtls), localUser.userId, rUid);
      await verifyTranscriptDualSignatures(transcriptBytes2, rPs, rUs, rPeerPub, rUserPub);
      const sigs = await signTranscript(transcriptBytes2, localUser);
      const sendStep3 = () => send({
        [hsStepKey]: 3,
        ...sigs
      });
      const verified2 = toVerified(rUid, rPeerPub, rUserPub);
      try {
        onVerified?.(remotePeerId, verified2, peer);
      } catch (err) {
        if (err === peerBannedErr) await sendStep3();
        throw err;
      }
      await sendStep3();
      return verified2;
    }
    const { data: step1 } = await receive();
    const [iNonce, iDtls, iUid, iPeerPub, iUserPub] = await verifyStep(step1, 1);
    const respNonce = crypto.randomUUID();
    const transcriptBytes = encodeTranscript(resolvedRoomId, remotePeerId, effectiveSelfId, iNonce, respNonce, resolveRemoteDtls(iDtls), localDtls, iUid, localUser.userId);
    await sendClaims(2, respNonce, await signTranscript(transcriptBytes, localUser));
    const { data: step3 } = await receive();
    if (!step3 || typeof step3 !== "object") throw peerIdentityErr;
    const msg3 = step3;
    if (msg3[hsStepKey] !== 3 || typeof msg3.ps !== "string" || typeof msg3.us !== "string") throw peerIdentityErr;
    await verifyTranscriptDualSignatures(transcriptBytes, msg3.ps, msg3.us, iPeerPub, iUserPub);
    const verified = toVerified(iUid, iPeerPub, iUserPub);
    onVerified?.(remotePeerId, verified, peer);
    return verified;
  };
  return { run };
};
var clearQueue = (queue, error) => {
  queue.messages.length = 0;
  for (const [, reject] of queue.waiters.splice(0)) reject(error);
};
var clearEntryTimer = (entry) => {
  if ("timer" in entry) resetTimer(entry.timer);
};
var createHandshakeManager = (deps) => {
  const { selfIdP, onPeerHandshake, onHandshakeError, deferResponderReady, sendHandshakeData, sendHandshakeReady, onLocalHandshakePassed, acquireAdmissionSlot, beforeSendHandshakeReady, onActivate, onFailure } = deps;
  const peerStates = /* @__PURE__ */ new Map();
  const getCurrentPending = (id, peer) => {
    const entry = peerStates.get(id);
    if (!entry || entry.phase === "active" || peer && entry.peer !== peer) return;
    return entry;
  };
  const activatePeer = (id, entry) => {
    clearEntryTimer(entry);
    peerStates.set(id, {
      phase: "active",
      peer: entry.peer
    });
    onActivate(id, entry.peer);
  };
  const failPeerHandshake = (id, peer, reason) => {
    const entry = peerStates.get(id);
    if (!entry || entry.peer !== peer) return;
    clearEntryTimer(entry);
    onHandshakeError?.(id, reason);
    onFailure(id, peer, reason);
  };
  const beginPreparingReady = (id, peer, timer, remoteReady) => {
    if (!acquireAdmissionSlot(id, peer)) return;
    const current = getCurrentPending(id, peer);
    if (!current) return;
    const nextRemoteReady = remoteReady || current.phase === "awaiting-remote-ready" || "remoteReady" in current && current.remoteReady;
    peerStates.set(id, {
      phase: "preparing-ready",
      peer,
      timer,
      remoteReady: nextRemoteReady
    });
    const finishReady = (payload) => {
      const preparing = peerStates.get(id);
      if (!preparing || preparing.phase !== "preparing-ready" || preparing.peer !== peer) return;
      const isRemoteReady = preparing.remoteReady;
      if (isRemoteReady) {
        clearEntryTimer(preparing);
        peerStates.set(id, {
          phase: "active",
          peer
        });
      } else peerStates.set(id, {
        phase: "awaiting-peer-ready",
        peer,
        timer: preparing.timer
      });
      sendHandshakeReady(payload || "", id).catch((err) => failPeerHandshake(id, peer, mkErr(`handshake ready send failed: ${toErrorMessage(err, "send failed")}`)));
      if (isRemoteReady) onActivate(id, peer);
    };
    let prep;
    try {
      prep = beforeSendHandshakeReady(id, peer);
    } catch {
      prep = void 0;
    }
    if (prep) {
      prep.then(finishReady, () => finishReady());
      return;
    }
    finishReady();
  };
  const clearPeerInternal = (id, error) => {
    const entry = peerStates.get(id);
    if (!entry) return;
    clearEntryTimer(entry);
    if ("queue" in entry) clearQueue(entry.queue, error);
    peerStates.delete(id);
  };
  return {
    addPeer: (id, peer) => {
      if (peerStates.has(id)) clearPeerInternal(id, handshakeDisconnectErr);
      peerStates.set(id, {
        phase: "added",
        peer,
        queue: {
          messages: [],
          waiters: []
        },
        remoteReady: false
      });
    },
    clearPeer: clearPeerInternal,
    canReceiveFromPeer: (id, receiveWhilePending) => {
      const entry = peerStates.get(id);
      return Boolean(entry && (entry.phase === "active" || receiveWhilePending));
    },
    start: (id, peer) => {
      const existing = peerStates.get(id);
      if (!existing || existing.phase !== "added" || existing.peer !== peer) return;
      const timer = setTimeout(() => failPeerHandshake(id, peer, mkErr(`handshake timed out after ${defaultHandshakeTimeoutMs}ms`)), defaultHandshakeTimeoutMs);
      unrefTimer(timer);
      peerStates.set(id, {
        phase: "running-steps",
        peer,
        timer,
        role: "resolving",
        queue: existing.queue,
        remoteReady: existing.remoteReady
      });
      const sendHandshake = async (data, metadata) => {
        if (peerStates.get(id)?.peer !== peer) throw handshakeDisconnectErr;
        await sendHandshakeData(data, id, metadata);
      };
      const receiveHandshake = () => new Promise((resolve, reject) => {
        const current = peerStates.get(id);
        if (!current || current.peer !== peer || current.phase !== "running-steps") {
          reject(handshakeDisconnectErr);
          return;
        }
        const buffered = current.queue.messages.shift();
        if (buffered) {
          resolve(buffered);
          return;
        }
        current.queue.waiters.push([resolve, reject]);
      });
      selfIdP.then((effectiveSelfId) => {
        const isInitiator = effectiveSelfId < id;
        const current = peerStates.get(id);
        if (current?.phase === "running-steps" && current.peer === peer) peerStates.set(id, {
          ...current,
          role: isInitiator ? "initiator" : "responder"
        });
        return onPeerHandshake(id, sendHandshake, receiveHandshake, isInitiator, peer);
      }).then(() => {
        const current = peerStates.get(id);
        if (!current || current.phase !== "running-steps" || current.peer !== peer) return;
        clearQueue(current.queue, handshakeDisconnectErr);
        if (!onLocalHandshakePassed(id, peer)) return;
        const latest = peerStates.get(id);
        if (!latest || latest.phase !== "running-steps" || latest.peer !== peer) return;
        if (deferResponderReady && latest.role === "responder" && !latest.remoteReady) {
          peerStates.set(id, {
            phase: "awaiting-remote-ready",
            peer,
            timer: latest.timer
          });
          return;
        }
        beginPreparingReady(id, peer, latest.timer, latest.remoteReady);
      }).catch((err) => failPeerHandshake(id, peer, toError(err, "handshake failed")));
    },
    receiveData: (data, id, metadata) => {
      const entry = peerStates.get(id);
      if (!entry || !("queue" in entry)) return;
      const payload = metadata === void 0 ? { data } : {
        data,
        metadata
      };
      const waiter = entry.queue.waiters.shift();
      if (waiter) {
        waiter[0](payload);
        return;
      }
      if (entry.queue.messages.length >= maxBufferedHandshakeMessages) {
        failPeerHandshake(id, entry.peer, mkErr("too many pending handshake messages"));
        return;
      }
      entry.queue.messages.push(payload);
    },
    receiveReady: (id) => {
      const entry = peerStates.get(id);
      if (!entry || entry.phase === "active") return;
      switch (entry.phase) {
        case "added":
        case "running-steps":
        case "preparing-ready":
          peerStates.set(id, {
            ...entry,
            remoteReady: true
          });
          return;
        case "awaiting-remote-ready":
          beginPreparingReady(id, entry.peer, entry.timer, true);
          return;
        case "awaiting-peer-ready":
          activatePeer(id, entry);
          return;
        default:
          unreachable(entry);
      }
    },
    getPeer: (id) => peerStates.get(id)?.peer
  };
};

// ../node_modules/@trystero-p2p/core/dist/media.mjs
var isStreamTracked = (entry) => entry?.phase === "waiting" || entry?.phase === "active";
var toParsedMediaMeta = (value) => {
  if (!isObj(value) || typeof value["k"] !== "string") return null;
  const rawTrackCount = value["t"];
  const hasMetadata = Object.hasOwn(value, "m");
  return {
    key: value["k"],
    streamId: typeof value["s"] === "string" ? value["s"] : void 0,
    expectedTrackCount: typeof rawTrackCount === "number" && Number.isInteger(rawTrackCount) && rawTrackCount >= 0 ? rawTrackCount : void 0,
    hasMetadata,
    metadata: hasMetadata ? value["m"] : void 0
  };
};
var tracksOf = (stream) => stream?.getTracks?.() ?? [];
var streamIdOf = (stream) => typeof stream.id === "string" ? stream.id : void 0;
var waitingForTracks = (expectedCount, currentTracks) => expectedCount !== void 0 && expectedCount > 0 && currentTracks.length < expectedCount;
var bindTargetEvent = (target, event, listener, cleanups) => {
  if (typeof target.addEventListener === "function" && typeof target.removeEventListener === "function") {
    target.addEventListener(event, listener);
    cleanups.push(() => {
      target.removeEventListener?.(event, listener);
    });
  }
};
var makeStreamKeyGetter = () => {
  const localStreamKeys = /* @__PURE__ */ new WeakMap();
  return (stream) => {
    let key = localStreamKeys.get(stream);
    if (!key) {
      key = crypto.randomUUID();
      localStreamKeys.set(stream, key);
    }
    return key;
  };
};
var createMediaIdentityCache = () => {
  const remoteStreamsByKey = /* @__PURE__ */ new Map();
  const remoteStreamsById = /* @__PURE__ */ new Map();
  const remoteStreamKeys = /* @__PURE__ */ new WeakMap();
  return {
    getStreamKey: makeStreamKeyGetter(),
    rememberRemoteStream: (key, stream, streamId) => {
      const previous = remoteStreamKeys.get(stream);
      if (previous !== void 0 && remoteStreamsByKey.get(previous) === stream) remoteStreamsByKey.delete(previous);
      remoteStreamKeys.set(stream, key);
      remoteStreamsByKey.set(key, stream);
      if (streamId) remoteStreamsById.set(streamId, stream);
    },
    getRemoteStream: (key, streamId) => remoteStreamsByKey.get(key) ?? (streamId ? remoteStreamsById.get(streamId) : void 0),
    hasRemoteMedia: () => remoteStreamsByKey.size > 0,
    clearRemote: () => {
      remoteStreamsByKey.clear();
      remoteStreamsById.clear();
    }
  };
};
var findWaitingStream = (peerState, streamId) => {
  for (const [stream, record] of peerState.streams) if (record.phase === "waiting" && (!streamId || stream.id === streamId)) return stream;
};
var countWaitingStreams = (peerState) => {
  let count = 0;
  for (const record of peerState.streams.values()) if (record.phase === "waiting") count++;
  return count;
};
var createMediaManager = ({ iterate, isActive, preparePeer, getPeerUserId, onPeerError, onPeerMediaPinChange }) => {
  const peerRemoteMedia = /* @__PURE__ */ new Map();
  const peerLocalMedia = /* @__PURE__ */ new Map();
  const [subStream, emitStreamEvt, clearStreamEvt] = createEventEmitter("peer stream handler");
  const getLocalStreamKey = makeStreamKeyGetter();
  const localStreamMetas = /* @__PURE__ */ new WeakMap();
  const localStreamRawTracks = /* @__PURE__ */ new WeakMap();
  const globalReplacedTracks = /* @__PURE__ */ new WeakMap();
  let nextLocalSyncGen = 0;
  const ensurePeerRemoteMedia = (id) => {
    let state = peerRemoteMedia.get(id);
    if (!state) {
      state = {
        identityCache: createMediaIdentityCache(),
        metaQueue: [],
        streams: /* @__PURE__ */ new Map()
      };
      peerRemoteMedia.set(id, state);
    }
    return state;
  };
  const ensurePeerLocalMedia = (id) => {
    let state = peerLocalMedia.get(id);
    if (!state) {
      state = { streams: /* @__PURE__ */ new Map() };
      peerLocalMedia.set(id, state);
    }
    return state;
  };
  const hasActiveRemoteMediaForPeer = (id) => {
    const remote = peerRemoteMedia.get(id);
    if (!remote) return false;
    for (const record of remote.streams.values()) if (record.phase === "active") return true;
    return false;
  };
  const hasSyncedLocalMediaForPeer = (id) => Boolean(peerLocalMedia.get(id)?.streams.size);
  const updatePeerPin = (id) => {
    onPeerMediaPinChange?.(id, hasActiveRemoteMediaForPeer(id) || hasSyncedLocalMediaForPeer(id));
  };
  const getMediaPeer = async (id, directPeer) => {
    const mediaPeer = directPeer ?? (preparePeer ? await preparePeer(id) : void 0);
    if (!mediaPeer) throw peerDisconnectedErr;
    return mediaPeer;
  };
  const resolveTrack = (track) => {
    let current = track;
    const seen = /* @__PURE__ */ new Set();
    while (!seen.has(current)) {
      const next = globalReplacedTracks.get(current);
      if (!next) break;
      seen.add(current);
      current = next;
    }
    return current;
  };
  const resolveStreamTracks = (stream) => {
    const rawTracks = tracksOf(stream);
    const prevRaw = localStreamRawTracks.get(stream);
    if (prevRaw) {
      for (const track of rawTracks) if (!prevRaw.has(track)) globalReplacedTracks.delete(track);
    }
    localStreamRawTracks.set(stream, new Set(rawTracks));
    return rawTracks.map(resolveTrack);
  };
  const isRemoteStreamActive = (stream, hadTracks) => {
    if ("active" in stream && stream.active === false) return false;
    const tracks = stream.getTracks?.();
    if (!tracks) return true;
    if (hadTracks && tracks.length === 0) return false;
    return tracks.length === 0 || !tracks.every((t) => t?.readyState === "ended");
  };
  const deactivateRemoteStream = (id, peerState, stream, entry) => {
    if (peerState.streams.get(stream) !== entry) return;
    entry.cleanup();
    peerState.streams.set(stream, {
      phase: "inactive",
      key: entry.key
    });
    updatePeerPin(id);
  };
  const deactivateAllPeerRemoteStreams = (peerState) => {
    for (const [stream, record] of Array.from(peerState.streams.entries())) switch (record.phase) {
      case "waiting":
        record.cleanup();
        peerState.streams.delete(stream);
        break;
      case "active":
        record.cleanup();
        peerState.streams.set(stream, {
          phase: "inactive",
          key: record.key
        });
        break;
      case "inactive":
        break;
      default:
        unreachable(record);
    }
  };
  const toMediaCtx = (id, hasMetadata, metadata) => {
    const userId = getPeerUserId ? getPeerUserId(id) : id;
    return hasMetadata && metadata !== void 0 ? {
      peerId: id,
      userId,
      metadata
    } : {
      peerId: id,
      userId
    };
  };
  const matchQueuedMetaForStream = (peerState, stream) => {
    if (!peerState.metaQueue.length) return null;
    const streamId = streamIdOf(stream);
    const index = streamId ? peerState.metaQueue.findIndex((meta) => !meta.streamId || meta.streamId === streamId) : 0;
    if (index < 0) return null;
    const candidate = peerState.metaQueue[index];
    if (waitingForTracks(candidate.expectedTrackCount, tracksOf(stream))) return null;
    peerState.metaQueue.splice(index, 1);
    return candidate;
  };
  const tryPromoteStreamFromQueuedMeta = (id, stream) => {
    if (!isActive(id)) return false;
    const peerState = peerRemoteMedia.get(id);
    if (!peerState) return false;
    const matched = matchQueuedMetaForStream(peerState, stream);
    if (!matched) return false;
    activateRemoteStream(id, peerState, matched.key, stream, matched.hasMetadata, matched.metadata);
    return true;
  };
  const ensureWaitingStream = (id, peerState, stream) => {
    const existing = peerState.streams.get(stream);
    if (isStreamTracked(existing)) return;
    if (countWaitingStreams(peerState) >= 64) return;
    const cleanups = [];
    bindTargetEvent(stream, "addtrack", () => {
      tryPromoteStreamFromQueuedMeta(id, stream);
    }, cleanups);
    peerState.streams.set(stream, {
      phase: "waiting",
      cleanup: () => {
        while (cleanups.length > 0) cleanups.pop()();
      }
    });
  };
  const activateRemoteStream = (id, peerState, key, stream, hasMetadata, metadata) => {
    if (!isActive(id)) return;
    peerState.identityCache.rememberRemoteStream(key, stream, streamIdOf(stream));
    const prev = peerState.streams.get(stream);
    if (isStreamTracked(prev)) prev.cleanup();
    const curTracks = tracksOf(stream);
    let hadTracks = Boolean(prev?.phase === "active" && prev.hadTracks || curTracks.length > 0);
    if (!isRemoteStreamActive(stream, hadTracks)) {
      peerState.streams.set(stream, {
        phase: "inactive",
        key
      });
      if (prev?.phase === "active") updatePeerPin(id);
      return;
    }
    const metaSig = hasMetadata && metadata !== void 0 ? `m:${toJson(metadata)}` : "";
    const prevEmittedSig = prev?.phase === "active" ? prev.emittedSig : void 0;
    const cleanups = [];
    const observedTracks = /* @__PURE__ */ new Set();
    const cleanup = () => {
      while (cleanups.length > 0) cleanups.pop()();
    };
    let currentEntry = {
      phase: "active",
      key,
      hasMetadata,
      metadata,
      emittedSig: metaSig,
      hadTracks,
      cleanup
    };
    const pruneIfInactive = () => {
      if (!isRemoteStreamActive(stream, hadTracks)) deactivateRemoteStream(id, peerState, stream, currentEntry);
    };
    const observeTrack = (track) => {
      if (!track || observedTracks.has(track)) return;
      observedTracks.add(track);
      if (!hadTracks) {
        hadTracks = true;
        if (peerState.streams.get(stream) === currentEntry) {
          currentEntry = {
            ...currentEntry,
            hadTracks: true
          };
          peerState.streams.set(stream, currentEntry);
        }
      }
      bindTargetEvent(track, "ended", pruneIfInactive, cleanups);
    };
    const onDynamicTrackAdded = () => {
      if (peerState.streams.get(stream) !== currentEntry) return;
      for (const track of tracksOf(stream)) observeTrack(track);
      if (!tryPromoteStreamFromQueuedMeta(id, stream)) pruneIfInactive();
    };
    bindTargetEvent(stream, "removetrack", pruneIfInactive, cleanups);
    bindTargetEvent(stream, "inactive", pruneIfInactive, cleanups);
    bindTargetEvent(stream, "addtrack", onDynamicTrackAdded, cleanups);
    for (const track of curTracks) observeTrack(track);
    currentEntry = {
      ...currentEntry,
      hadTracks
    };
    peerState.streams.set(stream, currentEntry);
    updatePeerPin(id);
    if (prevEmittedSig !== metaSig) emitStreamEvt(stream, toMediaCtx(id, hasMetadata, metadata));
  };
  return {
    addStream: async (stream, options, sendMeta) => {
      const key = getLocalStreamKey(stream);
      const metadata = Object.hasOwn(options, "metadata") ? (localStreamMetas.set(stream, options.metadata), options.metadata) : localStreamMetas.get(stream);
      const initialEffectiveTracks = resolveStreamTracks(stream);
      await all(iterate(options.target, async (id, directPeer) => {
        const opGen = ++nextLocalSyncGen;
        const peerLocal = ensurePeerLocalMedia(id);
        const prevEntry = peerLocal.streams.get(stream);
        peerLocal.streams.set(stream, prevEntry?.phase === "synced" ? {
          phase: "synced",
          syncGen: opGen,
          appliedTracks: prevEntry.appliedTracks
        } : {
          phase: "syncing-initial",
          syncGen: opGen
        });
        updatePeerPin(id);
        const rollbackInitialIfCurrent = () => {
          const curLocal = peerLocalMedia.get(id);
          const cur = curLocal?.streams.get(stream);
          if (cur?.syncGen === opGen && cur.phase === "syncing-initial") {
            curLocal.streams.delete(stream);
            if (!curLocal.streams.size) peerLocalMedia.delete(id);
            updatePeerPin(id);
          }
        };
        let mediaPeer;
        try {
          mediaPeer = await getMediaPeer(id, directPeer);
        } catch (err) {
          rollbackInitialIfCurrent();
          throw err;
        }
        if (peerLocalMedia.get(id)?.streams.get(stream)?.syncGen !== opGen) return;
        try {
          await sendMeta({
            k: key,
            s: stream.id,
            ...initialEffectiveTracks.length > 0 ? { t: initialEffectiveTracks.length } : {},
            ...metadata === void 0 ? {} : { m: metadata }
          }, { target: id });
        } catch (err) {
          rollbackInitialIfCurrent();
          throw err;
        }
        const current = peerLocalMedia.get(id)?.streams.get(stream);
        if (!current || current.syncGen !== opGen) return;
        const latestRawTracks = tracksOf(stream);
        const latestEffectiveTracks = latestRawTracks.map(resolveTrack);
        switch (current.phase) {
          case "syncing-initial":
            peerLocalMedia.get(id)?.streams.set(stream, {
              phase: "synced",
              syncGen: opGen,
              appliedTracks: new Set(latestEffectiveTracks)
            });
            if (latestEffectiveTracks.length !== latestRawTracks.length || latestEffectiveTracks.some((track, index) => track !== latestRawTracks[index])) latestEffectiveTracks.forEach((track) => mediaPeer.addTrack(track, stream));
            else mediaPeer.addStream(stream);
            return;
          case "synced": {
            const nextSet = new Set(latestEffectiveTracks);
            for (const prevTrack of current.appliedTracks.difference(nextSet)) {
              mediaPeer.removeTrack(prevTrack, stream);
              current.appliedTracks.delete(prevTrack);
            }
            for (const nextTrack of nextSet.difference(current.appliedTracks)) {
              mediaPeer.addTrack(nextTrack, stream);
              current.appliedTracks.add(nextTrack);
            }
            return;
          }
          default:
            unreachable(current);
        }
      }));
    },
    removeStream: (stream, target) => {
      if (!target) {
        localStreamMetas.delete(stream);
        localStreamRawTracks.delete(stream);
      }
      iterate(target, (id, directPeer) => {
        const peerLocal = peerLocalMedia.get(id);
        const prevEntry = peerLocal?.streams.get(stream);
        if (peerLocal) {
          peerLocal.streams.delete(stream);
          if (!peerLocal.streams.size) peerLocalMedia.delete(id);
        }
        updatePeerPin(id);
        if (!directPeer || prevEntry?.phase === "syncing-initial") return;
        directPeer.removeStream(stream);
        if (prevEntry?.phase === "synced") for (const track of prevEntry.appliedTracks.difference(new Set(tracksOf(stream)))) directPeer.removeTrack(track, stream);
      });
    },
    replaceTrack: async (oldTrack, newTrack, target) => {
      globalReplacedTracks.set(oldTrack, newTrack);
      globalReplacedTracks.delete(newTrack);
      await all(iterate(target, async (id, directPeer) => {
        const peerLocal = peerLocalMedia.get(id);
        let hasMatchingStream = false;
        if (peerLocal) {
          for (const [stream, streamEntry] of peerLocal.streams.entries()) if (streamEntry.phase === "synced" && streamEntry.appliedTracks.has(oldTrack)) {
            streamEntry.appliedTracks.delete(oldTrack);
            streamEntry.appliedTracks.add(newTrack);
            hasMatchingStream = true;
          } else if (streamEntry.phase === "syncing-initial" && tracksOf(stream).some((raw) => raw === oldTrack || resolveTrack(raw) === newTrack)) hasMatchingStream = true;
        }
        if (!hasMatchingStream && !directPeer) return;
        await (await getMediaPeer(id, directPeer)).replaceTrack(oldTrack, newTrack);
      }));
    },
    receiveStreamMeta: (meta, id) => {
      if (!isActive(id)) return;
      const parsed = toParsedMediaMeta(meta);
      if (!parsed) return;
      const peerState = ensurePeerRemoteMedia(id);
      const waitingStream = findWaitingStream(peerState, parsed.streamId);
      const candidateStream = waitingStream ?? peerState.identityCache.getRemoteStream(parsed.key, parsed.streamId);
      const candidateTracks = tracksOf(candidateStream);
      if (candidateStream && (waitingStream !== void 0 || candidateTracks.length > 0) && !waitingForTracks(parsed.expectedTrackCount, candidateTracks)) {
        const staleMetaIdx = peerState.metaQueue.findIndex((item) => item.key === parsed.key);
        if (staleMetaIdx >= 0) peerState.metaQueue.splice(staleMetaIdx, 1);
        activateRemoteStream(id, peerState, parsed.key, candidateStream, parsed.hasMetadata, parsed.metadata);
        return;
      }
      if (candidateStream && waitingForTracks(parsed.expectedTrackCount, candidateTracks)) ensureWaitingStream(id, peerState, candidateStream);
      const existingIdx = peerState.metaQueue.findIndex((item) => item.key === parsed.key);
      if (existingIdx >= 0) {
        peerState.metaQueue[existingIdx] = parsed;
        return;
      }
      if (peerState.metaQueue.length >= 64) {
        warn("too many pending stream metadata messages");
        onPeerError(id, mkErr("too many pending media metadata messages"));
        return;
      }
      peerState.metaQueue.push(parsed);
    },
    receiveRemoteStream: (id, stream) => {
      if (!isActive(id)) return;
      const peerState = ensurePeerRemoteMedia(id);
      const matched = matchQueuedMetaForStream(peerState, stream);
      if (matched) {
        activateRemoteStream(id, peerState, matched.key, stream, matched.hasMetadata, matched.metadata);
        return;
      }
      ensureWaitingStream(id, peerState, stream);
    },
    clearPeer: (id) => {
      const remote = peerRemoteMedia.get(id);
      if (remote) {
        deactivateAllPeerRemoteStreams(remote);
        peerRemoteMedia.delete(id);
      }
      peerLocalMedia.delete(id);
      onPeerMediaPinChange?.(id, false);
    },
    clearListeners: () => {
      clearStreamEvt();
      for (const [id, peerState] of peerRemoteMedia) {
        deactivateAllPeerRemoteStreams(peerState);
        updatePeerPin(id);
      }
    },
    onPeerStream: (handler, options) => subStream(handler, options, () => {
      const items = [];
      for (const [id, peerState] of peerRemoteMedia) {
        if (!isActive(id)) {
          deactivateAllPeerRemoteStreams(peerState);
          updatePeerPin(id);
          continue;
        }
        for (const [stream, record] of Array.from(peerState.streams.entries())) {
          if (record.phase !== "active") continue;
          if (!isRemoteStreamActive(stream, record.hadTracks)) {
            deactivateRemoteStream(id, peerState, stream, record);
            continue;
          }
          items.push([stream, toMediaCtx(id, record.hasMetadata, record.metadata)]);
        }
      }
      return items;
    })
  };
};

// ../node_modules/@trystero-p2p/core/dist/state.mjs
var defaultMaxStateBytes = 16384;
var maxAllowedStateBytes = 65536;
var maxUserStateBytesPerUser = 65536;
var minSlotBroadcastIntervalMs = 40;
var maxLiveRecordsPerSec = 60;
var maxLiveRecordBurst = 120;
var maxSyncRecordsPerBatch = 1024;
var maxPullPages = 16;
var maxSyncChunkBytes = 184320;
var maxHandshakeStateBytes = 61440;
var handshakeStateDeadlineMs = 400;
var offlineStagingTtlMs = 5e3;
var maxFlushRetries = 8;
var tombstoneBytes = 32;
var allowedRecordKeys = /* @__PURE__ */ new Set([
  "v",
  "k",
  "appId",
  "roomId",
  "ns",
  "hlc",
  "peerId",
  "userId",
  "pub",
  "val",
  "del",
  "cert",
  "sig"
]);
var stateRecordPayload = (record, canonVal) => canonTag("state", [
  record.v,
  record.k,
  record.appId,
  record.roomId,
  record.ns,
  record.hlc,
  record.peerId,
  record.userId,
  record.pub,
  record.del === true ? null : canonVal ?? canonicalizeJson(record.val),
  record.del === true ? 1 : 0,
  record.cert?.sig ?? ""
]);
var validateAndMeasureRecord = (raw, maxBytes = Number.POSITIVE_INFINITY) => {
  if (!isObj(raw) || keys(raw).some((k) => !allowedRecordKeys.has(k))) return null;
  if (raw["v"] !== 1 || raw["k"] !== "s" && raw["k"] !== "u" || !isStr(raw["appId"]) || !isStr(raw["roomId"]) || !isStr(raw["ns"]) || raw["ns"].length > 256 || !isValidHlc(raw["hlc"]) || !isValidSignalPeerId(raw["peerId"]) || !isValidUserId(raw["userId"]) || typeof raw["pub"] !== "string" || !compactPubToJwk(raw["pub"]) || !isValidSig(raw["sig"]) || raw["cert"] !== void 0 && !validateRoleCertificateShape(raw["cert"])) return null;
  if (raw["del"] !== void 0) return raw["del"] === true && raw["k"] === "u" && raw["val"] === void 0 ? {
    rec: raw,
    bytes: tombstoneBytes,
    canonVal: void 0
  } : null;
  if (!("val" in raw) || raw["val"] === void 0) return null;
  const measured = canonicalizeAndMeasureJson(raw["val"], maxBytes);
  return Array.isArray(measured) ? {
    rec: raw,
    bytes: measured[1],
    canonVal: measured[0]
  } : null;
};
var signStateRecord = async (signer, pubJwk, params, canonVal) => {
  const hlc = typeof params.hlc === "number" ? [params.hlc, 0] : params.hlc ?? [Date.now(), 0];
  const base = {
    v: 1,
    appId: params.appId,
    roomId: params.roomId,
    ns: params.ns,
    hlc,
    peerId: params.peerId,
    userId: params.userId,
    pub: jwkToCompactPub(pubJwk),
    ...params.cert ? { cert: params.cert } : {}
  };
  const unsigned = params.del === true ? {
    ...base,
    k: "u",
    del: true
  } : {
    ...base,
    k: params.kind ?? "s",
    val: params.val
  };
  const sig = await signWith(signer, stateRecordPayload(unsigned, canonVal));
  return {
    ...unsigned,
    sig
  };
};
var compareStateRecords = (a, b) => compareHlc(a.hlc, b.hlc) || cmpStr(a.userId, b.userId) || cmpStr(a.peerId, b.peerId) || cmpStr(a.sig, b.sig);
var maxHlc = (a, b) => compareHlc(a, b) >= 0 ? a : b;
var toWireRecord = (rec, includePub) => ({
  v: rec.v,
  k: rec.k,
  ns: rec.ns,
  hlc: rec.hlc,
  peerId: rec.peerId,
  userId: rec.userId,
  ...includePub ? { pub: rec.pub } : {},
  ...rec.del === true ? { del: true } : { val: rec.val },
  ...rec.cert !== void 0 ? { cert: rec.cert } : {},
  sig: rec.sig
});
var fromWireRecord = (raw, appId, roomId, pubMap) => {
  if (!isObj(raw) || "appId" in raw || "roomId" in raw) return null;
  const uid = raw["userId"];
  const pub = raw["pub"] === void 0 && isStr(uid) ? pubMap?.[uid] : raw["pub"];
  return {
    ...raw,
    appId,
    roomId,
    pub
  };
};
var validateSlotArgs = (ns, initialValue, maxBytes, rolesOpt, rolesLoaded, defaultClosed, fnName, roleLabel) => {
  if (!isStr(ns) || ns.length > 256) throw mkErr(`${fnName} requires a non-empty namespace string`);
  const measuredInit = canonicalizeAndMeasureJson(initialValue === void 0 ? null : initialValue);
  if (!Array.isArray(measuredInit)) throw mkErr(`state "${ns}" initialValue must be valid JSON`);
  const initVal = fromJson(measuredInit[0]);
  if (maxBytes !== void 0 && (!isPosSafeInt(maxBytes) || maxBytes > maxAllowedStateBytes)) throw mkErr(`state "${ns}" maxBytes must be a positive integer <= ${maxAllowedStateBytes}`);
  if (rolesOpt !== void 0 && !rolesLoaded) throw requiresRolesErr(roleLabel);
  let reqRoles = null;
  if (rolesLoaded) {
    if (rolesOpt === void 0) reqRoles = defaultClosed ? ["admin"] : null;
    else {
      const raw = [rolesOpt].flat();
      if (!raw.includes("*")) {
        const list = raw.filter(Boolean);
        if (!list.length) throw mkErr(`${roleLabel} roles must not be empty; use "*" for open`);
        reqRoles = list;
      }
    }
  }
  return [
    initVal,
    maxBytes ?? defaultMaxStateBytes,
    reqRoles
  ];
};
var getLiveEntry = (slot, key) => {
  const entry = slot.entries.get(key);
  return entry && !entry.rec.del ? entry : void 0;
};
var estimateWireRecordBytes = (wire) => encodeBytes(toJson(wire)).byteLength + 120;
var sig8 = (rec) => rec.sig.slice(0, 8);
var quotaErr = (ns) => mkErr(`state "${ns}" exceeds user quota`);
var createStateManager = ({ appId, getRoomId, getSelfId, getLocalUserId, ensureReady, hasRolesPlugin, getRolesProvider, getScaleProvider, isPeerActive, isPeerPendingHandshake, isDirectPeer, getDirectPeerIds, isUserOnline, getKnownPeerUserId, isPeerBanned, getPeerRoles, makeInternalAction, onInvalidRecord }) => {
  const slots = /* @__PURE__ */ new Map();
  const liveRateLimiter = createTokenBucketLimiter(maxLiveRecordsPerSec, maxLiveRecordBurst, 512);
  const [hitSyncQuota] = createWindowCounter(512, 96);
  const [hitFwdSyncQuota] = createWindowCounter(512, 96);
  const stagedHandshake = /* @__PURE__ */ new Map();
  const sentHandshakeSigs = /* @__PURE__ */ new Map();
  const pendingOfflineUserRecs = createBoundedCache(128);
  const onlineEpoch = /* @__PURE__ */ new Map();
  const activeOnlineUsers = /* @__PURE__ */ new Set();
  const pendingJoinWaiters = /* @__PURE__ */ new Map();
  const clock = createMonotonicClock();
  let destroyed = false;
  const isDestroyed = () => destroyed;
  const isPeerLiveOrPending = (peerId) => isPeerActive(peerId) || Boolean(isPeerPendingHandshake?.(peerId));
  const getOnlineEpoch = (uid) => onlineEpoch.get(uid) ?? 0;
  const bumpOnlineEpoch = (uid) => {
    if (!uid) return;
    const next = getOnlineEpoch(uid) + 1;
    if (!onlineEpoch.has(uid) && onlineEpoch.size >= 4096) {
      for (const k of onlineEpoch.keys()) if (!activeOnlineUsers.has(k) && !isUserOnline(k)) {
        onlineEpoch.delete(k);
        break;
      }
    }
    onlineEpoch.set(uid, next);
  };
  const setUserPresence = (userId, online) => {
    if (isDestroyed() || !userId) return;
    if (online) {
      if (!activeOnlineUsers.has(userId)) {
        activeOnlineUsers.add(userId);
        bumpOnlineEpoch(userId);
      }
    } else if (activeOnlineUsers.delete(userId)) bumpOnlineEpoch(userId);
  };
  const setSlotOptimistic = (slot, next) => {
    slot.optimistic = next;
    slot.snapshot = null;
  };
  const clearSlotOptimistic = (slot) => {
    if (slot.optimistic !== null) {
      slot.optimistic = null;
      slot.snapshot = null;
    }
  };
  const enqueuePendingOp = (slot, fields) => {
    const { promise, resolve, reject } = Promise.withResolvers();
    slot.ops.push({
      ...fields,
      promise,
      resolve,
      reject
    });
    flushSlot(slot);
    return promise;
  };
  const isScaleActive = () => Boolean(getScaleProvider?.());
  const resolvePendingJoin = (peerId, ok) => {
    const waiter = pendingJoinWaiters.get(peerId);
    if (waiter) {
      pendingJoinWaiters.delete(peerId);
      waiter.resolve(ok);
    }
  };
  const waitPeerReady = (peerId) => {
    if (!isPeerPendingHandshake?.(peerId)) return isPeerActive(peerId) ? null : false;
    let waiter = pendingJoinWaiters.get(peerId);
    if (!waiter) {
      const { promise, resolve } = Promise.withResolvers();
      waiter = {
        promise,
        resolve,
        count: 0
      };
      pendingJoinWaiters.set(peerId, waiter);
    }
    if (waiter.count >= 8) return false;
    waiter.count++;
    return waiter.promise;
  };
  const readyRoomForPeer = async (peerId, waitP) => {
    if (waitP && !await waitP) return null;
    let roomId;
    try {
      ({ roomId } = await ensureReady());
    } catch {
      return null;
    }
    return isDestroyed() || !isPeerActive(peerId) || isPeerBanned(peerId) ? null : roomId;
  };
  const withinUserQuota = (uid, target, nextBytes) => {
    let count = 0;
    let bytes = nextBytes;
    for (const slot of slots.values()) {
      if (slot.kind !== "u" || slot === target) continue;
      if (slot.optimistic && uid === getLocalUserId()) {
        count++;
        bytes += slot.optimistic.bytes;
        continue;
      }
      const entry = uid ? slot.entries.get(uid) : void 0;
      if (entry) {
        count++;
        bytes += entry.bytes;
      }
    }
    return count < 32 && bytes <= maxUserStateBytesPerUser;
  };
  const mkCtxBase = (prev, peerId, userId, roles2, timestamp) => ({
    prev,
    peerId,
    userId,
    roles: [...roles2],
    timestamp
  });
  const toSharedCtx = (rec, prev, roles2) => mkCtxBase(prev, rec.peerId, rec.userId, roles2, rec.hlc[0]);
  const toUserCtx = (rec, prev, roles2, removed, ts = rec.hlc[0], online = isUserOnline(rec.userId)) => {
    const localUid = getLocalUserId();
    return {
      ...mkCtxBase(prev, rec.peerId, rec.userId, roles2, ts),
      self: Boolean(localUid && rec.userId === localUid),
      online,
      removed
    };
  };
  const isRecordAuthorizedNow = (rec, reqRoles) => {
    if (isPeerBanned(rec.userId)) return false;
    if (!reqRoles) return true;
    const rp2 = getRolesProvider();
    if (!rp2) return false;
    const active = rp2.getPeerRoles(rec.userId);
    if (rec.cert) return reqRoles.some((r) => rec.cert.roles.includes(r) && active.includes(r));
    return reqRoles.some((r) => active.includes(r));
  };
  const evictEntry = (slot, key, entry, now2, roles2) => {
    slot.entries.delete(key);
    slot.snapshot = null;
    if (slot.kind === "s") slot.emit(slot.initialValue, mkCtxBase(entry.value, getSelfId(), entry.rec.userId, roles2, now2));
    else if (!entry.rec.del) slot.emit(void 0, toUserCtx(entry.rec, entry.value, roles2, true, now2, false));
  };
  const stateAction = makeInternalAction ? makeInternalAction("state", {
    receiveWhilePending: true,
    maxPayloadBytes: 262144
  }) : null;
  const sendState = (msg, targets) => {
    if (stateAction) stateAction.send(msg, targets === void 0 ? void 0 : { target: targets }).catch(noOp2);
  };
  const broadcastLiveRecord = (rec) => {
    sendState({
      t: "rec",
      r: toWireRecord(rec, true)
    });
  };
  const verifyParsedRecord = async ({ rec, bytes, canonVal }, reqRoles, fromPeerId) => {
    const roomId = getRoomId();
    if (rec.appId !== appId || rec.roomId !== roomId || rec.cert && rec.cert.subUserId !== rec.userId) return "invalid";
    const signer = await getVerifiedPubKeyRecord(rec.pub);
    if (!signer || signer.userId !== rec.userId) return "invalid";
    if (!await verifySig(rec.pub, stateRecordPayload(rec, canonVal), rec.sig)) return "invalid";
    const now2 = Date.now();
    const existingWall = slots.get(`${rec.k}:${rec.ns}`)?.entries.get(rec.k === "s" ? "" : rec.userId)?.rec.hlc[0] ?? 0;
    const maxFutureWall = Math.min(now2 + defaultMaxClockSkewMs, Math.max(now2 + stateMaxFutureSkewMs, rec.cert ? rec.cert.iat + stateMaxFutureSkewMs : 0, existingWall));
    if (rec.hlc[0] > maxFutureWall || rec.cert && rec.hlc[0] < rec.cert.iat) return "drop";
    if (isPeerBanned(rec.userId)) return "drop";
    const rp2 = getRolesProvider();
    if (rp2) {
      const roleRes = await rp2.verifyStateRecordRoles(rec, reqRoles, fromPeerId);
      if (!roleRes.valid) return "drop";
      clock.observe(rec.hlc[0]);
      return {
        rec,
        roles: roleRes.roles,
        bytes
      };
    }
    if (reqRoles && reqRoles.length > 0) return "drop";
    clock.observe(rec.hlc[0]);
    return {
      rec,
      roles: [],
      bytes
    };
  };
  const stageOfflineUserRecord = (slot, rec, roles2, bytes) => {
    if (bytes > slot.maxBytes) return;
    const now2 = Date.now();
    let byNs = pendingOfflineUserRecs.get(rec.userId);
    if (!byNs) {
      byNs = /* @__PURE__ */ new Map();
      pendingOfflineUserRecs.set(rec.userId, byNs);
    } else if (!byNs.has(slot.namespace) && byNs.size >= 32) return;
    const prev = byNs.get(slot.namespace);
    if (prev && now2 - prev.seenAt < offlineStagingTtlMs && compareStateRecords(rec, prev.rec) <= 0) return;
    let totalBytes = bytes;
    for (const [ns, entry] of byNs) if (ns !== slot.namespace) totalBytes += entry.bytes;
    if (totalBytes > maxUserStateBytesPerUser) return;
    byNs.set(slot.namespace, {
      slot,
      rec,
      roles: [...roles2],
      bytes,
      seenAt: now2
    });
  };
  const commitEntry = (slot, rec, roles2, bytes, skipValidate = false, allowStageOffline = false, silentCommit = false) => {
    if (isDestroyed()) return null;
    const key = slot.kind === "s" ? "" : rec.userId;
    if (slot.kind === "u" && !isUserOnline(key)) {
      if (allowStageOffline) stageOfflineUserRecord(slot, rec, roles2, bytes);
      return null;
    }
    const curRaw = slot.entries.get(key);
    if (curRaw && compareStateRecords(rec, curRaw.rec) <= 0) return null;
    const curLive = curRaw && !curRaw.rec.del ? curRaw : void 0;
    const prevVal = curLive ? curLive.value : slot.initialValue;
    const isLocalTarget = slot.kind === "s" || getLocalUserId() !== "" && rec.userId === getLocalUserId();
    const suppressForPendingOptimistic = !skipValidate && isLocalTarget && slot.optimistic !== null && (slot.ops.length > 0 || slot.flushState.phase === "stepping" && compareHlc(rec.hlc, slot.flushState.signingHlc ?? [slot.optimistic.timestamp, 0]) <= 0) && rec.hlc[0] <= Date.now() + 1e4;
    if (rec.del) {
      if (slot.kind !== "u" || !withinUserQuota(key, slot, bytes)) return null;
      const next2 = {
        rec,
        value: slot.initialValue,
        prev: prevVal,
        roles: [...roles2],
        bytes
      };
      slot.entries.set(key, next2);
      if (suppressForPendingOptimistic) {
        slot.optimistic.prev = slot.initialValue;
        return next2;
      }
      if (!skipValidate && isLocalTarget) clearSlotOptimistic(slot);
      slot.snapshot = null;
      if (!silentCommit && curLive) slot.emit(void 0, toUserCtx(rec, prevVal, roles2, true));
      return next2;
    }
    if (bytes > slot.maxBytes || slot.kind === "u" && !withinUserQuota(key, slot, bytes)) return null;
    const nextVal = rec.val;
    const next = {
      rec,
      value: nextVal,
      prev: prevVal,
      roles: [...roles2],
      bytes
    };
    if (slot.kind === "s") {
      const emitPrev2 = !skipValidate && slot.optimistic !== null && !suppressForPendingOptimistic ? slot.optimistic.value : prevVal;
      const ctx2 = toSharedCtx(rec, prevVal, roles2);
      if (!skipValidate && slot.validate) {
        let valid = false;
        try {
          valid = slot.validate(nextVal, ctx2);
        } catch {
          valid = false;
        }
        if (!valid) return null;
      }
      slot.entries.set(key, next);
      if (suppressForPendingOptimistic) {
        slot.optimistic.prev = nextVal;
        return next;
      }
      if (!skipValidate) clearSlotOptimistic(slot);
      slot.snapshot = null;
      if (!silentCommit) slot.emit(nextVal, emitPrev2 === prevVal ? ctx2 : toSharedCtx(rec, emitPrev2, roles2));
      return next;
    }
    const emitPrev = !skipValidate && isLocalTarget && slot.optimistic !== null && !suppressForPendingOptimistic ? slot.optimistic.value : prevVal;
    const ctx = toUserCtx(rec, prevVal, roles2, false);
    if (!skipValidate && slot.validate) {
      let valid = false;
      try {
        valid = slot.validate(nextVal, ctx);
      } catch {
        valid = false;
      }
      if (!valid) return null;
    }
    slot.entries.set(key, next);
    if (suppressForPendingOptimistic) {
      slot.optimistic.prev = nextVal;
      return next;
    }
    if (!skipValidate && isLocalTarget) clearSlotOptimistic(slot);
    slot.snapshot = null;
    if (!silentCommit) slot.emit(nextVal, emitPrev === prevVal ? ctx : toUserCtx(rec, emitPrev, roles2, false));
    return next;
  };
  const captureUserIngress = (uid) => ({
    startedOnline: isUserOnline(uid),
    startEpoch: getOnlineEpoch(uid)
  });
  const applyIncoming = async (rawRec, fromPeerId, allowStageOffline = false, ingressSnapshot) => {
    if (isDestroyed()) return null;
    const parsed = validateAndMeasureRecord(rawRec, maxAllowedStateBytes);
    if (!parsed) {
      onInvalidRecord?.(fromPeerId);
      return null;
    }
    if (isPeerBanned(parsed.rec.userId)) return null;
    const slot = slots.get(`${parsed.rec.k}:${parsed.rec.ns}`);
    if (!slot) return null;
    if (!parsed.rec.del && parsed.bytes > slot.maxBytes) return null;
    const entryKey = slot.kind === "s" ? "" : parsed.rec.userId;
    const { startedOnline, startEpoch } = slot.kind === "u" ? ingressSnapshot ?? captureUserIngress(entryKey) : {
      startedOnline: true,
      startEpoch: 0
    };
    if (slot.kind === "s" || startedOnline) {
      const curRaw = slot.entries.get(entryKey);
      if (curRaw && compareStateRecords(parsed.rec, curRaw.rec) <= 0) return null;
      if (!withinUserQuota(entryKey, slot, parsed.bytes) && slot.kind === "u") return null;
    }
    const verified = await verifyParsedRecord(parsed, slot.requiredRoles, fromPeerId);
    if (isDestroyed()) return null;
    if (verified === "invalid") {
      onInvalidRecord?.(fromPeerId);
      return null;
    }
    if (verified === "drop" || isPeerBanned(verified.rec.userId)) return null;
    if (slot.kind === "u") {
      const curEpoch = getOnlineEpoch(entryKey);
      if (startedOnline) {
        if (curEpoch !== startEpoch) return null;
      } else {
        const joinedOnceWithoutLeaving = isUserOnline(entryKey) && curEpoch === startEpoch + 1;
        if (curEpoch !== startEpoch && !joinedOnceWithoutLeaving) return null;
      }
    }
    return commitEntry(slot, verified.rec, verified.roles, verified.bytes, false, allowStageOffline && !startedOnline && getOnlineEpoch(entryKey) === startEpoch);
  };
  const getAuthorizedEntriesSorted = () => {
    const list = [];
    for (const slot of slots.values()) for (const [entryKey, entry] of slot.entries) {
      if (slot.kind === "u" && !isUserOnline(entryKey)) continue;
      if (isRecordAuthorizedNow(entry.rec, slot.requiredRoles)) list.push([slot.kind === "s" ? `s:${slot.namespace}` : `u:${slot.namespace}\0${entryKey}`, entry]);
    }
    list.sort((a, b) => cmpStr(a[0], b[0]));
    return list;
  };
  const buildDigestMap = (cursor) => {
    const digest = {};
    let count = 0;
    for (const [dKey, entry] of getAuthorizedEntriesSorted()) {
      if (cursor !== void 0 && cmpStr(dKey, cursor) <= 0) continue;
      if (count >= maxSyncRecordsPerBatch) break;
      digest[dKey] = [entry.rec.hlc, sig8(entry.rec)];
      count++;
    }
    return digest;
  };
  const sendSyncBatches = (peerId, records, nextCursor, forwarded = false) => {
    if (!stateAction || isDestroyed() || !isPeerActive(peerId)) return;
    const sendSyncMsg = (p, r, includeCursor) => sendState({
      t: "sync",
      p,
      r,
      ...includeCursor && nextCursor ? { n: nextCursor } : {},
      ...forwarded ? { f: 1 } : {}
    }, peerId);
    if (!records.length) {
      if (!forwarded) sendSyncMsg({}, [], true);
      return;
    }
    const chunks = [];
    let curP = {};
    let curR = [];
    let curBytes = 0;
    for (const rec of records) {
      const wire = toWireRecord(rec, false);
      const est = estimateWireRecordBytes(wire);
      if (curR.length > 0 && curBytes + est > maxSyncChunkBytes) {
        chunks.push([curP, curR]);
        curP = {};
        curR = [];
        curBytes = 0;
      }
      curP[rec.userId] = rec.pub;
      curR.push(wire);
      curBytes += est;
    }
    if (curR.length > 0) chunks.push([curP, curR]);
    chunks.forEach(([p, r], i) => {
      sendSyncMsg(p, r, i === chunks.length - 1);
    });
  };
  const forwardAppliedToDirectOthers = (records, excludePeerId) => {
    if (!stateAction || !records.length || !isScaleActive()) return;
    for (const pid of getDirectPeerIds()) if (pid !== excludePeerId && !isPeerBanned(pid)) sendSyncBatches(pid, records, void 0, true);
  };
  const isDirectSendable = (peerId) => isDirectPeer(peerId) && !isPeerBanned(peerId);
  const antiEntropy = createAntiEntropySync({
    maxPages: maxPullPages,
    canSync: () => Boolean(stateAction) && slots.size > 0,
    getDirectPeers: getDirectPeerIds,
    isPeerSendable: isDirectSendable,
    sendPull: async (peerId, cursor) => {
      if (!stateAction || isDestroyed() || !isDirectSendable(peerId)) return;
      const msg = {
        t: "pull",
        d: buildDigestMap(cursor),
        ...cursor !== void 0 ? { c: cursor } : {}
      };
      await stateAction.send(msg, { target: peerId });
    }
  });
  if (stateAction) {
    const runWhenReady = (peerId, fn2) => {
      const waitP = waitPeerReady(peerId);
      if (waitP === false) return;
      readyRoomForPeer(peerId, waitP).then((rid) => rid !== null ? fn2(rid) : void 0).catch(noOp2);
    };
    stateAction.onMessage((raw, { peerId: fromPeerId }) => {
      if (isDestroyed() || isPeerBanned(fromPeerId) || !isObj(raw)) return;
      const msg = raw;
      if (msg.t === "rec") {
        if (!liveRateLimiter.consume(fromPeerId)) return;
        const rawUid = isObj(msg.r) && isStr(msg.r["userId"]) ? msg.r["userId"] : void 0;
        const ingress = rawUid ? captureUserIngress(rawUid) : void 0;
        runWhenReady(fromPeerId, async (roomId) => {
          const rec = fromWireRecord(msg.r, appId, roomId);
          if (!rec) {
            onInvalidRecord?.(fromPeerId);
            return;
          }
          if (isDirectPeer(fromPeerId) && rec.peerId === fromPeerId) {
            const knownUid = getKnownPeerUserId(fromPeerId);
            if (knownUid && knownUid !== rec.userId) {
              onInvalidRecord?.(fromPeerId);
              return;
            }
          }
          await applyIncoming(rec, fromPeerId, true, ingress);
        });
        return;
      }
      if (msg.t === "pull") {
        if (hitSyncQuota(fromPeerId) || !isObj(msg.d)) return;
        if (!isValidSyncCursor(msg.c)) {
          onInvalidRecord?.(fromPeerId);
          return;
        }
        const dEntries = entries(msg.d);
        if (dEntries.length > maxSyncRecordsPerBatch) {
          onInvalidRecord?.(fromPeerId);
          return;
        }
        const remoteDigest = /* @__PURE__ */ new Map();
        for (const [k, v] of dEntries) {
          if (!Array.isArray(v) || v.length !== 2 || !isValidHlc(v[0]) || typeof v[1] !== "string" || v[1].length > 16) {
            onInvalidRecord?.(fromPeerId);
            return;
          }
          remoteDigest.set(k, [v[0], v[1]]);
        }
        const cursor = msg.c;
        runWhenReady(fromPeerId, () => {
          const afterCursor = getAuthorizedEntriesSorted().filter(([k]) => cursor === void 0 || cmpStr(k, cursor) > 0);
          const page = afterCursor.slice(0, maxSyncRecordsPerBatch);
          const nextCursor = afterCursor.length > maxSyncRecordsPerBatch ? page[page.length - 1][0] : void 0;
          const isNewerDigest = (hA2, sA2, hB, sB) => {
            const cmp = compareHlc(hA2, hB);
            return cmp > 0 || cmp === 0 && sA2 !== sB;
          };
          const toSend = [];
          for (const [k, entry] of page) {
            const localRec = entry.rec;
            const rem = remoteDigest.get(k);
            if (!rem || isNewerDigest(localRec.hlc, sig8(localRec), rem[0], rem[1])) toSend.push(localRec);
          }
          sendSyncBatches(fromPeerId, toSend, nextCursor);
          if (cursor === void 0 && !antiEntropy.isPullInFlight(fromPeerId)) for (const [k, rem] of remoteDigest) {
            let slot;
            let entryKey = "";
            if (k.startsWith("s:")) {
              const candidate = slots.get(k);
              if (candidate?.kind === "s") slot = candidate;
            } else if (k.startsWith("u:")) {
              const sep = k.indexOf("\0");
              if (sep > 2) {
                const uid = k.slice(sep + 1);
                const candidate = slots.get(k.slice(0, sep));
                if (candidate?.kind === "u" && isUserOnline(uid)) {
                  slot = candidate;
                  entryKey = uid;
                }
              }
            }
            if (!slot) continue;
            const localEntry = slot.entries.get(entryKey);
            const validLocal = localEntry && isRecordAuthorizedNow(localEntry.rec, slot.requiredRoles) ? localEntry.rec : void 0;
            if (!validLocal || isNewerDigest(rem[0], rem[1], validLocal.hlc, sig8(validLocal))) {
              antiEntropy.pullPeer(fromPeerId, true);
              break;
            }
          }
        });
        return;
      }
      if (msg.t === "sync") {
        if (msg.f && !isScaleActive() || (msg.f ? hitFwdSyncQuota : hitSyncQuota)(fromPeerId) || !isObj(msg.p) || !Array.isArray(msg.r)) return;
        if (msg.r.length > maxSyncRecordsPerBatch || !isValidSyncCursor(msg.n)) {
          onInvalidRecord?.(fromPeerId);
          return;
        }
        if (!msg.f) antiEntropy.onSyncPage(fromPeerId, msg.n);
        const pubMap = msg.p;
        const ingressByUid = /* @__PURE__ */ new Map();
        for (const wireRec of msg.r) if (isObj(wireRec) && wireRec["k"] === "u" && isStr(wireRec["userId"])) {
          const uid = wireRec["userId"];
          if (!ingressByUid.has(uid)) ingressByUid.set(uid, captureUserIngress(uid));
        }
        runWhenReady(fromPeerId, async (roomId) => {
          const newlyApplied = [];
          for (const wireRec of msg.r) {
            if (isDestroyed() || isPeerBanned(fromPeerId)) return;
            const fullRec = fromWireRecord(wireRec, appId, roomId, pubMap);
            if (!fullRec) {
              onInvalidRecord?.(fromPeerId);
              return;
            }
            const applied = await applyIncoming(fullRec, fromPeerId, true, fullRec.k === "u" ? ingressByUid.get(fullRec.userId) : void 0);
            if (applied) newlyApplied.push(applied.rec);
          }
          forwardAppliedToDirectOthers(newlyApplied, fromPeerId);
        });
      }
    });
  }
  const obtainWriteAuth = async (reqRoles, ns, uid) => {
    const rp2 = getRolesProvider();
    if (rp2) {
      const res = await rp2.getStateWriteCert(reqRoles, ns);
      return [res.cert, res.roles];
    }
    if (reqRoles && reqRoles.length > 0) throw mkErr(`${insufficientAuthPrefix} to update state "${ns}": requires [${reqRoles.join(", ")}]`);
    return [null, [...getPeerRoles(uid)]];
  };
  const resolveOps = (ops) => {
    for (const op of ops) op.resolve();
  };
  const rejectOps = (ops, err) => {
    for (const op of ops) op.reject(err);
  };
  const rollbackOptimisticIfIdle = (slot, uid) => {
    if (!slot.optimistic || slot.ops.length > 0) return;
    const prevOpt = slot.optimistic;
    clearSlotOptimistic(slot);
    const now2 = Date.now();
    const selfId = getSelfId();
    const roles2 = uid ? [...getPeerRoles(uid)] : [];
    if (slot.kind === "s") {
      const curVal = slot.entries.get("")?.value ?? slot.initialValue;
      if (curVal !== prevOpt.value) slot.emit(curVal, mkCtxBase(prevOpt.value, selfId, uid, roles2, now2));
    } else {
      const curLive = uid ? getLiveEntry(slot, uid) : void 0;
      if (curLive) {
        if (prevOpt.del || curLive.value !== prevOpt.value) slot.emit(curLive.value, {
          ...mkCtxBase(prevOpt.del ? slot.initialValue : prevOpt.value, selfId, uid, roles2, now2),
          self: true,
          online: true,
          removed: false
        });
      } else if (!prevOpt.del) slot.emit(void 0, {
        ...mkCtxBase(prevOpt.value, selfId, uid, roles2, now2),
        self: true,
        online: true,
        removed: true
      });
    }
  };
  const settleAbortedOrFailedBatch = (slot, ops, err, uid) => {
    if (isDestroyed()) {
      resolveOps(ops);
      return;
    }
    rollbackOptimisticIfIdle(slot, uid);
    rejectOps(ops, err);
  };
  const measureErr = (slot, cand, code) => code === 1 && Array.isArray(canonicalizeAndMeasureJson(cand)) ? mkErr(`state "${slot.namespace}" exceeds maxBytes (${slot.maxBytes})`) : mkErr(`state "${slot.namespace}" value must contain only finite JSON numbers`);
  const flushSlot = (slot) => {
    switch (slot.flushState.phase) {
      case "pacing":
      case "stepping":
        return slot.flushState.flushPromise;
      case "idle":
        break;
      default:
        return unreachable(slot.flushState);
    }
    const { promise: flushPromise, resolve: doneFlush } = Promise.withResolvers();
    (async () => {
      try {
        while (!isDestroyed() && slot.ops.length > 0) {
          if (!(slot.ops.some((op) => Boolean(op.urgent)) || !Number.isFinite(slot.lastBroadcastAt) || isDestroyed())) {
            const waitMs = Math.min(minSlotBroadcastIntervalMs, minSlotBroadcastIntervalMs - (performance.now() - slot.lastBroadcastAt));
            if (waitMs > 0) await new Promise((resolve) => {
              let finished = false;
              const finish = () => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                resolve();
              };
              const timer = setTimeout(finish, waitMs);
              unrefTimer(timer);
              slot.flushState = {
                phase: "pacing",
                flushPromise,
                wake: finish
              };
            });
          }
          if (isDestroyed() || slot.ops.length === 0) break;
          const { promise: stepPromise, resolve: doneStep } = Promise.withResolvers();
          const stepState = {
            phase: "stepping",
            flushPromise,
            stepPromise,
            signingHlc: null,
            activeOps: []
          };
          slot.flushState = stepState;
          try {
            let readySelfId;
            let readyUser;
            let readyRoomId;
            let authCert;
            let authRoles;
            try {
              ({ selfId: readySelfId, user: readyUser, roomId: readyRoomId } = await ensureReady());
              if (isDestroyed()) {
                resolveOps(slot.ops.splice(0));
                break;
              }
              [authCert, authRoles] = await obtainWriteAuth(slot.requiredRoles, slot.namespace, readyUser.userId);
            } catch (err) {
              settleAbortedOrFailedBatch(slot, slot.ops.splice(0), err, getLocalUserId());
              continue;
            }
            if (isDestroyed()) {
              resolveOps(slot.ops.splice(0));
              break;
            }
            if (authCert) clock.observe(authCert.iat);
            let remainingOps = slot.ops.splice(0);
            if (!remainingOps.length) continue;
            stepState.activeOps.push(...remainingOps);
            const uid = readyUser.userId;
            const entryKey = slot.kind === "s" ? "" : uid;
            for (let attempt = 0; attempt < maxFlushRetries && remainingOps.length > 0; attempt++) {
              if (isDestroyed()) {
                resolveOps(remainingOps);
                remainingOps = [];
                break;
              }
              const curRaw = slot.entries.get(entryKey);
              const curLive = curRaw && !curRaw.rec.del ? curRaw : void 0;
              let simVal = curLive ? curLive.value : slot.initialValue;
              let finalMode = null;
              let finalBytes = 0;
              let finalCanonJson;
              const accepted = [];
              const minHlcVal = maxHlc(curRaw?.rec.hlc ?? zeroHlc, [authCert?.iat ?? 0, 0]);
              const tentativeTs = Math.max(Date.now(), clock.peek(), minHlcVal[0]);
              for (const op of remainingOps) {
                const baseUnchanged = curRaw?.rec.sig === op.baseSig;
                if (op.optimisticGen !== void 0 && (baseUnchanged || !op.updater)) {
                  if (op.del) {
                    simVal = slot.initialValue;
                    finalMode = "del";
                    finalBytes = op.prevalidatedBytes ?? tombstoneBytes;
                    finalCanonJson = void 0;
                  } else {
                    simVal = op.next;
                    finalMode = "set";
                    finalBytes = op.prevalidatedBytes ?? 0;
                    finalCanonJson = op.prevalidatedJson;
                  }
                  accepted.push(op);
                  continue;
                }
                if (op.del) {
                  if (!withinUserQuota(uid, slot, tombstoneBytes)) {
                    op.reject(quotaErr(slot.namespace));
                    continue;
                  }
                  simVal = slot.initialValue;
                  finalMode = "del";
                  finalBytes = tombstoneBytes;
                  finalCanonJson = void 0;
                  accepted.push(op);
                  continue;
                }
                const fnOrVal = op.updater ?? op.next;
                let cand;
                try {
                  cand = typeof fnOrVal === "function" ? fnOrVal(simVal) : fnOrVal;
                } catch (err) {
                  op.reject(err);
                  continue;
                }
                const measured = canonicalizeAndMeasureJson(cand, slot.maxBytes);
                if (typeof measured === "number") {
                  op.reject(measureErr(slot, cand, measured));
                  continue;
                }
                const [json, bytes] = measured;
                cand = fromJson(json);
                if (slot.kind === "u" && !withinUserQuota(uid, slot, bytes)) {
                  op.reject(quotaErr(slot.namespace));
                  continue;
                }
                if (slot.validate) {
                  const baseCtx = mkCtxBase(simVal, readySelfId, uid, authRoles, tentativeTs);
                  let isValid = false;
                  try {
                    isValid = slot.kind === "s" ? slot.validate(cand, baseCtx) : slot.validate(cand, {
                      ...baseCtx,
                      self: true,
                      online: true,
                      removed: false
                    });
                  } catch (err) {
                    op.reject(err);
                    continue;
                  }
                  if (!isValid) {
                    op.reject(mkErr(`state validation failed for "${slot.namespace}"`));
                    continue;
                  }
                }
                simVal = cand;
                finalMode = "set";
                finalBytes = bytes;
                finalCanonJson = json;
                accepted.push(op);
              }
              if (!accepted.length || !finalMode) {
                remainingOps = [];
                break;
              }
              const allowedSkewMs = Math.min(defaultMaxClockSkewMs, Math.max(stateMaxFutureSkewMs, authCert ? authCert.iat - Date.now() + 1e3 : 0, curRaw ? curRaw.rec.hlc[0] - Date.now() + 1e3 : 0));
              let rec;
              try {
                const nextHlcVal = clock.nextHlc(slot.namespace, minHlcVal, allowedSkewMs);
                stepState.signingHlc = nextHlcVal;
                rec = await signStateRecord(readyUser.sign, readyUser.signPubJwk, {
                  kind: slot.kind,
                  appId,
                  roomId: readyRoomId,
                  ns: slot.namespace,
                  hlc: nextHlcVal,
                  peerId: readySelfId,
                  userId: uid,
                  ...finalMode === "del" ? { del: true } : { val: simVal },
                  cert: authCert
                }, finalCanonJson);
              } catch (err) {
                settleAbortedOrFailedBatch(slot, accepted, err, uid);
                remainingOps = [];
                break;
              } finally {
                stepState.signingHlc = null;
              }
              if (isDestroyed()) {
                clearSlotOptimistic(slot);
                resolveOps(accepted);
                remainingOps = [];
                break;
              }
              if (!isRecordAuthorizedNow(rec, slot.requiredRoles)) {
                rollbackOptimisticIfIdle(slot, uid);
                rejectOps(accepted, mkErr(`${insufficientAuthPrefix} to update state "${slot.namespace}"`));
                remainingOps = [];
                break;
              }
              const latestRaw = slot.entries.get(entryKey);
              if (latestRaw && compareStateRecords(rec, latestRaw.rec) <= 0) {
                clock.observe(latestRaw.rec.hlc[0]);
                if (accepted.some((op) => Boolean(op.updater))) {
                  remainingOps = accepted;
                  continue;
                }
                rollbackOptimisticIfIdle(slot, uid);
                resolveOps(accepted);
                remainingOps = [];
                break;
              }
              const lastGen = accepted[accepted.length - 1]?.optimisticGen;
              const wasCurrentOptimistic = lastGen !== void 0 && slot.optimistic?.gen === lastGen;
              const wasStaleOptimistic = lastGen !== void 0 && slot.optimistic !== null && slot.optimistic.gen > lastGen;
              if (wasCurrentOptimistic) clearSlotOptimistic(slot);
              if (commitEntry(slot, rec, authRoles, finalBytes, true, false, wasCurrentOptimistic || wasStaleOptimistic)) {
                slot.lastBroadcastAt = performance.now();
                broadcastLiveRecord(rec);
              }
              resolveOps(accepted);
              remainingOps = [];
              break;
            }
            if (remainingOps.length > 0) settleAbortedOrFailedBatch(slot, remainingOps, mkErr(`concurrent state contention exceeded for "${slot.namespace}"`), uid);
          } finally {
            stepState.activeOps.length = 0;
            doneStep();
          }
        }
      } finally {
        slot.flushState = { phase: "idle" };
        doneFlush();
      }
    })();
    return flushPromise;
  };
  const getEffectiveLocalValue = (slot) => {
    if (slot.optimistic) return slot.optimistic.del ? slot.initialValue : slot.optimistic.value;
    if (slot.kind === "s") return slot.entries.get("")?.value ?? slot.initialValue;
    const uid = getLocalUserId();
    return uid ? getLiveEntry(slot, uid)?.value ?? slot.initialValue : slot.initialValue;
  };
  const resolveOptimisticMode = (slot) => {
    if (isDestroyed()) return "noop";
    const localUid = getLocalUserId();
    if (!localUid) return "defer";
    if (isPeerBanned(localUid)) return mkErr(`${insufficientAuthPrefix} to update state "${slot.namespace}"`);
    if (slot.requiredRoles === null || slot.requiredRoles.length === 0) return "sync";
    const rp2 = getRolesProvider();
    if (!rp2) return hasRolesPlugin() ? "defer" : mkErr(`${insufficientAuthPrefix} to update state "${slot.namespace}": requires [${slot.requiredRoles.join(", ")}]`);
    if (!rp2.isAuthorityResolved()) return "defer";
    const held = rp2.getPeerRoles(localUid);
    if (!slot.requiredRoles.some((r) => held.includes(r))) return mkErr(`${insufficientAuthPrefix} to update state "${slot.namespace}": requires [${slot.requiredRoles.join(", ")}]`);
    return "sync";
  };
  const enqueueSlotOp = (slot, del, next) => {
    const mode = resolveOptimisticMode(slot);
    if (mode === "noop") return Promise.resolve();
    if (mode instanceof Error) return Promise.reject(mode);
    if (mode === "defer") return enqueuePendingOp(slot, {
      del,
      next
    });
    const localUid = getLocalUserId();
    const selfId = getSelfId();
    const roles2 = localUid ? [...getPeerRoles(localUid)] : [];
    const prevVal = getEffectiveLocalValue(slot);
    const now2 = Math.max(Date.now(), clock.peek());
    if (del) {
      if (!withinUserQuota(localUid, slot, tombstoneBytes)) return Promise.reject(quotaErr(slot.namespace));
      const wasLive = slot.optimistic ? !slot.optimistic.del : Boolean(localUid && getLiveEntry(slot, localUid));
      const gen2 = ++slot.optGen;
      setSlotOptimistic(slot, {
        gen: gen2,
        del: true,
        value: slot.initialValue,
        prev: prevVal,
        bytes: tombstoneBytes,
        timestamp: now2
      });
      if (wasLive && slot.kind === "u") slot.emit(void 0, {
        ...mkCtxBase(prevVal, selfId, localUid, roles2, now2),
        self: true,
        online: true,
        removed: true
      });
      return enqueuePendingOp(slot, {
        del: true,
        next: void 0,
        optimisticGen: gen2,
        prevalidatedBytes: tombstoneBytes
      });
    }
    let cand;
    try {
      cand = typeof next === "function" ? next(prevVal) : next;
    } catch (err) {
      return Promise.reject(err);
    }
    const measured = canonicalizeAndMeasureJson(cand, slot.maxBytes);
    if (typeof measured === "number") return Promise.reject(measureErr(slot, cand, measured));
    const [json, bytes] = measured;
    cand = fromJson(json);
    if (slot.kind === "u" && !withinUserQuota(localUid, slot, bytes)) return Promise.reject(quotaErr(slot.namespace));
    const baseCtx = mkCtxBase(prevVal, selfId, localUid, roles2, now2);
    if (slot.validate) {
      let isValid = false;
      try {
        isValid = slot.kind === "s" ? slot.validate(cand, baseCtx) : slot.validate(cand, {
          ...baseCtx,
          self: true,
          online: true,
          removed: false
        });
      } catch (err) {
        return Promise.reject(err);
      }
      if (!isValid) return Promise.reject(mkErr(`state validation failed for "${slot.namespace}"`));
    }
    const gen = ++slot.optGen;
    setSlotOptimistic(slot, {
      gen,
      del: false,
      value: cand,
      prev: prevVal,
      bytes,
      timestamp: now2
    });
    if (slot.kind === "s") slot.emit(cand, baseCtx);
    else slot.emit(cand, {
      ...baseCtx,
      self: true,
      online: true,
      removed: false
    });
    const curEntryKey = slot.kind === "s" ? "" : localUid;
    const baseSig = slot.entries.get(curEntryKey)?.rec.sig;
    return enqueuePendingOp(slot, {
      del: false,
      next: cand,
      ...typeof next === "function" ? { updater: next } : {},
      ...baseSig !== void 0 ? { baseSig } : {},
      optimisticGen: gen,
      prevalidatedJson: json,
      prevalidatedBytes: bytes
    });
  };
  const createSlotBase = (namespace, initialValue, requiredRoles, maxBytes, clearListeners) => ({
    namespace,
    initialValue,
    requiredRoles,
    maxBytes,
    entries: /* @__PURE__ */ new Map(),
    optimistic: null,
    optGen: 0,
    snapshot: null,
    clearListeners,
    api: null,
    ops: [],
    flushState: { phase: "idle" },
    lastBroadcastAt: -Infinity
  });
  const registerSlot = (mapKey, slot, api) => {
    slot.api = api;
    if (!isDestroyed()) {
      slots.set(mapKey, slot);
      antiEntropy.scheduleRepull();
    }
    return api;
  };
  const makeState = ((namespace, initialValue, config) => {
    const mapKey = `s:${namespace}`;
    const existing = slots.get(mapKey);
    if (existing) return existing.api;
    const [initVal, maxBytes, reqRoles] = validateSlotArgs(namespace, initialValue, config?.maxBytes, config?.roles, hasRolesPlugin() || Boolean(getRolesProvider()), true, "makeState", "state role gating");
    const [subEmitter, emitEmitter, clearEmitter] = createEventEmitter("state handler");
    const validate = config?.validate;
    const slot = {
      ...createSlotBase(namespace, initVal, reqRoles, maxBytes, clearEmitter),
      kind: "s",
      ...validate ? { validate } : {},
      emit: emitEmitter
    };
    const currentMeta = () => {
      if (slot.optimistic) {
        const uid = getLocalUserId();
        return mkCtxBase(slot.optimistic.prev, getSelfId(), uid, uid ? [...getPeerRoles(uid)] : [], slot.optimistic.timestamp);
      }
      const entry = slot.entries.get("");
      return entry ? toSharedCtx(entry.rec, entry.prev, entry.roles) : null;
    };
    return registerSlot(mapKey, slot, lockMethods({
      get: () => getEffectiveLocalValue(slot),
      set: (next) => enqueueSlotOp(slot, false, next),
      getMeta: currentMeta,
      onChange: (handler, options) => subEmitter(handler, options, () => {
        const meta = currentMeta();
        return meta ? [[getEffectiveLocalValue(slot), meta]] : [];
      })
    }, ["onChange"]));
  });
  const makeUserState = ((namespace, initialValue, config) => {
    const mapKey = `u:${namespace}`;
    const existing = slots.get(mapKey);
    if (existing) return existing.api;
    const [initVal, maxBytes, reqRoles] = validateSlotArgs(namespace, initialValue, config?.maxBytes, config?.roles, hasRolesPlugin() || Boolean(getRolesProvider()), false, "makeUserState", "user state role gating");
    const [subEmitter, emitEmitter, clearEmitter] = createEventEmitter("user state handler");
    const validate = config?.validate;
    const slot = {
      ...createSlotBase(namespace, initVal, reqRoles, maxBytes, clearEmitter),
      kind: "u",
      ...validate ? { validate } : {},
      emit: emitEmitter
    };
    const resolveTarget = (args) => {
      const localUid = getLocalUserId();
      if (args.length === 0) return [true, localUid || void 0];
      const id = args[0];
      if (!id) return [false, void 0];
      const selfId = getSelfId();
      if (selfId !== "" && id === selfId || localUid !== "" && id === localUid) return [true, localUid || void 0];
      const mapped = getLiveEntry(slot, id) ? id : getKnownPeerUserId(id) ?? id;
      return [localUid !== "" && mapped === localUid, mapped];
    };
    const localOptMeta = () => {
      if (!slot.optimistic || slot.optimistic.del) return null;
      const uid = getLocalUserId();
      return {
        ...mkCtxBase(slot.optimistic.prev, getSelfId(), uid, uid ? [...getPeerRoles(uid)] : [], slot.optimistic.timestamp),
        self: true,
        online: true,
        removed: false
      };
    };
    return registerSlot(mapKey, slot, lockMethods({
      get: (...args) => {
        const [isSelf, uid] = resolveTarget(args);
        if (isSelf && slot.optimistic) return slot.optimistic.del ? slot.initialValue : slot.optimistic.value;
        return uid !== void 0 ? getLiveEntry(slot, uid)?.value ?? slot.initialValue : slot.initialValue;
      },
      getAll: () => {
        if (!slot.snapshot) {
          const out = {};
          for (const [uid, entry] of slot.entries) if (!entry.rec.del) out[uid] = entry.value;
          const localUid = getLocalUserId();
          if (slot.optimistic && localUid) {
            if (slot.optimistic.del) delete out[localUid];
            else out[localUid] = slot.optimistic.value;
          }
          slot.snapshot = Object.freeze(out);
        }
        return slot.snapshot;
      },
      has: (...args) => {
        const [isSelf, uid] = resolveTarget(args);
        if (isSelf && slot.optimistic) return !slot.optimistic.del;
        return Boolean(uid !== void 0 && getLiveEntry(slot, uid));
      },
      set: (next) => enqueueSlotOp(slot, false, next),
      clear: () => enqueueSlotOp(slot, true),
      getMeta: (...args) => {
        const [isSelf, uid] = resolveTarget(args);
        if (isSelf && slot.optimistic) return localOptMeta();
        const entry = uid ? getLiveEntry(slot, uid) : void 0;
        return entry ? toUserCtx(entry.rec, entry.prev, entry.roles, false) : null;
      },
      onChange: (handler, options) => subEmitter(handler, options, () => {
        const items = [];
        const localUid = getLocalUserId();
        let includedLocalOpt = false;
        for (const [uid, entry] of slot.entries) {
          if (slot.optimistic && localUid && uid === localUid) {
            includedLocalOpt = true;
            const optMeta = localOptMeta();
            if (optMeta) items.push([slot.optimistic.value, optMeta]);
            continue;
          }
          if (!entry.rec.del) items.push([entry.value, toUserCtx(entry.rec, entry.prev, entry.roles, false)]);
        }
        if (slot.optimistic && !includedLocalOpt) {
          const optMeta = localOptMeta();
          if (optMeta) items.push([slot.optimistic.value, optMeta]);
        }
        return items;
      })
    }, ["onChange"]));
  });
  const prepareHandshakeReady = (peerId) => {
    if (isDestroyed() || !isPeerLiveOrPending(peerId) || isPeerBanned(peerId)) return;
    const localUid = getLocalUserId();
    let hasUserWork = false;
    for (const slot of slots.values()) if (slot.kind === "u" && (slot.flushState.phase !== "idle" || slot.ops.length > 0 || Boolean(localUid && getLiveEntry(slot, localUid)))) {
      hasUserWork = true;
      break;
    }
    if (!hasUserWork) return;
    return (async () => {
      try {
        const steps = [];
        for (const slot of slots.values()) {
          if (slot.kind !== "u") continue;
          const hasQueuedOps = slot.ops.length > 0;
          if (hasQueuedOps) for (const op of slot.ops) {
            op.urgent = true;
            steps.push(op.promise.then(noOp2, noOp2));
          }
          switch (slot.flushState.phase) {
            case "pacing":
              if (hasQueuedOps) slot.flushState.wake();
              break;
            case "idle":
              if (hasQueuedOps) flushSlot(slot);
              break;
            case "stepping":
              if (!hasQueuedOps) steps.push(slot.flushState.stepPromise);
              break;
            default:
              unreachable(slot.flushState);
          }
        }
        if (steps.length > 0) {
          let timer;
          await Promise.race([Promise.allSettled(steps), new Promise((r2) => {
            timer = setTimeout(r2, handshakeStateDeadlineMs);
            unrefTimer(timer);
          })]);
          if (timer !== void 0) clearTimeout(timer);
        }
        const uid = getLocalUserId();
        if (!uid || isDestroyed() || !isPeerLiveOrPending(peerId) || isPeerBanned(peerId)) return;
        const p = {};
        const r = [];
        const sentSigs = /* @__PURE__ */ new Set();
        let usedBytes = 0;
        for (const slot of slots.values()) {
          if (slot.kind !== "u") continue;
          const entry = getLiveEntry(slot, uid);
          if (!entry) continue;
          const wire = toWireRecord(entry.rec, false);
          const est = estimateWireRecordBytes(wire);
          if (usedBytes + est > maxHandshakeStateBytes) continue;
          p[entry.rec.userId] = entry.rec.pub;
          r.push(wire);
          sentSigs.add(entry.rec.sig);
          usedBytes += est;
        }
        if (sentSigs.size > 0) sentHandshakeSigs.set(peerId, sentSigs);
        return r.length > 0 ? {
          ok: true,
          p,
          r
        } : void 0;
      } catch {
        return;
      }
    })();
  };
  const shouldAbortStaging = (peerId) => isDestroyed() || !isPeerLiveOrPending(peerId) || isPeerBanned(peerId);
  const stageHandshakeUserState = async (fromPeerId, payload, onReady) => {
    try {
      const badShape = !isObj(payload.p) || !Array.isArray(payload.r) || payload.r.length > 32;
      if (shouldAbortStaging(fromPeerId) || badShape) {
        if (!isDestroyed() && badShape) onInvalidRecord?.(fromPeerId);
        return;
      }
      let roomId;
      try {
        ({ roomId } = await ensureReady());
      } catch {
        return;
      }
      if (shouldAbortStaging(fromPeerId)) return;
      const pubMap = payload.p;
      const knownUid = getKnownPeerUserId(fromPeerId);
      const staged = [];
      let totalBytes = 0;
      const now2 = Date.now();
      for (const wireRec of payload.r) {
        if (shouldAbortStaging(fromPeerId)) return;
        const rec = fromWireRecord(wireRec, appId, roomId, pubMap);
        const parsed = rec && rec.k === "u" ? validateAndMeasureRecord(rec, maxAllowedStateBytes) : null;
        if (!parsed || knownUid && parsed.rec.userId !== knownUid) {
          onInvalidRecord?.(fromPeerId);
          return;
        }
        const slot = slots.get(`u:${parsed.rec.ns}`);
        if (!slot || slot.kind !== "u") continue;
        if (parsed.bytes > slot.maxBytes) continue;
        const res = await verifyParsedRecord(parsed, slot.requiredRoles, fromPeerId);
        if (shouldAbortStaging(fromPeerId)) return;
        if (res === "invalid") {
          onInvalidRecord?.(fromPeerId);
          return;
        }
        if (res === "drop") continue;
        totalBytes += res.bytes;
        if (totalBytes > maxUserStateBytesPerUser) return;
        staged.push({
          slot,
          rec: res.rec,
          roles: res.roles,
          bytes: res.bytes,
          seenAt: now2
        });
      }
      if (!shouldAbortStaging(fromPeerId) && staged.length > 0) stagedHandshake.set(fromPeerId, staged);
    } finally {
      onReady?.();
    }
  };
  const sendLocalRecordsToPeer = (peerId, alreadySent) => {
    const localUid = getLocalUserId();
    if (!localUid || !stateAction || isDestroyed()) return;
    const localRecords = [];
    for (const slot of slots.values()) {
      const entry = slot.entries.get(slot.kind === "s" ? "" : localUid);
      if (entry && entry.rec.userId === localUid && !alreadySent?.has(entry.rec.sig) && isRecordAuthorizedNow(entry.rec, slot.requiredRoles)) localRecords.push(entry.rec);
    }
    if (localRecords.length === 0) return;
    if (isScaleActive()) sendSyncBatches(peerId, localRecords, void 0, true);
    else for (const rec of localRecords) sendState({
      t: "rec",
      r: toWireRecord(rec, true)
    }, peerId);
  };
  const onPeerJoined = (peerId, userId, isDirect) => {
    if (isDestroyed()) return;
    const alreadySent = sentHandshakeSigs.get(peerId);
    sentHandshakeSigs.delete(peerId);
    const staged = stagedHandshake.get(peerId);
    if (staged) {
      stagedHandshake.delete(peerId);
      const appliedHandshake = [];
      for (const item of staged) if (item.rec.userId === userId) {
        const entry = commitEntry(item.slot, item.rec, item.roles, item.bytes);
        if (entry) appliedHandshake.push(entry.rec);
      } else onInvalidRecord?.(peerId);
      forwardAppliedToDirectOthers(appliedHandshake, peerId);
    }
    const stagedOffline = pendingOfflineUserRecs.get(userId);
    if (stagedOffline) {
      pendingOfflineUserRecs.delete(userId);
      const now2 = Date.now();
      const appliedOffline = [];
      for (const item of stagedOffline.values()) if (now2 - item.seenAt < offlineStagingTtlMs && slots.get(`u:${item.slot.namespace}`) === item.slot && isRecordAuthorizedNow(item.rec, item.slot.requiredRoles)) {
        const entry = commitEntry(item.slot, item.rec, item.roles, item.bytes);
        if (entry) appliedOffline.push(entry.rec);
      }
      forwardAppliedToDirectOthers(appliedOffline, peerId);
    }
    resolvePendingJoin(peerId, true);
    if (isDirect && stateAction && slots.size > 0) {
      sendLocalRecordsToPeer(peerId, alreadySent);
      antiEntropy.onPeerJoined(peerId, isScaleActive());
    }
  };
  const clearPeer = (peerId) => {
    stagedHandshake.delete(peerId);
    sentHandshakeSigs.delete(peerId);
    liveRateLimiter.delete(peerId);
    resolvePendingJoin(peerId, false);
    antiEntropy.onPeerDisconnected(peerId);
  };
  const onPeerDisconnected = (peerId) => {
    clearPeer(peerId);
  };
  const onUserLeft = (userId) => {
    if (isDestroyed() || isUserOnline(userId)) return;
    pendingOfflineUserRecs.delete(userId);
    const now2 = Date.now();
    for (const slot of slots.values()) if (slot.kind === "u") {
      const entry = slot.entries.get(userId);
      if (entry) evictEntry(slot, userId, entry, now2, [...entry.roles]);
    }
  };
  const purgeBannedUser = (bannedUid) => {
    if (isDestroyed()) return;
    setUserPresence(bannedUid, false);
    pendingOfflineUserRecs.delete(bannedUid);
    const localUid = getLocalUserId();
    const now2 = Date.now();
    let evictedShared = false;
    for (const slot of slots.values()) {
      if (localUid && bannedUid === localUid) clearSlotOptimistic(slot);
      const key = slot.kind === "s" ? "" : bannedUid;
      const entry = slot.entries.get(key);
      if (entry && (slot.kind === "u" || entry.rec.userId === bannedUid)) {
        evictEntry(slot, key, entry, now2, []);
        if (slot.kind === "s") evictedShared = true;
      }
    }
    if (evictedShared) antiEntropy.scheduleRepull();
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    antiEntropy.destroy();
    stagedHandshake.clear();
    sentHandshakeSigs.clear();
    pendingOfflineUserRecs.clear();
    activeOnlineUsers.clear();
    onlineEpoch.clear();
    liveRateLimiter.clear();
    pendingJoinWaiters.forEach((waiter) => waiter.resolve(false));
    pendingJoinWaiters.clear();
    slots.forEach((slot) => {
      clearSlotOptimistic(slot);
      const queuedOps = slot.ops.splice(0);
      let inFlightOps = [];
      switch (slot.flushState.phase) {
        case "pacing":
          slot.flushState.wake();
          slot.flushState = { phase: "idle" };
          break;
        case "stepping":
          inFlightOps = slot.flushState.activeOps.splice(0);
          break;
        case "idle":
          break;
        default:
          unreachable(slot.flushState);
      }
      resolveOps(inFlightOps);
      resolveOps(queuedOps);
      slot.clearListeners();
    });
  };
  return {
    makeState,
    makeUserState,
    verifyAndApplyStateRecord: async (rec, fromPeerId) => Boolean(await applyIncoming(rec, fromPeerId)),
    prepareHandshakeReady,
    stageHandshakeUserState,
    setUserPresence,
    onPeerJoined,
    onPeerDisconnected,
    onUserLeft,
    purgeBannedUser,
    clearPeer,
    destroy
  };
};

// ../node_modules/@trystero-p2p/core/dist/room.mjs
var leaveFlushGraceMs = 50;
var unloadEvent = "beforeunload";
var beforeUnloadRoomCleanups = /* @__PURE__ */ new Set();
var frozenEmptyRoles = Object.freeze([]);
var cleanupActiveRoomsOnBeforeUnload = () => beforeUnloadRoomCleanups.forEach((cleanup) => cleanup());
var registerBeforeUnloadCleanup = (cleanup) => {
  beforeUnloadRoomCleanups.add(cleanup);
  if (beforeUnloadRoomCleanups.size === 1) addEventListener(unloadEvent, cleanupActiveRoomsOnBeforeUnload);
  return () => {
    beforeUnloadRoomCleanups.delete(cleanup);
    if (!beforeUnloadRoomCleanups.size) removeEventListener(unloadEvent, cleanupActiveRoomsOnBeforeUnload);
  };
};
var isPromiseLike = (val) => Boolean(val && typeof val === "object" && typeof val.then === "function");
var extractPluginSlots = (use, initialRoomId, identity) => {
  if (use !== void 0 && !Array.isArray(use)) throw mkErr("use must be an array of room plugins");
  let rolesSlot = null;
  let scaleSlot = null;
  for (const item of use ?? []) {
    const slot = item && typeof item === "object" ? item[pluginSlotSymbol] : void 0;
    if (!slot) throw mkErr("invalid plugin in use[]; expected roles() or scale()");
    if (slot.kind === "roles") {
      if (rolesSlot) throw mkErr('duplicate plugin "roles" in use[]');
      rolesSlot = slot;
    } else {
      if (scaleSlot) throw mkErr('duplicate plugin "scale" in use[]');
      scaleSlot = slot;
    }
  }
  if (!rolesSlot && selfCertifyingRoomRegex.test(initialRoomId)) throw selfCertRoomRolesErr;
  if (rolesSlot?.selfAsAdmin && isEphemeralIdentityConfig(identity)) warnEphemeralAdmin();
  return [rolesSlot, scaleSlot];
};
var isRoomLeavingOrLeft = (state) => state.phase === "leaving" || state.phase === "left";
var isPendingDirectSession = (session) => session.phase === "direct-pending" || session.phase === "virtual-upgrading";
var hasVirtualSession = (session) => session.phase === "virtual-only" || session.phase === "virtual-upgrading";
var createRoomWithBridge = (onPeer, onPeerLeave, onSelfLeave, roomOptions = {}) => {
  const { endpointIdentity, clientId, appId = "", roomId: initialRoomId = "", password = "", maxUsers, identity, maxReceiveBytes, onBeforeLeave } = roomOptions;
  if (maxUsers !== void 0 && !isPosSafeInt(maxUsers)) throw posSafeIntErr("maxUsers");
  if (identity !== void 0) validateIdentityConfig({ identity });
  const [rolesSlot, scaleSlot] = extractPluginSlots(roomOptions.use, initialRoomId, identity);
  const hasRolesPlugin = Boolean(rolesSlot);
  const syncEndpoint = endpointIdentity && !isPromiseLike(endpointIdentity) ? endpointIdentity : void 0;
  const effectiveClientId = clientId ?? (syncEndpoint ? syncEndpoint.peerId : createIdentityClientId());
  let localSelfId = syncEndpoint ? syncEndpoint.peerId : "";
  let localUserId = "";
  let roomLifecycle = { phase: "active" };
  let didReportSetupError = false;
  let effectiveRoomId = initialRoomId;
  let rolesProvider = null;
  let scaleProvider = null;
  let cachedUsersSnapshot = null;
  const getLocalSelfId = () => localSelfId;
  const getLocalUserId = () => localUserId;
  const isLeavingOrLeft = () => isRoomLeavingOrLeft(roomLifecycle);
  const canAcceptPeers = () => roomLifecycle.phase === "active";
  const invalidateUsersSnapshot = () => {
    cachedUsersSnapshot = null;
  };
  const pendingFlushDestroys = /* @__PURE__ */ new Set();
  const cleanups = [];
  const mkEv = (name2) => {
    const [sub, emit, clear] = createEventEmitter(name2);
    cleanups.push(clear);
    return [sub, emit];
  };
  const [subPeerActivated, emitPeerActivated] = mkEv("onPeerActivated");
  const [subPeerDeactivated, emitPeerDeactivated] = mkEv("onPeerDeactivated");
  const [subRoomIdChanged, emitRoomIdChanged] = mkEv("onRoomIdChanged");
  const [subLeave, emitLeave] = mkEv("onLeave");
  const [subPeerJoin, emitPeerJoin] = mkEv("onPeerJoin");
  const [subPeerLeave, emitPeerLeave] = mkEv("onPeerLeave");
  const [subUserJoin, emitUserJoin] = mkEv("onUserJoin");
  const [subUserLeave, emitUserLeave] = mkEv("onUserLeave");
  const [subError, emitError] = mkEv("onError");
  const emitRoomError = (error) => {
    if (!isLeavingOrLeft()) emitError({
      ...error,
      appId,
      roomId: effectiveRoomId
    });
  };
  const failSetup = (error) => {
    if (didReportSetupError || roomLifecycle.phase !== "active") return;
    didReportSetupError = true;
    roomLifecycle = { phase: "setup-failed" };
    queueMicrotask(() => {
      emitRoomError(error);
      leave();
    });
  };
  const localEndpointP = (endpointIdentity ? Promise.resolve(endpointIdentity) : getDefaultEndpointIdentity(appId, effectiveClientId)).then((ep) => {
    localSelfId = ep.peerId;
    return ep;
  }, (err) => {
    failSetup({
      code: "identity-failed",
      message: toErrorMessage(err, "endpoint identity resolution failed"),
      cause: err
    });
    throw err;
  });
  localEndpointP.catch(noOp2);
  const localSelfIdP = localSelfId ? Promise.resolve(localSelfId) : localEndpointP.then((ep) => ep.peerId);
  localSelfIdP.catch(noOp2);
  const setEffectiveRoomId = (rid) => {
    if (rid && rid !== effectiveRoomId) {
      effectiveRoomId = rid;
      emitRoomIdChanged(rid);
    }
  };
  const peerEntries = /* @__PURE__ */ new Map();
  const resolvedUserIdentityP = resolveUserIdentity(appId, initialRoomId, identity === void 0 ? void 0 : { identity }, effectiveClientId).then((resolvedId) => {
    localUserId = resolvedId.userId;
    if (!isLeavingOrLeft()) stateMgr?.setUserPresence(localUserId, true);
    invalidateUsersSnapshot();
    return resolvedId;
  }, (err) => {
    failSetup({
      code: "identity-failed",
      message: toErrorMessage(err, "identity resolution failed"),
      cause: err
    });
    throw err;
  });
  resolvedUserIdentityP.catch(noOp2);
  const effectiveRoomIdP = rolesSlot?.selfAsAdmin && !selfCertifyingRoomRegex.test(initialRoomId) ? resolvedUserIdentityP.then((u) => {
    const rid = formatSelfCertifyingRoomId(initialRoomId, u.userId);
    if (!isLeavingOrLeft()) setEffectiveRoomId(rid);
    return rid;
  }) : void 0;
  effectiveRoomIdP?.catch(noOp2);
  const isActiveEntry = (entry) => Boolean(entry && entry.session.phase !== "direct-pending");
  const hasSessionEntry = (entry, includePending) => includePending ? Boolean(entry) : isActiveEntry(entry);
  const isEntryVerified = (entry) => entry.session.phase === "direct-active" || isPendingDirectSession(entry.session) && entry.session.verified;
  const getPeerUserId = (id) => {
    const selfId = getLocalSelfId();
    return selfId && id === selfId ? getLocalUserId() : peerEntries.get(id)?.userId ?? scaleProvider?.getPeerUserId(id) ?? id;
  };
  const getKnownPeerUserId = (id) => {
    const selfId = getLocalSelfId();
    return selfId && id === selfId ? getLocalUserId() || void 0 : peerEntries.get(id)?.userId ?? scaleProvider?.getPeerUserId(id);
  };
  const countActivePeersForUser = (uid, excludePeerId) => {
    let count = 0;
    for (const [pid, entry] of peerEntries) if (pid !== excludePeerId && isActiveEntry(entry) && getPeerUserId(pid) === uid) count++;
    return count;
  };
  const reconcileUserChangeOnActiveEntry = (peerId, entry, nextUid) => {
    const prevEmitted = entry.emittedUserId;
    if (!prevEmitted || prevEmitted === nextUid) {
      entry.emittedUserId = nextUid;
      if (!prevEmitted && !isLeavingOrLeft()) stateMgr?.setUserPresence(nextUid, true);
      return;
    }
    const localUid = getLocalUserId();
    const wasLastForPrev = countActivePeersForUser(prevEmitted, peerId) === 0;
    const isFirstForNext = countActivePeersForUser(nextUid, peerId) === 0;
    entry.emittedUserId = nextUid;
    if (!isLeavingOrLeft()) {
      if (wasLastForPrev && (!localUid || prevEmitted !== localUid)) {
        emitUserLeave({
          userId: prevEmitted,
          peerId
        });
        stateMgr?.setUserPresence(prevEmitted, false);
        stateMgr?.onUserLeft(prevEmitted);
      }
      if (isFirstForNext && (!localUid || nextUid !== localUid)) {
        stateMgr?.setUserPresence(nextUid, true);
        stateMgr?.onPeerJoined(peerId, nextUid, isDirectPeer(peerId));
        emitUserJoin({
          userId: nextUid,
          peerId,
          roles: getPeerRoles(peerId)
        });
      }
    }
  };
  const setPeerUserId = (id, uid) => {
    if (!uid) return;
    const entry = peerEntries.get(id);
    if (!entry || isEntryVerified(entry)) return;
    if (entry.userId !== uid) {
      entry.userId = uid;
      invalidateUsersSnapshot();
      if (isActiveEntry(entry)) reconcileUserChangeOnActiveEntry(id, entry, uid);
    }
  };
  const isDirectPeer = (id) => peerEntries.get(id)?.session.phase === "direct-active";
  const isPeerActive = (id) => isActiveEntry(peerEntries.get(id));
  const hasAnyPeer = (id) => peerEntries.has(id);
  const getDirectPeer = (id, includePending = false) => {
    const session = peerEntries.get(id)?.session;
    if (!session || session.phase === "virtual-only") return;
    if (session.phase === "direct-active") return session.peer;
    return includePending ? session.peer : void 0;
  };
  const getPeerIds = (includePending = false) => {
    const ids = [];
    for (const [id, entry] of peerEntries) if (hasSessionEntry(entry, includePending)) ids.push(id);
    return ids;
  };
  const getDirectPeerEntries = (activeOnly = true) => {
    const list = [];
    for (const id of peerEntries.keys()) {
      const peer = getDirectPeer(id, !activeOnly);
      if (peer) list.push([id, peer]);
    }
    return list;
  };
  const getDirectPeerIds = (activeOnly = true) => getDirectPeerEntries(activeOnly).map((pair) => pair[0]);
  const resetDirectSessionOnEntry = (id, entry) => {
    delete entry.deferredReady;
    switch (entry.session.phase) {
      case "virtual-upgrading":
        entry.session = {
          phase: "virtual-only",
          virtual: entry.session.virtual
        };
        invalidateUsersSnapshot();
        return;
      case "direct-pending":
      case "direct-active":
        peerEntries.delete(id);
        invalidateUsersSnapshot();
        return;
      case "virtual-only":
        return;
      default:
        unreachable(entry.session);
    }
  };
  const findPeersForUser = (uid, includePending) => {
    const matching = [];
    for (const [pid, entry] of peerEntries) if (hasSessionEntry(entry, includePending) && getPeerUserId(pid) === uid) matching.push(pid);
    return matching;
  };
  const getUserPeerIds = (uid) => {
    const active = findPeersForUser(uid, false);
    return active.length ? active : findPeersForUser(uid, true);
  };
  const resolveSendTarget = (targets, includePending = false) => {
    if (!targets) return;
    const resolved = [];
    const seen = /* @__PURE__ */ new Set();
    const addPeer = (pid) => {
      if (!seen.has(pid)) {
        seen.add(pid);
        resolved.push(pid);
      }
    };
    for (const id of Array.isArray(targets) ? targets : [targets]) if (hasSessionEntry(peerEntries.get(id), includePending)) addPeer(id);
    else {
      const matched = findPeersForUser(id, includePending);
      if (matched.length) matched.forEach(addPeer);
      else addPeer(id);
    }
    return resolved;
  };
  const resolveRequestTarget = (target, includePending = false) => hasSessionEntry(peerEntries.get(target), includePending) ? target : findPeersForUser(target, includePending).sort((a, b) => {
    const aDirect = isDirectPeer(a);
    return aDirect !== isDirectPeer(b) ? aDirect ? -1 : 1 : cmpStr(a, b);
  })[0];
  const isPeerBanned = (id) => Boolean(id && rolesProvider?.isPeerBanned(id));
  const getPeerRoles = (id = getLocalSelfId()) => rolesProvider?.getPeerRoles(id) ?? frozenEmptyRoles;
  let stateMgr = null;
  const emitActivatedEvents = (peerId, uid, isFirstForUser) => {
    if (isLeavingOrLeft()) return;
    const localUid = getLocalUserId();
    if (isFirstForUser && (!localUid || uid !== localUid)) stateMgr?.setUserPresence(uid, true);
    stateMgr?.onPeerJoined(peerId, uid, isDirectPeer(peerId));
    const roles2 = getPeerRoles(peerId);
    emitPeerJoin({
      peerId,
      userId: uid,
      roles: roles2
    });
    if (isFirstForUser && (!localUid || uid !== localUid)) emitUserJoin({
      userId: uid,
      peerId,
      roles: roles2
    });
  };
  const emitDeactivatedEvents = (peerId, wasActive, isLastForUser, uid) => {
    if (!wasActive) return;
    const localUid = getLocalUserId();
    stateMgr?.onPeerDisconnected(peerId);
    emitPeerDeactivated(peerId);
    if (!isLeavingOrLeft()) {
      emitPeerLeave({
        peerId,
        userId: uid
      });
      if (isLastForUser && (!localUid || uid !== localUid)) {
        emitUserLeave({
          userId: uid,
          peerId
        });
        stateMgr?.setUserPresence(uid, false);
        stateMgr?.onUserLeft(uid);
      }
    }
  };
  let unregisterBeforeUnloadCleanup = noOp2;
  const iterate = (targets, f) => {
    const resolvedTargets = resolveSendTarget(targets);
    return (resolvedTargets ? Array.isArray(resolvedTargets) ? resolvedTargets : [resolvedTargets] : getPeerIds(false)).flatMap((id) => {
      if (!isPeerActive(id)) {
        warnNoPeer(id);
        return [];
      }
      return [Promise.resolve(f(id, getDirectPeer(id, false)))];
    });
  };
  const scheduleFlushDestroy = (peer) => {
    let completed = false;
    const finishNow = () => {
      cancel();
    };
    const cancel = destroyAfterFlush(peer, 40, 150, () => {
      completed = true;
      pendingFlushDestroys.delete(finishNow);
    });
    if (!completed) pendingFlushDestroys.add(finishNow);
  };
  const kickPeer = (id, peer, reason) => {
    const cur = getDirectPeer(id, true);
    if (cur && (!peer || cur === peer || reason === peerBannedErr)) leaveAction.send("", { target: id }).catch(noOp2);
    exitPeer(id, peer, reason);
  };
  const reportPeerError = (id, error) => {
    if (error !== peerBannedErr) emitRoomError({
      code: "peer-error",
      peerId: id,
      message: toErrorMessage(error, "peer error"),
      cause: error
    });
  };
  const onPeerError = (id, error) => {
    if (hasAnyPeer(id)) reportPeerError(id, error);
    kickPeer(id, void 0, error);
  };
  const mediaManager = createMediaManager({
    iterate,
    isActive: isPeerActive,
    onPeerError,
    preparePeer: (id) => {
      const direct = getDirectPeer(id, false);
      return direct ? Promise.resolve(direct) : scaleProvider ? scaleProvider.prepareMediaPeer(id) : Promise.reject(peerDisconnectedErr);
    },
    getPeerUserId,
    onPeerMediaPinChange: (id, pinned) => {
      scaleProvider?.setPeerMediaPinned(id, pinned);
    }
  });
  const getEntryTransport = (id, includePending) => {
    const session = peerEntries.get(id)?.session;
    if (!session) return;
    switch (session.phase) {
      case "direct-active":
        return session.transport;
      case "direct-pending":
        return includePending ? session.transport : void 0;
      case "virtual-upgrading":
        return includePending ? session.transport : session.virtual;
      case "virtual-only":
        return session.virtual;
      default:
        return unreachable(session);
    }
  };
  const { makeAction, makeInternalAction, makeInternalRequestAction, handleData, clearPeer: clearActionPeer, clearListeners: clearActionListeners } = createActionManager({
    getPeerIds,
    canReceiveFromPeer: (id, receiveWhilePending) => !isPeerBanned(id) && (isPeerActive(id) || hs.canReceiveFromPeer(id, receiveWhilePending)),
    onPeerError,
    getTransport: getEntryTransport,
    broadcastInline: (frame, onProgress, signal) => scaleProvider ? scaleProvider.broadcastInline(frame, onProgress, signal) : false,
    registerActionAuthority: (namespace, roles2) => {
      if (!rolesProvider) throw requiresRolesErr("action role gating");
      scaleProvider?.registerActionAuthority(namespace, roles2);
    },
    getLocalActionCert: (requiredRoles, namespace) => rolesProvider ? rolesProvider.getLocalActionCert(requiredRoles, namespace) : Promise.resolve(null),
    authorizePeerAction: (peerId, requiredRoles, inlineCert) => rolesProvider ? rolesProvider.authorizePeerAction(peerId, requiredRoles, inlineCert) : false,
    getPeerRoles: (peerId) => getPeerRoles(peerId),
    getPeerUserId,
    resolveSendTarget,
    resolveRequestTarget,
    onUnknownType: (type) => {
      if (type === "@_state" && !isLeavingOrLeft()) ensureStateManager();
    },
    ...maxReceiveBytes === void 0 ? {} : { maxReceiveBytes }
  });
  const awaitSelfState = async () => {
    await roomReadyP;
    return [await resolvedUserIdentityP, await rolesProvider?.getAuthorityInfo()];
  };
  const [hitStatePenalty, resetStatePenalty] = createWindowCounter(512, 8);
  const ensureStateManager = () => {
    if (!stateMgr) {
      const created = createStateManager({
        appId,
        getRoomId: () => effectiveRoomId,
        getSelfId: getLocalSelfId,
        getLocalUserId,
        ensureReady: async () => {
          const [user, info] = await awaitSelfState();
          return {
            selfId: getLocalSelfId(),
            user,
            roomId: info?.roomId ?? effectiveRoomId
          };
        },
        hasRolesPlugin: () => hasRolesPlugin,
        getRolesProvider: () => rolesProvider,
        getScaleProvider: () => scaleProvider,
        isPeerActive,
        isPeerPendingHandshake: (peerId) => Boolean(hs.getPeer(peerId) && !isDirectPeer(peerId)),
        isDirectPeer,
        getDirectPeerIds: () => getDirectPeerIds(true),
        isUserOnline: (uid) => {
          const localUid = getLocalUserId();
          return Boolean(localUid && uid === localUid || countActivePeersForUser(uid) > 0);
        },
        getKnownPeerUserId,
        isPeerBanned: (peerOrUserId) => Boolean(peerOrUserId && isPeerBanned(peerOrUserId)),
        getPeerRoles: (peerOrUserId) => getPeerRoles(peerOrUserId),
        makeInternalAction,
        onInvalidRecord: (fromPeerId) => {
          const selfId = getLocalSelfId();
          if (!fromPeerId || fromPeerId === selfId) return;
          if (hitStatePenalty(fromPeerId)) {
            resetStatePenalty(fromPeerId);
            onPeerError(fromPeerId, mkViolationErr("excessive invalid state records"));
          }
        }
      });
      if (isLeavingOrLeft()) created.destroy();
      else {
        if (localUserId) created.setUserPresence(localUserId, true);
        for (const [pid, entry] of peerEntries) if (isActiveEntry(entry)) created.setUserPresence(getPeerUserId(pid), true);
      }
      stateMgr = created;
    }
    return stateMgr;
  };
  const removePeerEntry = (id) => {
    const entry = peerEntries.get(id);
    if (!entry) return [
      false,
      false,
      getPeerUserId(id),
      void 0
    ];
    const wasActive = isActiveEntry(entry);
    const uid = entry.emittedUserId ?? entry.userId ?? scaleProvider?.getPeerUserId(id) ?? id;
    const directPeer = entry.session.phase === "virtual-only" ? void 0 : entry.session.peer;
    const virtualTransport = hasVirtualSession(entry.session) ? entry.session.virtual : null;
    peerEntries.delete(id);
    virtualTransport?.close?.();
    const isLast = wasActive && countActivePeersForUser(uid, id) === 0;
    if (wasActive) invalidateUsersSnapshot();
    return [
      wasActive,
      isLast,
      uid,
      directPeer
    ];
  };
  const clearSubsystems = (id, err) => {
    stateMgr?.clearPeer(id);
    clearActionPeer(id, err);
    mediaManager.clearPeer(id);
  };
  const exitPeer = (id, peer, reason) => {
    const err = reason === void 0 ? peerDisconnectedErr : toError(reason, peerDisconnectedMsg);
    const banned = err === peerBannedErr;
    const currentDirect = getDirectPeer(id, true);
    if (peer) {
      if (currentDirect !== peer) {
        if (banned) {
          scaleProvider?.markPeerBanned(id);
          if (!hasAnyPeer(id)) return;
        } else return;
      }
    } else if (!hasAnyPeer(id)) {
      if (banned) scaleProvider?.markPeerBanned(id);
      return;
    }
    const existingEntry = peerEntries.get(id);
    if (!banned && currentDirect && existingEntry?.session.phase === "virtual-upgrading") {
      clearPendingPeer(id, err);
      stateMgr?.clearPeer(id);
      resetDirectSessionOnEntry(id, existingEntry);
      currentDirect.destroy();
      scaleProvider?.removeDirectPeer(id, currentDirect, err);
      onPeerLeave(id, false);
      return;
    }
    if (banned) scaleProvider?.markPeerBanned(id);
    clearPendingPeer(id, err);
    clearSubsystems(id, err);
    const [wasActive, isLast, uid, directPeer] = removePeerEntry(id);
    emitDeactivatedEvents(id, wasActive, isLast, uid);
    if (directPeer) {
      if ((banned || reason === roomFullErr) && !isLeavingOrLeft()) scheduleFlushDestroy(directPeer);
      else directPeer.destroy();
      scaleProvider?.removeDirectPeer(id, directPeer, err);
      onPeerLeave(id, !banned && reason !== roomFullErr);
    } else if (wasActive) scaleProvider?.removeDirectPeer(id, void 0, err);
  };
  const leave = () => {
    if (isRoomLeavingOrLeft(roomLifecycle)) return roomLifecycle.promise;
    const { promise, resolve, reject } = Promise.withResolvers();
    roomLifecycle = {
      phase: "leaving",
      promise
    };
    (async () => {
      onBeforeLeave?.();
      reservedAdmissionUsers.clear();
      for (const id of getPeerIds(true)) hs.clearPeer(id, roomLeftErr);
      emitLeave();
      const leaveTargets = scaleProvider ? getDirectPeerIds(false).filter((id) => {
        const session = peerEntries.get(id)?.session;
        return session && session.phase !== "virtual-only" && session.transport.isOpen;
      }) : void 0;
      const hasOpenPeers = peerEntries.size > 0 && (!leaveTargets || leaveTargets.length > 0);
      const controller = new AbortController();
      if (hasOpenPeers) leaveAction.send("", {
        ...leaveTargets ? { target: leaveTargets } : {},
        signal: controller.signal
      }).catch(noOp2);
      if (scaleProvider) await scaleProvider.announceLeave();
      if (hasOpenPeers) await new Promise((res) => {
        setTimeout(res, leaveFlushGraceMs);
      });
      controller.abort();
      try {
        scaleProvider?.destroy();
        for (const flushNow of pendingFlushDestroys) flushNow();
        pendingFlushDestroys.clear();
        const allPeerIds = getPeerIds(true);
        for (const id of allPeerIds) {
          const cur = peerEntries.get(id);
          if (!cur) continue;
          const direct = cur.session.phase === "virtual-only" ? null : cur.session.peer;
          const virtual = hasVirtualSession(cur.session) ? cur.session.virtual : null;
          peerEntries.delete(id);
          direct?.destroy();
          virtual?.close?.();
        }
        peerEntries.clear();
        invalidateUsersSnapshot();
        for (const id of allPeerIds) clearSubsystems(id, roomLeftErr);
      } finally {
        roomLifecycle = {
          phase: "left",
          promise
        };
        for (const fn2 of [
          ...cleanups,
          mediaManager.clearListeners,
          clearActionListeners,
          () => stateMgr?.destroy()
        ]) fn2();
        try {
          unregisterBeforeUnloadCleanup();
        } finally {
          onSelfLeave();
        }
      }
    })().then(resolve, reject);
    return promise;
  };
  const pingAction = makeInternalRequestAction("ping");
  pingAction.onRequest(() => "");
  const signalAction = makeInternalAction("signal");
  const streamMetaAction = makeInternalAction("stream", { maxPayloadBytes: 65536 });
  const leaveAction = makeInternalAction("leave", {
    sendToPending: true,
    receiveWhilePending: true
  });
  const handshakeDataAction = makeInternalAction("hsdata", {
    sendToPending: true,
    receiveWhilePending: true,
    maxPayloadBytes: 65536
  });
  const handshakeReadyAction = makeInternalAction("hsready", {
    sendToPending: true,
    receiveWhilePending: true,
    maxPayloadBytes: 131072
  });
  const reservedAdmissionUsers = /* @__PURE__ */ new Map();
  const rejectedFullPeerUsers = createBoundedCache(256);
  const getUsersSet = (includeReserved = false, excludePeerId) => {
    const users = /* @__PURE__ */ new Set([getLocalUserId()]);
    for (const [pid, entry] of peerEntries) if (isActiveEntry(entry)) users.add(getPeerUserId(pid));
    if (includeReserved) {
      for (const [pid, uid] of reservedAdmissionUsers) if (pid !== excludePeerId) users.add(uid);
    }
    return users;
  };
  const isFullForPeer = (id, includeReserved = false) => {
    if (maxUsers === void 0 || isPeerActive(id)) return false;
    const users = getUsersSet(includeReserved, id);
    const candidateUid = peerEntries.get(id)?.userId ?? scaleProvider?.getPeerUserId(id) ?? rejectedFullPeerUsers.get(id) ?? id;
    return !users.has(candidateUid) && users.size >= maxUsers;
  };
  const canConnectPeer = (peerId) => {
    const knownUid = peerEntries.get(peerId)?.userId ?? scaleProvider?.getPeerUserId(peerId) ?? rejectedFullPeerUsers.get(peerId);
    return !isPeerBanned(getLocalSelfId()) && !isPeerBanned(peerId) && !(knownUid !== void 0 && isFullForPeer(peerId, true));
  };
  const rejectPeer = (id, peer, err) => {
    if (getDirectPeer(id, true) !== peer) return;
    const isBan = err === peerBannedMsg;
    const errObj = isBan ? peerBannedErr : roomFullErr;
    if (isBan) scaleProvider?.markPeerBanned(id);
    else {
      const knownUid = peerEntries.get(id)?.userId ?? scaleProvider?.getPeerUserId(id);
      if (knownUid) rejectedFullPeerUsers.set(id, knownUid);
    }
    const banReason = isBan ? rolesProvider?.getBanReason(getPeerUserId(id)) ?? rolesProvider?.getBanReason(id) : void 0;
    hs.clearPeer(id, errObj);
    stateMgr?.clearPeer(id);
    reservedAdmissionUsers.delete(id);
    handshakeReadyAction.send({
      ok: false,
      err,
      ...banReason !== void 0 ? { reason: banReason } : {}
    }, { target: id }).catch(noOp2).finally(() => {
      if (getDirectPeer(id, true) !== peer) return;
      exitPeer(id, peer, errObj);
    });
  };
  const tryAdmitPeer = (id, peer) => {
    if (isPeerBanned(id)) {
      rejectPeer(id, peer, peerBannedMsg);
      return false;
    }
    if (maxUsers === void 0 || isPeerActive(id)) return true;
    if (isFullForPeer(id, true)) {
      rejectPeer(id, peer, roomFullMsg);
      return false;
    }
    reservedAdmissionUsers.set(id, getPeerUserId(id));
    return true;
  };
  const clearPendingPeer = (id, reason) => {
    hs.clearPeer(id, reason);
    reservedAdmissionUsers.delete(id);
  };
  const deliverHandshakeReady = (data, id) => {
    if (data && typeof data === "object" && data.ok === true) {
      if (hs.getPeer(id) && !isDirectPeer(id) && !isPeerBanned(id) && !isFullForPeer(id)) {
        ensureStateManager().stageHandshakeUserState(id, data, () => {
          if (!isLeavingOrLeft() && hs.getPeer(id)) processHandshakeReady("", id);
        });
        return;
      }
      processHandshakeReady("", id);
      return;
    }
    processHandshakeReady(data, id);
  };
  const onPeerIdentityVerified = (peerId, verified, peer) => {
    if (peer && getDirectPeer(peerId, true) !== peer) return;
    const entry = peerEntries.get(peerId);
    if (!entry || !isPendingDirectSession(entry.session)) return;
    entry.userId = verified.userId;
    invalidateUsersSnapshot();
    if (isPeerBanned(peerId) || isPeerBanned(verified.userId)) {
      scaleProvider?.markPeerBanned(peerId);
      throw peerBannedErr;
    }
    const deferredReady = entry.deferredReady;
    delete entry.deferredReady;
    entry.session = {
      ...entry.session,
      verified: true
    };
    scaleProvider?.setPeerSignPublicKey(peerId, verified.peerPubKey);
    if (deferredReady !== void 0) queueMicrotask(() => {
      const cur = peerEntries.get(peerId);
      if (cur && isEntryVerified(cur) && (!peer || getDirectPeer(peerId, true) === peer)) deliverHandshakeReady(deferredReady, peerId);
    });
  };
  const internalKernel = {
    get selfId() {
      return getLocalSelfId();
    },
    appId,
    initialRoomId,
    password,
    ...maxUsers === void 0 ? {} : { maxUsers },
    getRoomId: () => effectiveRoomId,
    setEffectiveRoomId,
    getLocalEndpointIdentity: () => localEndpointP,
    getLocalUserIdentity: () => resolvedUserIdentityP,
    getPeerUserId,
    getKnownPeerUserId,
    getUserPeerIds,
    setPeerUserId,
    getActivePeerIds: () => getPeerIds(false),
    getDirectActivePeerIds: () => getDirectPeerIds(true),
    getAllPeerIds: () => getPeerIds(true),
    isPeerActive,
    getPeerHandle: getDirectPeer,
    kickPeer: (peerId, reason) => kickPeer(peerId, void 0, reason),
    emitError: emitRoomError,
    makeInternalAction,
    deliverRawData: (originPeerId, data) => {
      if (isPeerBanned(originPeerId)) return;
      handleData(originPeerId, data);
    },
    getRolesProvider: () => rolesProvider,
    getScaleProvider: () => scaleProvider,
    activateVirtualPeer: (peerId, transport) => {
      if (!canAcceptPeers() || isPeerBanned(peerId) || isFullForPeer(peerId, true)) {
        transport.close?.();
        return false;
      }
      if (isDirectPeer(peerId)) {
        transport.close?.();
        return true;
      }
      const existing = peerEntries.get(peerId);
      const wasActive = isActiveEntry(existing);
      const uid = existing?.userId ?? scaleProvider?.getPeerUserId(peerId) ?? peerId;
      const isFirst = !wasActive && countActivePeersForUser(uid, peerId) === 0;
      if (!existing) peerEntries.set(peerId, {
        session: {
          phase: "virtual-only",
          virtual: transport
        },
        userId: uid,
        emittedUserId: uid
      });
      else {
        existing.userId = uid;
        switch (existing.session.phase) {
          case "virtual-only":
            if (existing.session.virtual !== transport) existing.session.virtual.close?.();
            existing.session = {
              phase: "virtual-only",
              virtual: transport
            };
            break;
          case "virtual-upgrading":
            if (existing.session.virtual !== transport) existing.session.virtual.close?.();
            existing.session = {
              ...existing.session,
              virtual: transport
            };
            break;
          case "direct-pending":
            existing.session = {
              phase: "virtual-upgrading",
              virtual: transport,
              peer: existing.session.peer,
              transport: existing.session.transport,
              verified: existing.session.verified
            };
            existing.emittedUserId = uid;
            break;
          case "direct-active":
            break;
          default:
            unreachable(existing.session);
        }
      }
      invalidateUsersSnapshot();
      if (!wasActive) emitActivatedEvents(peerId, uid, isFirst);
      return true;
    },
    deactivateVirtualPeer: (peerId, reason) => {
      if (isDirectPeer(peerId)) return;
      const entry = peerEntries.get(peerId);
      if (!entry || !hasVirtualSession(entry.session)) return;
      const err = toError(reason, peerDisconnectedMsg);
      const uid = entry.emittedUserId ?? entry.userId ?? scaleProvider?.getPeerUserId(peerId) ?? peerId;
      const vt = entry.session.virtual;
      if (entry.session.phase === "virtual-upgrading") {
        entry.session = {
          phase: "direct-pending",
          peer: entry.session.peer,
          transport: entry.session.transport,
          verified: entry.session.verified
        };
        delete entry.emittedUserId;
      } else peerEntries.delete(peerId);
      vt.close?.();
      const isLast = countActivePeersForUser(uid, peerId) === 0;
      invalidateUsersSnapshot();
      if (!hasAnyPeer(peerId)) clearSubsystems(peerId, err);
      emitDeactivatedEvents(peerId, true, isLast, uid);
    },
    purgeBannedUserState: (userId) => {
      stateMgr?.purgeBannedUser(userId);
    },
    onRolesChanged: invalidateUsersSnapshot,
    onPeerActivated: (cb, options) => subPeerActivated(cb, options, () => getDirectPeerEntries(true)),
    onPeerDeactivated: subPeerDeactivated,
    onRoomIdChanged: subRoomIdChanged,
    onLeave: subLeave
  };
  const identityHandshake = createIdentityHandshake({
    endpointIdentityP: localEndpointP,
    appId,
    roomId: effectiveRoomIdP ?? initialRoomId,
    getUserIdentity: () => resolvedUserIdentityP,
    onVerified: onPeerIdentityVerified
  });
  const hs = createHandshakeManager({
    selfIdP: localSelfIdP,
    onPeerHandshake: identityHandshake.run,
    onHandshakeError: (peerId, reason) => {
      if (reason === peerBannedErr || isPeerBanned(peerId)) return;
      emitRoomError({
        code: "handshake-failed",
        peerId,
        message: toErrorMessage(reason, "handshake failed"),
        cause: reason
      });
    },
    deferResponderReady: maxUsers !== void 0,
    sendHandshakeData: (data, peerId, metadata) => handshakeDataAction.send(data, {
      target: peerId,
      ...metadata === void 0 ? {} : { metadata }
    }),
    sendHandshakeReady: (data, peerId) => handshakeReadyAction.send(data, { target: peerId }),
    onLocalHandshakePassed: (id, peer) => {
      if (isPeerBanned(id)) {
        rejectPeer(id, peer, peerBannedMsg);
        return false;
      }
      if (isFullForPeer(id)) {
        rejectPeer(id, peer, roomFullMsg);
        return false;
      }
      return true;
    },
    acquireAdmissionSlot: (id, peer) => {
      if (getDirectPeer(id, true) !== peer || isLeavingOrLeft()) return false;
      return tryAdmitPeer(id, peer);
    },
    beforeSendHandshakeReady: (id, peer) => getDirectPeer(id, true) === peer && !isPeerBanned(id) && stateMgr ? stateMgr.prepareHandshakeReady(id) : void 0,
    onActivate: (id, peer) => {
      if (isPeerBanned(id)) {
        reservedAdmissionUsers.delete(id);
        kickPeer(id, peer, peerBannedErr);
        return;
      }
      if (isFullForPeer(id)) {
        rejectPeer(id, peer, roomFullMsg);
        return;
      }
      const entry = peerEntries.get(id);
      reservedAdmissionUsers.delete(id);
      if (!entry || !isPendingDirectSession(entry.session) || entry.session.peer !== peer) return;
      const wasActive = entry.session.phase === "virtual-upgrading";
      const prevVirtual = entry.session.phase === "virtual-upgrading" ? entry.session.virtual : null;
      const uid = entry.userId ?? id;
      entry.userId = uid;
      delete entry.deferredReady;
      const isFirst = !wasActive && countActivePeersForUser(uid, id) === 0;
      entry.session = {
        phase: "direct-active",
        peer,
        transport: entry.session.transport
      };
      prevVirtual?.close?.();
      invalidateUsersSnapshot();
      scaleProvider?.addDirectPeer(id, peer);
      emitPeerActivated(id, peer);
      peer.setHandlers({ signal: (sdp) => {
        if (getDirectPeer(id, false) === peer) signalAction.send(sdp, { target: id }).catch(noOp2);
      } });
      if (!wasActive) {
        entry.emittedUserId = uid;
        emitActivatedEvents(id, uid, isFirst);
      } else {
        reconcileUserChangeOnActiveEntry(id, entry, uid);
        stateMgr?.onPeerJoined(id, uid, true);
      }
    },
    onFailure: (id, peer, reason) => {
      reservedAdmissionUsers.delete(id);
      if (reason === peerBannedErr) {
        rejectPeer(id, peer, peerBannedMsg);
        return;
      }
      kickPeer(id, peer, reason);
    }
  });
  let rolesApi;
  let scaleApi;
  let pluginSetupFailure = null;
  if (rolesSlot) try {
    const res = rolesSlot.setup(internalKernel, effectiveRoomIdP);
    rolesProvider = res.provider;
    rolesApi = res.api;
  } catch (err) {
    pluginSetupFailure = { error: err };
    failSetup({
      code: "plugin-failed",
      plugin: "roles",
      message: toErrorMessage(err, "roles setup failed"),
      cause: err
    });
  }
  if (scaleSlot && !pluginSetupFailure) try {
    const res = scaleSlot.setup(internalKernel);
    scaleProvider = res.provider;
    scaleApi = res.api;
  } catch (err) {
    pluginSetupFailure = { error: err };
    failSetup({
      code: "plugin-failed",
      plugin: "scale",
      message: toErrorMessage(err, "scale setup failed"),
      cause: err
    });
  }
  const roomReadyP = pluginSetupFailure ? Promise.reject(pluginSetupFailure.error) : all([
    localEndpointP,
    resolvedUserIdentityP,
    ...effectiveRoomIdP ? [effectiveRoomIdP] : []
  ]).then(noOp2);
  roomReadyP.catch(noOp2);
  if (scaleProvider && !pluginSetupFailure) ensureStateManager();
  const processHandshakeReady = (data, id) => {
    if (isLeavingOrLeft()) return;
    if (data && typeof data === "object" && data.ok === false) {
      if (!hs.getPeer(id) || isDirectPeer(id)) return;
      if (data.err === "room full") {
        hs.clearPeer(id, roomFullErr);
        emitRoomError({
          code: "room-full",
          peerId: id,
          message: roomFullMsg
        });
        exitPeer(id, getDirectPeer(id, true), roomFullErr);
        return;
      }
      if (data.err === "peer banned") {
        const reason = typeof data.reason === "string" && data.reason.length <= 512 ? data.reason : void 0;
        hs.clearPeer(id, peerBannedErr);
        emitRoomError(mkBannedErr(reason, id));
        kickPeer(id, getDirectPeer(id, true), peerBannedErr);
        return;
      }
    }
    hs.receiveReady(id);
  };
  signalAction.onMessage((sdp, { peerId: id }) => {
    getDirectPeer(id, false)?.signal(sdp);
  });
  streamMetaAction.onMessage((meta, { peerId: id }) => {
    mediaManager.receiveStreamMeta(meta, id);
  });
  leaveAction.onMessage((_, { peerId: id }) => exitPeer(id, void 0, peerLeftRoomErr));
  handshakeDataAction.onMessage((data, { peerId: id, metadata }) => {
    if (!isLeavingOrLeft()) hs.receiveData(data, id, metadata);
  });
  handshakeReadyAction.onMessage((data, { peerId: id }) => {
    if (isLeavingOrLeft()) return;
    const entry = peerEntries.get(id);
    if (!entry || !isEntryVerified(entry)) {
      if (entry && isPendingDirectSession(entry.session) && !entry.session.verified && hs.getPeer(id)) entry.deferredReady = data;
      return;
    }
    deliverHandshakeReady(data, id);
  });
  onPeer((peer, id) => {
    if (!canAcceptPeers()) {
      peer.destroy();
      return;
    }
    if (!canConnectPeer(id)) {
      peer.destroy();
      return;
    }
    const existing = peerEntries.get(id);
    if (existing) switch (existing.session.phase) {
      case "virtual-only":
        stateMgr?.clearPeer(id);
        break;
      case "direct-pending":
      case "virtual-upgrading": {
        const existingDirect = existing.session.peer;
        if (existingDirect === peer) return;
        const replacedErr = mkErr("peer replaced");
        existingDirect.destroy();
        clearPendingPeer(id, replacedErr);
        stateMgr?.clearPeer(id);
        const ex = peerEntries.get(id);
        if (ex && getDirectPeer(id, true) === existingDirect) resetDirectSessionOnEntry(id, ex);
        break;
      }
      case "direct-active": {
        const existingDirect = existing.session.peer;
        if (existingDirect === peer) return;
        const replacedErr = mkErr("peer replaced");
        existingDirect.destroy();
        clearPendingPeer(id, replacedErr);
        const [wasActive, isLast, uid] = removePeerEntry(id);
        clearSubsystems(id, replacedErr);
        emitDeactivatedEvents(id, wasActive, isLast, uid);
        scaleProvider?.removeDirectPeer(id, existingDirect, replacedErr);
        break;
      }
      default:
        unreachable(existing.session);
    }
    const transport = createDirectPeerTransport(peer, () => {
      const curSession = peerEntries.get(id)?.session;
      return Boolean(curSession && curSession.phase !== "virtual-only" && curSession.transport === transport);
    });
    const existingEntry = peerEntries.get(id);
    if (existingEntry?.session.phase === "virtual-only") {
      delete existingEntry.deferredReady;
      existingEntry.session = {
        phase: "virtual-upgrading",
        virtual: existingEntry.session.virtual,
        peer,
        transport,
        verified: false
      };
    } else peerEntries.set(id, { session: {
      phase: "direct-pending",
      peer,
      transport,
      verified: false
    } });
    hs.addPeer(id, peer);
    peer.setHandlers({
      data: (d) => {
        if (getDirectPeer(id, true) === peer && !isPeerBanned(id)) {
          if (!scaleProvider?.handleFrame(id, d)) handleData(id, d);
        }
      },
      stream: (stream) => {
        if (!isPeerBanned(id)) mediaManager.receiveRemoteStream(id, stream);
      },
      close: () => exitPeer(id, peer, peerDisconnectedErr),
      error: (err) => {
        logErr("peer", err);
        if (getDirectPeer(id, true) === peer) reportPeerError(id, err);
        exitPeer(id, peer, err);
      }
    });
    hs.start(id, peer);
  });
  if (isBrowser) unregisterBeforeUnloadCleanup = registerBeforeUnloadCleanup(() => {
    leave().catch(noOp2);
  });
  const roomInstance = {
    ready: roomReadyP,
    makeAction,
    makeState: ((namespace, initialValue, config) => ensureStateManager().makeState(namespace, initialValue, config)),
    makeUserState: ((namespace, initialValue, config) => ensureStateManager().makeUserState(namespace, initialValue, config)),
    leave,
    ping: async (target) => {
      const start = Date.now();
      await pingAction.request("", { target });
      return Date.now() - start;
    },
    getSelf: async () => {
      const [user, info] = await awaitSelfState();
      return {
        peerId: getLocalSelfId(),
        userId: user.userId,
        identityPersistence: user.persistence ?? "none",
        roomId: info?.roomId ?? effectiveRoomId,
        baseRoomId: info?.baseRoomId ?? initialRoomId,
        isAdmin: info?.isAdmin ?? false,
        roles: info?.roles ?? []
      };
    },
    getPeers: () => fromEntries(getPeerIds(false).map((id) => {
      const directPeer = getDirectPeer(id, false);
      const direct = Boolean(directPeer);
      return [id, {
        userId: getPeerUserId(id),
        connection: directPeer ? directPeer.connection : null,
        direct,
        hops: direct ? 1 : scaleProvider?.getRoute(id)?.hops ?? 2,
        roles: [...getPeerRoles(id)]
      }];
    })),
    getUsers: () => {
      if (cachedUsersSnapshot) return cachedUsersSnapshot;
      const localUid = getLocalUserId();
      const raw = {};
      for (const peerId of getPeerIds(false)) {
        const userId = getPeerUserId(peerId);
        if (localUid && userId === localUid) continue;
        (raw[userId] ??= {
          peerIds: [],
          roles: getPeerRoles(userId)
        }).peerIds.push(peerId);
      }
      const frozen = {};
      for (const [uid, info] of entries(raw)) frozen[uid] = Object.freeze({
        peerIds: Object.freeze(info.peerIds),
        roles: Object.isFrozen(info.roles) ? info.roles : Object.freeze([...info.roles])
      });
      cachedUsersSnapshot = Object.freeze(frozen);
      return cachedUsersSnapshot;
    },
    addStream: (stream, options = {}) => mediaManager.addStream(stream, options, streamMetaAction.send),
    removeStream: (stream, options = {}) => {
      mediaManager.removeStream(stream, options.target);
    },
    replaceTrack: (oldTrack, newTrack, options = {}) => mediaManager.replaceTrack(oldTrack, newTrack, options.target),
    ...rolesApi,
    ...scaleApi,
    onPeerJoin: (handler, options) => subPeerJoin(handler, options, () => getPeerIds(false).map((peerId) => [{
      peerId,
      userId: getPeerUserId(peerId),
      roles: [...getPeerRoles(peerId)]
    }])),
    onPeerLeave: subPeerLeave,
    onUserJoin: (handler, options) => subUserJoin(handler, options, () => {
      const localUid = getLocalUserId();
      const items = [];
      const seenUsers = /* @__PURE__ */ new Set();
      for (const peerId of getPeerIds(false)) {
        const userId = getPeerUserId(peerId);
        if ((!localUid || userId !== localUid) && !seenUsers.has(userId)) {
          seenUsers.add(userId);
          items.push([{
            userId,
            peerId,
            roles: [...getPeerRoles(peerId)]
          }]);
        }
      }
      return items;
    }),
    onUserLeave: subUserLeave,
    onPeerStream: mediaManager.onPeerStream,
    onError: subError
  };
  lockMethods(roomInstance, [
    "onPeerJoin",
    "onPeerLeave",
    "onUserJoin",
    "onUserLeave",
    "onPeerStream",
    "onError",
    ...rolesApi ? ["onRoleChange"] : []
  ]);
  return [roomInstance, {
    localEndpointP,
    effectiveRoomIdP,
    hasSetupFailed: () => didReportSetupError,
    getScaleProvider: () => scaleProvider,
    setOnScaleTargetsChanged: (cb) => {
      scaleProvider?.setOnTargetsChanged(cb);
    },
    canConnectPeer,
    emitError: (err) => {
      if (!isLeavingOrLeft()) emitError(err);
    }
  }];
};

// ../node_modules/@trystero-p2p/core/dist/strategy.mjs
var announceIntervalMs = 5333;
var announceWarmupIntervalsMs = [
  233,
  533,
  1333
];
var mergeDefaultConfig = (defaults, overrides) => {
  const merged = { ...defaults };
  for (const [k, v] of entries(overrides)) if (v !== void 0) merged[k] = v;
  return merged;
};
var getOrCreateAppMap = (map, appId) => {
  let appMap = map.get(appId);
  if (!appMap) {
    appMap = /* @__PURE__ */ new Map();
    map.set(appId, appMap);
  }
  return appMap;
};
var strategy_default = ({ defaultConfig, init, subscribe, announce }) => {
  const clientId = createIdentityClientId();
  const roomRegistry = /* @__PURE__ */ new Map();
  return ((config, roomId, ...extra) => {
    if (!config) throw mkErr("config map required");
    if (extra.length > 0 && extra[0] !== void 0) throw mkErr("joinRoom takes 2 arguments; register error listeners via room.onError(fn)");
    const effectiveConfig = defaultConfig ? mergeDefaultConfig(defaultConfig, config) : config;
    const { appId } = effectiveConfig;
    if (!appId) throw requiredErr("appId");
    if (!roomId) throw requiredErr("roomId");
    if (effectiveConfig.maxReceiveBytes !== void 0 && !isPosSafeInt(effectiveConfig.maxReceiveBytes)) throw posSafeIntErr("maxReceiveBytes");
    if (effectiveConfig.maxUsers !== void 0 && !isPosSafeInt(effectiveConfig.maxUsers)) throw posSafeIntErr("maxUsers");
    validateIdentityConfig(effectiveConfig);
    const existingSlot = roomRegistry.get(appId)?.get(roomId);
    if (existingSlot?.phase === "occupied") throw mkErr(`already joined room "${roomId}" for appId "${appId}"`);
    if (existingSlot?.phase === "leaving") existingSlot.finalizeCleanup();
    let roomState = { phase: "active" };
    let relayHealthState = "unconfirmed";
    let effectiveRoomId = roomId;
    let resolvedSelfId;
    let onPeerConnect = noOp2;
    let reannounceAfterDisconnect = noOp2;
    let stopRelays = noOp2;
    const isRoomInactive = () => roomState.phase !== "active";
    const peerStates = /* @__PURE__ */ new Map();
    const announceIntervals = [];
    const topicFor = (rid) => topicPath(libName, appId, rid);
    const deleteRegistrySlotMatching = (predicate) => {
      const appMap = roomRegistry.get(appId);
      if (!appMap) return;
      const initialSlot = appMap.get(roomId);
      if (initialSlot && predicate(initialSlot)) appMap.delete(roomId);
      if (effectiveRoomId !== roomId) {
        const effectiveSlot = appMap.get(effectiveRoomId);
        if (effectiveSlot && predicate(effectiveSlot)) appMap.delete(effectiveRoomId);
      }
      if (appMap.size === 0) roomRegistry.delete(appId);
    };
    const cleanupRoom = () => {
      if (roomState.phase === "left") return;
      roomState = {
        phase: "left",
        relaysStopped: false
      };
      onPeerConnect = noOp2;
      deleteRegistrySlotMatching((slot) => slot.phase === "occupied" && slot.room === joinedRoom || slot.phase === "leaving" && slot.finalizeCleanup === cleanupRoom);
      for (const state of peerStates.values()) {
        if (state.connectedPeer && !state.connectedPeer.isDead) state.connectedPeer.destroy();
        if (state.answeringPeer && !state.answeringPeer.isDead) state.answeringPeer.destroy();
        resetOfferState(state);
        resetAnsweringState(state);
        state.connection = { phase: "disconnected" };
      }
      peerStates.clear();
      stopRelays();
    };
    const cancelAllAnnounceTimers = (slots) => {
      for (const slot of slots) if (slot.announce.phase === "active") slot.announce.timer = resetTimer(slot.announce.timer);
    };
    let relaySlots = [];
    const [joinedRoom, bridge] = createRoomWithBridge((f) => {
      onPeerConnect = f;
    }, (id, shouldReannounce = true) => {
      if (roomState.phase === "left") return;
      const state = peerStates.get(id);
      if (state?.connectedPeer) detachConnectedPeer(state, state.connectedPeer);
      prunePeerStates(peerStates);
      if (shouldReannounce) reannounceAfterDisconnect();
    }, cleanupRoom, {
      clientId,
      appId,
      roomId,
      ...effectiveConfig.password === void 0 ? {} : { password: effectiveConfig.password },
      ...effectiveConfig.maxUsers === void 0 ? {} : { maxUsers: effectiveConfig.maxUsers },
      ...effectiveConfig.use === void 0 ? {} : { use: effectiveConfig.use },
      ...effectiveConfig.identity === void 0 ? {} : { identity: effectiveConfig.identity },
      ...effectiveConfig.maxReceiveBytes === void 0 ? {} : { maxReceiveBytes: effectiveConfig.maxReceiveBytes },
      onBeforeLeave: () => {
        if (roomState.phase === "active") roomState = { phase: "leaving-flush" };
        cancelAllAnnounceTimers(relaySlots);
        const appSlots = getOrCreateAppMap(roomRegistry, appId);
        const leavingSlot = {
          phase: "leaving",
          finalizeCleanup: cleanupRoom
        };
        const curInitial = appSlots.get(roomId);
        if (!curInitial || curInitial.phase !== "occupied" || curInitial.room === joinedRoom) appSlots.set(roomId, leavingSlot);
        if (effectiveRoomId !== roomId) {
          const curEffective = appSlots.get(effectiveRoomId);
          if (!curEffective || curEffective.phase !== "occupied" || curEffective.room === joinedRoom) appSlots.set(effectiveRoomId, leavingSlot);
        }
      }
    });
    try {
      const selfIdP = bridge.localEndpointP.then((ep) => ep.peerId);
      selfIdP.catch(noOp2);
      const emitError = (error) => {
        if (roomState.phase !== "left") bridge.emitError(error);
      };
      const strategyContext = {
        config: effectiveConfig,
        appId,
        roomId,
        peerId: ""
      };
      const effectiveRoomIdP = bridge.effectiveRoomIdP?.then((rid) => {
        effectiveRoomId = rid;
        strategyContext.roomId = rid;
        if (rid !== roomId && roomState.phase === "active") {
          const appSlots = getOrCreateAppMap(roomRegistry, appId);
          const existingEffective = appSlots.get(rid);
          if (existingEffective?.phase === "leaving") existingEffective.finalizeCleanup();
          if (!appSlots.has(rid)) appSlots.set(rid, {
            phase: "occupied",
            room: joinedRoom
          });
        }
        return rid;
      });
      effectiveRoomIdP?.catch(noOp2);
      const whenRoomId = (fn2) => {
        const p = effectiveRoomIdP ? effectiveRoomIdP.then(fn2) : fn2(roomId);
        p.catch(noOp2);
        return p;
      };
      const rootTopicP = whenRoomId((rid) => hashTopic(topicFor(rid)));
      const selfTopicP = all([effectiveRoomIdP ?? Promise.resolve(roomId), selfIdP]).then(([rid, peerId]) => {
        resolvedSelfId = peerId;
        strategyContext.peerId = peerId;
        return hashTopic(topicPath(topicFor(rid), peerId));
      });
      selfTopicP.catch(noOp2);
      const key = whenRoomId((rid) => genKey(effectiveConfig.password ?? "", appId, rid));
      const withKey = (f) => async (signal, peerId, offerId) => ({
        type: signal.type,
        sdp: await f(key, signal.sdp, buildSignalAad(signal.type, peerId, offerId))
      });
      const toPlain = withKey(decrypt);
      const toCipher = withKey(encrypt);
      let disconnectReannounceEnabled = false;
      let disconnectReannounceQueued = false;
      const { checkout: checkoutOffers, getOffers, claimLeased: claimLeasedOffer, reclaimLeased: reclaimLeasedOffer, destroy: destroyOffers } = createOfferManager(() => peer_default(true, effectiveConfig));
      const encryptOffer = async (peer, peerId, offerId) => {
        const plainOffer = await peer.getOffer();
        if (!plainOffer || plainOffer.type !== "offer") throw mkErr("failed to get offer for peer");
        return (await toCipher(plainOffer, peerId, offerId)).sdp;
      };
      const connectPeer = (peer, peerId) => {
        if (isRoomInactive()) {
          peer.destroy();
          return;
        }
        const state = getState(peerStates, peerId);
        if (state.connectedPeer && state.connectedPeer !== peer) {
          if (getConnectedPeerHealth(state.connectedPeer) !== "stale") {
            peer.destroy();
            return;
          }
          clearConnectedPeer(state);
        }
        markPeerConnected(state, peer);
        onPeerConnect(peer, peerId);
        resetOfferState(state);
        if (peer.isDead && state.connectedPeer === peer) {
          detachConnectedPeer(state, peer);
          prunePeerStates(peerStates);
        }
      };
      const isPassive = Boolean(effectiveConfig.passive);
      let syncOverlayNeighbors = noOp2;
      let requeueAnnounce = noOp2;
      reannounceAfterDisconnect = () => {
        syncOverlayNeighbors();
        if (isPassive || !disconnectReannounceEnabled || disconnectReannounceQueued) return;
        disconnectReannounceQueued = true;
        queueMicrotask(() => {
          disconnectReannounceQueued = false;
          if (roomState.phase === "active") requeueAnnounce();
        });
      };
      const disconnectPeer = (peer, peerId) => {
        if (roomState.phase === "left") return;
        const state = peerStates.get(peerId);
        if (state?.connectedPeer === peer) {
          clearConnectedPeer(state);
          prunePeerStates(peerStates);
          reannounceAfterDisconnect();
        }
      };
      const { handleMessage, dialPeer } = createSignalHandler({
        appId,
        getRoomId: () => effectiveRoomId,
        config: effectiveConfig,
        peerStates,
        getRootTopicPlaintext: () => topicFor(effectiveRoomId),
        rootTopicP,
        selfTopicP,
        toPlain,
        toCipher,
        isLeaving: isRoomInactive,
        onError: emitError,
        checkoutOffers,
        claimLeasedOffer,
        reclaimLeasedOffer,
        encryptOffer,
        initPeer: peer_default,
        connectPeer,
        disconnectPeer,
        announceIntervals,
        announceIntervalMs,
        getSelfIdNow: () => resolvedSelfId,
        selfIdP,
        onPeerDiscovered: (peerId) => {
          if (bridge.canConnectPeer(peerId) && bridge.getScaleProvider()?.notePeerDiscovered(peerId)) syncOverlayNeighbors();
        },
        shouldConnectPeer: (peerId, direction) => bridge.canConnectPeer(peerId) && (bridge.getScaleProvider()?.shouldConnectPeer(peerId, direction) ?? true)
      });
      syncOverlayNeighbors = () => {
        const scaleProvider = bridge.getScaleProvider();
        if (isRoomInactive() || isPassive || !scaleProvider) return;
        for (const targetId of scaleProvider.getTargetNeighbors()) dialPeer(targetId);
      };
      const initRes = init(effectiveConfig);
      relaySlots = (Array.isArray(initRes) ? initRes : [initRes]).map((rawItem) => {
        const relayP = Promise.resolve(rawItem);
        relayP.catch(noOp2);
        return {
          rawItem,
          relayP,
          leaseReleased: false,
          subscription: { phase: "booting" },
          announce: { phase: "waiting" },
          gen: 0,
          intervalMs: announceIntervalMs,
          attempts: 0,
          errors: 0,
          initial: "pending"
        };
      });
      const releaseSlotLease = (slot) => {
        if (!slot.leaseReleased) {
          slot.leaseReleased = true;
          releaseRelayLease(slot.rawItem);
        }
      };
      stopRelays = () => {
        if (roomState.phase === "left" && roomState.relaysStopped) return;
        roomState = {
          phase: "left",
          relaysStopped: true
        };
        cancelAllAnnounceTimers(relaySlots);
        for (const slot of relaySlots) {
          const prevSub = slot.subscription;
          slot.subscription = { phase: "closed" };
          slot.gen += 1;
          slot.announce = { phase: "closed" };
          if (prevSub.phase === "subscribed") prevSub.unsub();
          if (prevSub.phase !== "subscribing") releaseSlotLease(slot);
        }
        destroyOffers();
      };
      const totalRelays = relaySlots.length;
      const reportAllRelaysFailed = (cause) => {
        if (relayHealthState === "error-reported" || bridge.hasSetupFailed() || isRoomInactive()) return;
        relayHealthState = "error-reported";
        queueMicrotask(() => {
          if (!isRoomInactive() && !bridge.hasSetupFailed()) emitError({
            code: "relay-failed",
            message: toErrorMessage(cause, "all signaling relays failed"),
            appId,
            roomId: effectiveRoomId,
            ...cause !== void 0 ? { cause } : {}
          });
        });
      };
      const maybeReportAllBootFailed = (err) => {
        if (relayHealthState === "unconfirmed" && totalRelays > 0 && relaySlots.every((s) => s.subscription.phase === "boot-failed")) reportAllRelaysFailed(err);
      };
      const markRelayBootFailed = (slot, err) => {
        switch (slot.subscription.phase) {
          case "booting":
          case "subscribing":
            slot.subscription = { phase: "boot-failed" };
            maybeReportAllBootFailed(err);
            return;
          case "subscribed":
          case "closed":
          case "boot-failed":
            return;
          default:
            unreachable(slot.subscription);
        }
      };
      relaySlots.forEach((slot) => {
        const getInitialFailure = slot.relayP[socketInitialFailureSymbol];
        if (typeof getInitialFailure === "function") getInitialFailure().then((err) => {
          if (err) markRelayBootFailed(slot, err);
        });
      });
      const unsubFns = relaySlots.map(async (slot, i) => {
        let rootTopic;
        let selfTopic;
        try {
          [rootTopic, selfTopic] = await all([rootTopicP, selfTopicP]);
        } catch {
          slot.subscription = { phase: "closed" };
          releaseSlotLease(slot);
          return noOp2;
        }
        if (isRoomInactive()) {
          slot.subscription = { phase: "closed" };
          releaseSlotLease(slot);
          return noOp2;
        }
        let relay;
        try {
          relay = await slot.relayP;
        } catch (err) {
          markRelayBootFailed(slot, err);
          releaseSlotLease(slot);
          return noOp2;
        }
        if (isRoomInactive()) {
          slot.subscription = { phase: "closed" };
          releaseSlotLease(slot);
          return noOp2;
        }
        slot.subscription = { phase: "subscribing" };
        try {
          const unsub = await subscribe(relay, rootTopic, selfTopic, handleMessage(i), (n) => selfIdP.then((sid) => getOffers(n, (peer, offerId) => encryptOffer(peer, sid, offerId))), strategyContext);
          const isClosedAfterAwait = (s) => s.subscription.phase === "closed";
          if (isRoomInactive() || isClosedAfterAwait(slot)) {
            unsub();
            slot.subscription = { phase: "closed" };
            releaseSlotLease(slot);
            return noOp2;
          }
          slot.subscription = {
            phase: "subscribed",
            unsub
          };
          if (relayHealthState === "unconfirmed") relayHealthState = "healthy";
          return unsub;
        } catch (err) {
          slot.subscription = { phase: "boot-failed" };
          releaseSlotLease(slot);
          maybeReportAllBootFailed(err);
          return noOp2;
        }
      });
      if (!isPassive) all([rootTopicP, selfTopicP]).then(([rootTopic, selfTopic]) => {
        if (isRoomInactive()) return;
        const isSlotActive = (slot, gen) => !isRoomInactive() && slot.announce.phase === "active" && slot.gen === gen;
        const queueAnnounce = async (relay, slot, i, gen) => {
          if (!isSlotActive(slot, gen)) return;
          let announceResult = void 0;
          const isInitial = slot.initial === "pending";
          try {
            announceResult = await announce(relay, rootTopic, selfTopic, strategyContext);
            slot.errors = 0;
            if (isInitial) slot.initial = "succeeded";
          } catch (error) {
            if (isRoomInactive() || slot.announce.phase === "closed") return;
            if (slot.errors === 0 && effectiveConfig.relayConfig?.warnOnRelayFailure !== false) warn(`announce failed - ${toErrorMessage(error, "")}`);
            slot.errors += 1;
            if (isInitial) {
              slot.initial = "failed";
              const anyInitialSucceeded = relaySlots.some((s) => s.initial === "succeeded");
              const allSettledOrBootFailed = totalRelays > 0 && relaySlots.every((s) => s.subscription.phase === "boot-failed" || s.announce.phase !== "waiting" && s.initial !== "pending");
              if (!anyInitialSucceeded && allSettledOrBootFailed) reportAllRelaysFailed(error);
            }
          }
          if (!isSlotActive(slot, gen)) return;
          if (typeof announceResult === "number") {
            announceIntervals[i] = announceResult;
            slot.intervalMs = announceResult;
          } else if (typeof announceResult === "object" && announceResult !== null) {
            if ("stopAnnouncing" in announceResult) {
              slot.announce = { phase: "closed" };
              return;
            }
            slot.intervalMs = announceResult.nextAnnounceMs;
            disconnectReannounceEnabled ||= announceResult.reannounceOnDisconnect === true;
          }
          const attempt = slot.attempts++;
          const warmupDelay = announceWarmupIntervalsMs[attempt] ?? (attempt === 3 && typeof announceResult === "object" ? announceIntervalMs : void 0);
          const delayMs = typeof warmupDelay === "number" ? Math.min(slot.intervalMs, warmupDelay) : slot.intervalMs;
          const timer = setTimeout(() => {
            if (slot.announce.phase === "active" && slot.announce.timer === timer) slot.announce.timer = null;
            queueAnnounce(relay, slot, i, gen);
          }, delayMs);
          unrefTimer(timer);
          if (slot.announce.phase === "active") slot.announce.timer = timer;
          else clearTimeout(timer);
        };
        requeueAnnounce = () => {
          cancelAllAnnounceTimers(relaySlots);
          relaySlots.forEach((slot, i) => {
            if (slot.subscription.phase !== "subscribed" || slot.announce.phase === "closed") return;
            const nextGen = ++slot.gen;
            slot.attempts = 0;
            slot.announce = {
              phase: "active",
              timer: null
            };
            slot.relayP.then((relay) => {
              if (relay && isSlotActive(slot, nextGen)) queueAnnounce(relay, slot, i, nextGen);
            }, noOp2);
          });
        };
        unsubFns.forEach((didSub, i) => {
          const slot = relaySlots[i];
          if (!slot) return;
          didSub.then((cleanup) => {
            if (isRoomInactive() || cleanup === noOp2 || slot.announce.phase !== "waiting") return;
            const { gen } = slot;
            slot.announce = {
              phase: "active",
              timer: null
            };
            slot.relayP.then((relay) => {
              if (relay && isSlotActive(slot, gen)) queueAnnounce(relay, slot, i, gen);
            }, noOp2);
          }, noOp2);
        });
      }, noOp2);
      bridge.setOnScaleTargetsChanged((targetIds) => {
        if (!isRoomInactive() && !isPassive) for (const targetId of targetIds) dialPeer(targetId);
      });
      getOrCreateAppMap(roomRegistry, appId).set(roomId, {
        phase: "occupied",
        room: joinedRoom
      });
      return joinedRoom;
    } catch (err) {
      roomState = {
        phase: "left",
        relaysStopped: false
      };
      stopRelays();
      joinedRoom.leave().catch(noOp2);
      throw err;
    }
  });
};

// ../node_modules/@trystero-p2p/core/dist/topic-strategy.mjs
var defaultSteadyAnnounceIntervalMs = 6e4;
var makeTopicContext = (context, kind, rootTopic, selfTopic) => ({
  kind,
  appId: context.appId,
  roomId: context.roomId,
  rootTopic,
  selfTopic,
  peerId: context.peerId
});
var topic_strategy_default = ({ defaultConfig, steadyAnnounceIntervalMs: steadyAnnounceIntervalMs2 = defaultSteadyAnnounceIntervalMs, reannounceOnDisconnect = true, init, subscribeTopic, publishTopic }) => strategy_default({
  ...defaultConfig === void 0 ? {} : { defaultConfig },
  init,
  subscribe: async (relay, rootTopic, selfTopic, onMessage, _getOffers, context) => {
    let closed = false;
    const signalPeer = (peerTopic, signal) => {
      if (closed) return;
      try {
        Promise.resolve(publishTopic(relay, peerTopic, signal, makeTopicContext(context, "signal", rootTopic, selfTopic))).catch(noOp2);
      } catch {
      }
    };
    const forwardMessage = (topic, msg) => {
      if (!closed) return onMessage(topic, msg, signalPeer);
    };
    const selfCleanup = await subscribeTopic(relay, selfTopic, forwardMessage, makeTopicContext(context, "self", rootTopic, selfTopic));
    let rootCleanup;
    try {
      rootCleanup = await subscribeTopic(relay, rootTopic, forwardMessage, makeTopicContext(context, "root", rootTopic, selfTopic));
    } catch (err) {
      closed = true;
      selfCleanup();
      throw err;
    }
    return () => {
      if (closed) return;
      closed = true;
      selfCleanup();
      rootCleanup();
    };
  },
  announce: async (relay, rootTopic, selfTopic, context) => {
    const result = await publishTopic(relay, rootTopic, { peerId: context.peerId }, makeTopicContext(context, "announce", rootTopic, selfTopic));
    if (typeof result === "number") return result;
    if (typeof result === "object" && result !== null) {
      if ("stopAnnouncing" in result) return result;
      return {
        nextAnnounceMs: result.nextAnnounceMs ?? steadyAnnounceIntervalMs2,
        reannounceOnDisconnect: result.reannounceOnDisconnect ?? reannounceOnDisconnect
      };
    }
    return {
      nextAnnounceMs: steadyAnnounceIntervalMs2,
      reannounceOnDisconnect
    };
  }
});

// ../node_modules/@noble/secp256k1/index.js
var freeze = Object.freeze;
var P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
var N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
var Gx = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
var Gy = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;
var secp256k1_CURVE = freeze({
  p: P,
  n: N,
  h: 1n,
  a: 0n,
  b: 7n,
  Gx,
  Gy
});
var L = 32;
var isBytes = (a) => {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && a.BYTES_PER_ELEMENT === 1;
};
var abytes = (value, length, title = "") => {
  if (isBytes(value) && (length === void 0 || value.length === length))
    return value;
  const bytes = isBytes(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
  const message = (title ? `"${title}" ` : "") + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes)
    throw new TypeError(message);
  throw new RangeError(message);
};
var abool = (value, title) => {
  if (typeof value !== "boolean")
    throw new TypeError(`"${title}" expected boolean, got type=${typeof value}`);
  return value;
};
var cloneBytes = (value) => Uint8Array.from(value);
var snapshotBytes = (value, title, length) => cloneBytes(abytes(value, length, title));
var padh = (n, pad) => n.toString(16).padStart(pad, "0");
var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => padh(i, 2));
var bytesToHex = (bytes) => {
  const batch = [];
  let hex = "";
  for (const byte of abytes(bytes)) {
    batch.push(hexes[byte]);
    if (batch.length === 4096) {
      hex += batch.join("");
      batch.length = 0;
    }
  }
  return hex + batch.join("");
};
var hexToBytes = (hex) => {
  const e = "hex invalid";
  if (typeof hex !== "string")
    throw new TypeError(e);
  if (hex.length % 2 || !/^[\da-f]*$/i.test(hex))
    throw new RangeError(e);
  const array = new Uint8Array(hex.length / 2);
  for (let ai = 0, hi = 0; ai < array.length; ai++, hi += 2) {
    const n12 = hex.charCodeAt(hi);
    const n2 = hex.charCodeAt(hi + 1);
    array[ai] = ((n12 & 15) + (n12 >> 6) * 9) * 16 + (n2 & 15) + (n2 >> 6) * 9;
  }
  return array;
};
var subtle = () => {
  const s = globalThis?.crypto?.subtle;
  if (s)
    return s;
  throw new Error("crypto.subtle must be defined, consider polyfill");
};
var concatBytes = (...arrays) => {
  let sum = 0;
  for (const a of arrays)
    sum += abytes(a).length;
  const res = new Uint8Array(sum);
  let pad = 0;
  for (const a of arrays) {
    res.set(a, pad);
    pad += a.length;
  }
  return res;
};
var randomBytes = (len = L) => {
  if (typeof len !== "number")
    throw new TypeError('"len" expected number, got ' + typeof len);
  if (!Number.isSafeInteger(len) || len < 0)
    throw new RangeError('"len" expected non-negative safe integer, got ' + len);
  const c = globalThis?.crypto;
  if (typeof c?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined, consider polyfill");
  return c.getRandomValues(new Uint8Array(len));
};
var big = BigInt;
var arange = (n, min2, max, msg = "bad number: out of range") => {
  if (typeof n !== "bigint")
    throw new TypeError("bad number: expected bigint, got " + typeof n);
  if (min2 <= n && n < max)
    return n;
  throw new RangeError(msg);
};
var M = (a, b = P) => (a %= b) >= 0n ? a : b + a;
var modN = (a) => M(a, N);
var invert = (number, modulo) => {
  if (number === 0n)
    throw new Error("invert: expected non-zero number");
  if (modulo <= 1n)
    throw new Error("invert: expected modulus > 1, got " + modulo);
  let a = M(number, modulo);
  let b = modulo;
  let x2 = 0n, u = 1n;
  while (a !== 0n) {
    const q = b / a;
    const r = b - a * q;
    const m = x2 - u * q;
    b = a, a = r, x2 = u, u = m;
  }
  const gcd = b;
  if (gcd !== 1n)
    throw new Error("invert: does not exist");
  return M(x2, modulo);
};
var _hash = (name2) => {
  const fn2 = hashes[name2];
  if (typeof fn2 !== "function")
    throw new Error("hashes." + name2 + " not set");
  return fn2;
};
var callHash = (name2, a, b) => abytes(_hash(name2)(a, b), L, "digest");
var callHashAsync = async (name2, a, b) => abytes(await _hash(name2)(a, b), L, "digest");
var apoint = (p) => {
  if (p instanceof Point)
    return p;
  throw new TypeError("Point expected");
};
var E_BADPOINT = "bad point: not on curve";
var koblitz = (x2) => M(M(x2 * x2) * x2 + 7n);
var FpIsValid = (n) => arange(n, 0n, P);
var FpIsValidNot0 = (n) => arange(n, 1n, P);
var FnIsValidNot0 = (n) => arange(n, 1n, N);
var isEven = (y) => !(y & 1n);
var getPrefix = (y) => Uint8Array.of(isEven(y) ? 2 : 3);
var lift_x = (x2) => {
  const c = koblitz(FpIsValidNot0(x2));
  let r = 1n;
  for (let num = c, e = (P + 1n) / 4n; e > 0n; e >>= 1n) {
    if (e & 1n)
      r = r * num % P;
    num = num * num % P;
  }
  if (M(r * r) !== c)
    throw new Error("sqrt invalid");
  return new Point(x2, isEven(r) ? r : M(-r), 1n);
};
var Point = class _Point {
  static BASE;
  static ZERO;
  X;
  Y;
  Z;
  constructor(X, Y, Z) {
    this.X = FpIsValid(X);
    this.Y = FpIsValidNot0(Y);
    this.Z = FpIsValid(Z);
    freeze(this);
  }
  /** Returns the shared curve metadata object by reference.
   * It is readonly only at type level, and mutating it won't retarget arithmetic,
   * which already uses module-load snapshots. */
  static CURVE() {
    return secp256k1_CURVE;
  }
  /** Create 3d xyz point from 2d xy. (0, 0) => (0, 1, 0), not (0, 0, 1) */
  static fromAffine(ap) {
    const { x: x2, y } = ap;
    return x2 === 0n && y === 0n ? I : new _Point(x2, y, 1n);
  }
  /** Convert Uint8Array or hex string to Point. */
  static fromBytes(bytes) {
    abytes(bytes);
    const length = bytes.length;
    const head = bytes[0];
    const x2 = sliceBytesNumBE(bytes, 1, 33);
    try {
      if (length === 33 && (head === 2 || head === 3)) {
        const p = lift_x(x2);
        return head === 3 ? p.negate() : p;
      }
      if (length === 65 && head === 4)
        return new _Point(x2, sliceBytesNumBE(bytes, 33, 65), 1n).assertValidity();
    } catch (error) {
      throw new Error(E_BADPOINT);
    }
    throw new Error(E_BADPOINT);
  }
  static fromHex(hex) {
    return _Point.fromBytes(hexToBytes(hex));
  }
  get x() {
    return this.toAffine().x;
  }
  get y() {
    return this.toAffine().y;
  }
  /** Equality check: compare points P&Q. */
  equals(other) {
    const { X: X12, Y: Y12, Z: Z12 } = this;
    const { X: X2, Y: Y2, Z: Z2 } = apoint(other);
    return M(X12 * Z2) === M(X2 * Z12) && M(Y12 * Z2) === M(Y2 * Z12);
  }
  is0() {
    return this.Z === 0n;
  }
  /** Flip point over y coordinate. */
  negate() {
    return new _Point(this.X, M(-this.Y), this.Z);
  }
  /** Point doubling: P+P, complete formula. */
  double() {
    return this.add(this);
  }
  /**
   * Point addition: P+Q, complete, exception-free formula
   * (Renes-Costello-Batina, algo 1 of [2015/1060](https://eprint.iacr.org/2015/1060)).
   * Cost: `12M + 0S + 3*a + 3*b3 + 23add`.
   */
  // prettier-ignore
  add(other) {
    const { X: X12, Y: Y12, Z: Z12 } = this;
    const { X: X2, Y: Y2, Z: Z2 } = apoint(other);
    const a = 0n;
    const b = 7n;
    let X3 = 0n, Y3 = 0n, Z3 = 0n;
    const b3 = M(b * 3n);
    let t0 = M(X12 * X2), t12 = M(Y12 * Y2), t2 = M(Z12 * Z2), t3 = M(X12 + Y12);
    let t42 = M(X2 + Y2);
    t3 = M(t3 * t42);
    t42 = M(t0 + t12);
    t3 = M(t3 - t42);
    t42 = M(X12 + Z12);
    let t5 = M(X2 + Z2);
    t42 = M(t42 * t5);
    t5 = M(t0 + t2);
    t42 = M(t42 - t5);
    t5 = M(Y12 + Z12);
    X3 = M(Y2 + Z2);
    t5 = M(t5 * X3);
    X3 = M(t12 + t2);
    t5 = M(t5 - X3);
    Z3 = M(a * t42);
    X3 = M(b3 * t2);
    Z3 = M(X3 + Z3);
    X3 = M(t12 - Z3);
    Z3 = M(t12 + Z3);
    Y3 = M(X3 * Z3);
    t12 = M(t0 + t0);
    t12 = M(t12 + t0);
    t2 = M(a * t2);
    t42 = M(b3 * t42);
    t12 = M(t12 + t2);
    t2 = M(t0 - t2);
    t2 = M(a * t2);
    t42 = M(t42 + t2);
    t0 = M(t12 * t42);
    Y3 = M(Y3 + t0);
    t0 = M(t5 * t42);
    X3 = M(t3 * X3);
    X3 = M(X3 - t0);
    t0 = M(t3 * t12);
    Z3 = M(t5 * Z3);
    Z3 = M(Z3 + t0);
    return new _Point(X3, Y3, Z3);
  }
  subtract(other) {
    return this.add(apoint(other).negate());
  }
  /**
   * Point-by-scalar multiplication. Scalar must be in range 1 <= n < CURVE.n.
   * Uses {@link wNAF} for base point.
   * Uses fake point to mitigate leakage shape in JS, not as a hard constant-time guarantee.
   * @param n scalar by which point is multiplied
   * @param safe safe mode guards against timing attacks; unsafe mode is faster
   */
  multiply(n, safe = true) {
    abool(safe, "safe");
    if (!safe && n === 0n)
      return I;
    FnIsValidNot0(n);
    if (n === 1n)
      return this;
    if (this.equals(G))
      return wNAF(n).p;
    let p = I;
    let f = I;
    let d = this;
    for (let i = 0; safe ? i < 256 : n > 0n; i++) {
      if (n & 1n)
        p = p.add(d);
      else if (safe)
        f = f.add(d);
      d = d.double();
      n >>= 1n;
    }
    return p;
  }
  multiplyUnsafe(scalar) {
    return this.multiply(scalar, false);
  }
  /** Convert point to 2d xy affine point. (X, Y, Z) ∋ (x=X/Z, y=Y/Z) */
  toAffine() {
    const { X: x2, Y: y, Z: z } = this;
    if (z === 0n)
      return { x: 0n, y: 0n };
    if (z === 1n)
      return { x: x2, y };
    const iz = invert(z, P);
    if (M(z * iz) !== 1n)
      throw new Error("inverse invalid");
    return { x: M(x2 * iz), y: M(y * iz) };
  }
  /** Checks if the point is valid and on-curve. */
  assertValidity() {
    if (this.is0())
      throw new RangeError("bad point: ZERO");
    const { x: x2, y } = this.toAffine();
    FpIsValidNot0(x2);
    FpIsValidNot0(y);
    if (M(y * y) !== koblitz(x2))
      throw new RangeError(E_BADPOINT);
    return this;
  }
  /** Converts point to 33/65-byte Uint8Array. */
  toBytes(isCompressed = true) {
    abool(isCompressed, "isCompressed");
    const { x: x2, y } = this.assertValidity().toAffine();
    const x32b = numTo32b(x2);
    if (isCompressed)
      return concatBytes(getPrefix(y), x32b);
    return concatBytes(Uint8Array.of(4), x32b, numTo32b(y));
  }
  toHex(isCompressed) {
    return bytesToHex(this.toBytes(isCompressed));
  }
};
var G = new Point(Gx, Gy, 1n);
var I = new Point(0n, 1n, 0n);
Point.BASE = G;
Point.ZERO = I;
var doubleScalarMulUns = (R, u12, u2) => {
  return G.multiply(u12, false).add(R.multiply(u2, false)).assertValidity();
};
var bytesToNumBE = (b) => big("0x" + (bytesToHex(b) || "0"));
var sliceBytesNumBE = (b, from, to) => bytesToNumBE(b.subarray(from, to));
var numTo32b = (num) => hexToBytes(padh(arange(num, 0n, 2n ** 256n), L * 2));
var secretKeyToScalar = (secretKey) => {
  const num = bytesToNumBE(abytes(secretKey, L, "secret key"));
  return arange(num, 1n, N, "invalid secret key: outside of range");
};
var _sha = "SHA-256";
var hashes = {
  hmacSha256Async: async (key, message) => {
    abytes(key, void 0, "key");
    const s = subtle();
    const m = snapshotBytes(message, "message");
    try {
      const algo2 = { name: "HMAC", hash: _sha, length: key.length * 8 };
      const k = await s.importKey("raw", key, algo2, false, ["sign"]);
      return new Uint8Array(await s.sign("HMAC", k, m));
    } finally {
      m.fill(0);
    }
  },
  hmacSha256: void 0,
  sha256Async: async (msg) => new Uint8Array(await subtle().digest(_sha, abytes(msg, void 0, "message"))),
  sha256: void 0
};
var randomSecretKey = (seed) => {
  seed = seed === void 0 ? randomBytes(48) : seed;
  abytes(seed);
  if (seed.length < 48 || seed.length > 1024)
    throw new RangeError("expected 48-1024b");
  const num = M(bytesToNumBE(seed), N - 1n);
  return numTo32b(num + 1n);
};
var createKeygen = (getPublicKey) => (seed) => {
  const secretKey = randomSecretKey(seed);
  return { secretKey, publicKey: getPublicKey(secretKey) };
};
var getTag = (tag) => Uint8Array.from("BIP0340/" + tag, (c) => c.charCodeAt(0));
var taggedHash = (tag, ...messages) => {
  const tagH = callHash("sha256", getTag(tag));
  return callHash("sha256", concatBytes(tagH, tagH, ...messages));
};
var taggedHashAsync = (tag, ...messages) => callHashAsync("sha256Async", getTag(tag)).then((tagH) => callHashAsync("sha256Async", concatBytes(tagH, tagH, ...messages)));
var extpubSchnorr = (priv) => {
  const d_ = secretKeyToScalar(priv);
  const p = G.multiply(d_);
  const { x: x2, y } = p.assertValidity().toAffine();
  const d = isEven(y) ? d_ : modN(-d_);
  const px = numTo32b(x2);
  return { d, px };
};
var bytesModN = (bytes) => modN(bytesToNumBE(bytes));
var challenge = (...args) => bytesModN(taggedHash("challenge", ...args));
var challengeAsync = async (...args) => bytesModN(await taggedHashAsync("challenge", ...args));
var pubSchnorr = (secretKey) => {
  return extpubSchnorr(secretKey).px;
};
var keygenSchnorr = /* @__PURE__ */ createKeygen(pubSchnorr);
var prepSigSchnorr = (message, secretKey, auxRand) => {
  const m = snapshotBytes(message, "message");
  const { px, d } = extpubSchnorr(secretKey);
  return { m, px, d, a: snapshotBytes(auxRand, "auxRand", L) };
};
var extractK = (rand) => {
  const k_ = bytesModN(rand);
  if (k_ === 0n)
    throw new Error("sign failed: k is zero");
  const { px, d } = extpubSchnorr(numTo32b(k_));
  return { rx: px, k: d };
};
var createSigSchnorr = (k, px, e, d) => {
  return concatBytes(px, numTo32b(modN(k + e * d)));
};
var E_INVSIG = "invalid signature produced";
var signSchnorr = (message, secretKey, auxRand = randomBytes(L)) => {
  const { m, px, d, a } = prepSigSchnorr(message, secretKey, auxRand);
  const t = numTo32b(d ^ bytesToNumBE(taggedHash("aux", a)));
  const { rx, k } = extractK(taggedHash("nonce", t, px, m));
  const sig = createSigSchnorr(k, rx, challenge(rx, px, m), d);
  if (!verifySchnorr(sig, m, px))
    throw new Error(E_INVSIG);
  return sig;
};
var signSchnorrAsync = async (message, secretKey, auxRand = randomBytes(L)) => {
  const { m, px, d, a } = prepSigSchnorr(message, secretKey, auxRand);
  const t = numTo32b(d ^ bytesToNumBE(await taggedHashAsync("aux", a)));
  const { rx, k } = extractK(await taggedHashAsync("nonce", t, px, m));
  const sig = createSigSchnorr(k, rx, await challengeAsync(rx, px, m), d);
  if (!await verifySchnorrAsync(sig, m, px))
    throw new Error(E_INVSIG);
  return sig;
};
var callSyncAsyncFn = (res, later) => {
  return res instanceof Promise ? res.then(later) : later(res);
};
var _verifSchnorr = (signature, message, publicKey, challengeFn) => {
  const sig = abytes(signature, 64, "signature");
  const msg = abytes(message, void 0, "message");
  const pub = abytes(publicKey, L, "publicKey");
  let P_;
  let r;
  let s;
  let chalInput;
  try {
    const x2 = bytesToNumBE(pub);
    P_ = lift_x(x2);
    r = FpIsValidNot0(sliceBytesNumBE(sig, 0, L));
    s = FnIsValidNot0(sliceBytesNumBE(sig, L, 64));
    chalInput = concatBytes(numTo32b(r), pub, msg);
  } catch (error) {
    return false;
  }
  return callSyncAsyncFn(challengeFn(chalInput), (e) => {
    try {
      const { x: x2, y } = doubleScalarMulUns(P_, s, modN(-e)).toAffine();
      if (!isEven(y) || x2 !== r)
        return false;
      return true;
    } catch (error) {
      return false;
    }
  });
};
var verifySchnorr = (s, m, p) => _verifSchnorr(s, m, p, challenge);
var verifySchnorrAsync = async (s, m, p) => _verifSchnorr(s, m, p, challengeAsync);
var schnorr = /* @__PURE__ */ freeze({
  keygen: keygenSchnorr,
  getPublicKey: pubSchnorr,
  sign: signSchnorr,
  verify: verifySchnorr,
  signAsync: signSchnorrAsync,
  verifyAsync: verifySchnorrAsync
});
var precompute = () => {
  const points = [];
  let p = G;
  let b = p;
  for (let w = 0; w < 33; w++) {
    b = p;
    points.push(b);
    for (let i = 1; i < 128; i++) {
      b = b.add(p);
      points.push(b);
    }
    p = b.double();
  }
  return points;
};
var Gpows = void 0;
var ctneg = (cnd, p) => {
  const n = p.negate();
  return cnd ? n : p;
};
var wNAF = (n) => {
  const comp = Gpows || (Gpows = precompute());
  let p = I;
  let f = G;
  for (let w = 0; w < 33; w++) {
    let wbits = Number(n & 255n);
    n >>= 8n;
    if (wbits > 128) {
      wbits -= 256;
      n += 1n;
    }
    const off = w * 128;
    const offP = off + Math.abs(wbits) - 1;
    const isOddW = w % 2 !== 0;
    const isNeg = wbits < 0;
    if (wbits === 0) {
      f = f.add(ctneg(isOddW, comp[off]));
    } else {
      p = p.add(ctneg(isNeg, comp[offP]));
    }
  }
  if (n !== 0n)
    throw new Error("invalid wnaf");
  return { p, f };
};

// ../node_modules/@trystero-p2p/nostr/dist/protocol.mjs
var eventMsgType = "EVENT";
var subscribeClockSkewSeconds = 60;
var nativeToHex = Uint8Array.prototype.toHex;
var toHex = typeof nativeToHex === "function" ? (bytes) => nativeToHex.call(bytes) : (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
var now = () => Math.floor(Date.now() / 1e3);
var subscribeSince = () => Math.max(0, now() - subscribeClockSkewSeconds);
var createSigner = () => {
  const { secretKey, publicKey } = schnorr.keygen();
  return {
    secretKey,
    pubkey: toHex(publicKey)
  };
};
var topicToKind = (topic) => {
  let h = 2166136261;
  for (let i = 0; i < topic.length; i++) h = Math.imul(h ^ topic.charCodeAt(i), 16777619);
  return (h >>> 0) % 1e4 + 2e4;
};
var createEvent = async (topic, content, signer) => {
  const payload = {
    kind: topicToKind(topic),
    tags: [["x", topic]],
    created_at: now(),
    content,
    pubkey: signer.pubkey
  };
  const id = new Uint8Array(await crypto.subtle.digest("SHA-256", encodeBytes(toJson([
    0,
    payload.pubkey,
    payload.created_at,
    payload.kind,
    payload.tags,
    payload.content
  ]))));
  return toJson([eventMsgType, {
    ...payload,
    id: toHex(id),
    sig: toHex(await schnorr.signAsync(id, signer.secretKey))
  }]);
};

// ../node_modules/@trystero-p2p/nostr/dist/index.mjs
var unreachable2 = (x2) => {
  throw mkErr(`unreachable: ${String(x2)}`);
};
var cancelTimer = (timer) => {
  if (timer !== null) clearTimeout(timer);
  return null;
};
var relayManager = /* @__PURE__ */ createRelayManager((client) => client.socket, (client) => {
  cleanupClientBatcher(client);
  client.close?.();
});
var defaultRedundancy = 5;
var maxTopicsPerSubscription = 250;
var steadyAnnounceIntervalMs = 6e4;
var maxRelayBackoffMs = 9e5;
var subscriptionRetryMs = 5333;
var roomSigners = /* @__PURE__ */ new Map();
var relayHealth = /* @__PURE__ */ new WeakMap();
var announcementMessages = /* @__PURE__ */ createRelayScopedStore();
var batchers = /* @__PURE__ */ new WeakMap();
var getRoomKey = (rootTopic, selfTopic) => `${rootTopic}\0${selfTopic}`;
var getRoomSigner = (key) => {
  const entry = roomSigners.get(key);
  if (!entry) return createSigner();
  return entry.signer ??= createSigner();
};
var getRelayHealth = (client) => {
  const state = relayHealth.get(client);
  if (!state) return { phase: "healthy" };
  if (state.phase === "cooldown" && Date.now() >= state.untilMs) {
    const next = {
      phase: "probation",
      lastDelayMs: state.delayMs
    };
    relayHealth.set(client, next);
    return next;
  }
  return state;
};
var backoffRelay = (client) => {
  const current = getRelayHealth(client);
  switch (current.phase) {
    case "retired":
      return maxRelayBackoffMs;
    case "healthy": {
      const delayMs = steadyAnnounceIntervalMs;
      relayHealth.set(client, {
        phase: "cooldown",
        delayMs,
        untilMs: Date.now() + delayMs
      });
      return delayMs;
    }
    case "cooldown":
    case "probation": {
      const prevDelay = current.phase === "cooldown" ? current.delayMs : current.lastDelayMs;
      const delayMs = Math.min(Math.max(steadyAnnounceIntervalMs, prevDelay * 2), maxRelayBackoffMs);
      relayHealth.set(client, {
        phase: "cooldown",
        delayMs,
        untilMs: Date.now() + delayMs
      });
      return delayMs;
    }
    default:
      return unreachable2(current);
  }
};
var acknowledgeRelaySuccess = (client) => {
  if (getRelayHealth(client).phase === "probation") relayHealth.set(client, { phase: "healthy" });
};
var getRelayCooldownMs = (client) => {
  const current = getRelayHealth(client);
  return current.phase === "cooldown" ? Math.max(0, current.untilMs - Date.now()) : 0;
};
var nextAnnounce = (nextAnnounceMs) => ({ nextAnnounceMs });
var stopAnnouncing = { stopAnnouncing: true };
var retireRelay = (client) => {
  if (getRelayHealth(client).phase === "retired") return false;
  relayHealth.set(client, { phase: "retired" });
  relayManager.evict(client);
  cleanupClientBatcher(client);
  client.close?.();
  return true;
};
var resolveBatchFlush = (batcher) => {
  batcher.flushWaiters.forEach((resolve) => resolve());
  batcher.flushWaiters.clear();
};
var cleanupClientBatcher = (client) => {
  const batcher = batchers.get(client);
  if (!batcher) return;
  batcher.flushTimer = cancelTimer(batcher.flushTimer);
  batcher.retryTimer = cancelTimer(batcher.retryTimer);
  batcher.sync = { phase: "unsynced" };
  resolveBatchFlush(batcher);
  batchers.delete(client);
};
var batchAdd = (client, topic, handler) => {
  let batcher = batchers.get(client);
  if (!batcher) {
    batcher = {
      subIds: [],
      topics: /* @__PURE__ */ new Map(),
      flushTimer: null,
      flushWaiters: /* @__PURE__ */ new Set(),
      sync: { phase: "unsynced" },
      retryTimer: null,
      retryMs: subscriptionRetryMs
    };
    batchers.set(client, batcher);
  }
  let handlers = batcher.topics.get(topic);
  const isNewTopic = !handlers;
  if (!handlers) {
    handlers = /* @__PURE__ */ new Set();
    batcher.topics.set(topic, handlers);
  }
  handlers.add(handler);
  if (isNewTopic || batcher.sync.phase === "unsynced") scheduleBatchFlush(client, batcher);
};
var batchRemove = (client, topic, handler) => {
  const batcher = batchers.get(client);
  if (!batcher) return false;
  const handlers = batcher.topics.get(topic);
  if (!handlers || !handlers.delete(handler)) return false;
  if (handlers.size > 0) return true;
  batcher.topics.delete(topic);
  delete announcementMessages.forRelay(client)[topic];
  if (batcher.topics.size === 0) {
    batcher.subIds.forEach((subId) => client.send(toJson(["CLOSE", subId])));
    cleanupClientBatcher(client);
    return true;
  }
  scheduleBatchFlush(client, batcher);
  return true;
};
var scheduleBatchFlush = (client, batcher) => {
  if (batcher.flushTimer !== null) return;
  batcher.flushTimer = setTimeout(() => {
    batcher.flushTimer = null;
    try {
      flushBatch(client);
    } finally {
      resolveBatchFlush(batcher);
    }
  }, 0);
};
var waitForBatchFlush = (client) => {
  const batcher = batchers.get(client);
  if (!batcher || batcher.flushTimer === null) return Promise.resolve();
  return new Promise((resolve) => {
    batcher.flushWaiters.add(resolve);
  });
};
var flushBatch = (client) => {
  const batcher = batchers.get(client);
  if (!batcher || batcher.topics.size === 0) return;
  batcher.flushTimer = cancelTimer(batcher.flushTimer);
  batcher.retryTimer = cancelTimer(batcher.retryTimer);
  const topics2 = [...batcher.topics.keys()];
  const chunks = [];
  const since = subscribeSince();
  for (let i = 0; i < topics2.length; i += maxTopicsPerSubscription) chunks.push(topics2.slice(i, i + maxTopicsPerSubscription));
  while (batcher.subIds.length > chunks.length) {
    const subId = batcher.subIds.pop();
    if (subId) client.send(toJson(["CLOSE", subId]));
  }
  const pendingSubIds = /* @__PURE__ */ new Set();
  const requestedAt = Date.now();
  chunks.forEach((chunk, i) => {
    const subId = batcher.subIds[i] ??= genId(64);
    pendingSubIds.add(subId);
    client.send(toJson([
      "REQ",
      subId,
      {
        kinds: [...new Set(chunk.map(topicToKind))],
        since,
        ["#x"]: chunk
      }
    ]));
  });
  batcher.sync = {
    phase: "awaiting-eose",
    pendingSubIds,
    requestedAt
  };
  resolveBatchFlush(batcher);
};
var resubscribeOnReconnect = (client) => {
  const batcher = batchers.get(client);
  if (batcher && batcher.topics.size > 0 && !client.isClosed) {
    if (getRelayCooldownMs(client) > 0) {
      retrySubscription(client, true);
      return;
    }
    flushBatch(client);
    replayAnnouncements(client);
  }
};
var replayAnnouncements = (client) => {
  Object.entries(announcementMessages.forRelay(client)).forEach(([topic, { payload, getSigner }]) => {
    publishMessage(client, topic, payload, true, getSigner);
  });
};
var getPublishBlockedResult = (client, isAnnouncement) => {
  const health = getRelayHealth(client);
  if (health.phase === "retired" || client.isClosed) return isAnnouncement ? stopAnnouncing : void 0;
  const remaining = health.phase === "cooldown" ? Math.max(0, health.untilMs - Date.now()) : 0;
  if (remaining > 0 || client.socket?.readyState !== 1) return isAnnouncement ? nextAnnounce(Math.max(steadyAnnounceIntervalMs, remaining)) : void 0;
  return null;
};
var publishMessage = async (client, topic, payload, isAnnouncement, getSigner) => {
  const preBlocked = getPublishBlockedResult(client, isAnnouncement);
  if (preBlocked !== null) return preBlocked;
  const event = await createEvent(topic, isAnnouncement ? toJson({
    ...fromJson(payload),
    nonce: genId(8)
  }) : payload, getSigner());
  const postBlocked = getPublishBlockedResult(client, isAnnouncement);
  if (postBlocked !== null) return postBlocked;
  if (isAnnouncement && !batchers.get(client)?.topics.has(topic)) return nextAnnounce(steadyAnnounceIntervalMs);
  client.send(event);
  return isAnnouncement ? nextAnnounce(steadyAnnounceIntervalMs) : void 0;
};
var retrySubscription = (client, rateLimited) => {
  const batcher = batchers.get(client);
  if (!batcher || batcher.topics.size === 0 || client.isClosed) return;
  if (batcher.retryTimer !== null && !rateLimited) return;
  const delay = rateLimited ? getRelayCooldownMs(client) : batcher.retryMs;
  batcher.retryMs = Math.min(batcher.retryMs * 2, steadyAnnounceIntervalMs);
  if (batcher.sync.phase === "synced") batcher.sync = { phase: "unsynced" };
  batcher.retryTimer = cancelTimer(batcher.retryTimer);
  batcher.retryTimer = setTimeout(() => {
    batcher.retryTimer = null;
    resubscribeOnReconnect(client);
  }, Math.max(delay, subscriptionRetryMs));
  unrefTimer(batcher.retryTimer);
};
var joinRoom = /* @__PURE__ */ topic_strategy_default({
  init: (config) => getRelays(config, defaultRelayUrls, defaultRedundancy, true).map((url) => {
    const client = relayManager.register(url, () => {
      const created = makeSocket(url, (data) => {
        const parsed = fromJson(data);
        if (!Array.isArray(parsed)) return;
        const [msgType, subId, payload, relayMsg] = parsed;
        if (msgType !== "EVENT") {
          if (msgType === "CLOSED" && !batchers.get(created)?.subIds.includes(subId)) return;
          const prefix = `${libName}: relay failure from ${created.url} - `;
          const rejectionReason = msgType === "CLOSED" && typeof payload === "string" ? payload : relayMsg;
          const didRejectEvent = msgType === "OK" && payload === false;
          const isRateLimited = (didRejectEvent || msgType === "CLOSED") && rejectionReason?.startsWith("rate-limited:");
          const isDuplicate = didRejectEvent && rejectionReason?.startsWith("duplicate:");
          const isTerminalRejection = rejectionReason && /^(blocked|restricted|auth-required|pow):/.test(rejectionReason);
          if (msgType === "OK" && payload === true) acknowledgeRelaySuccess(created);
          if ((didRejectEvent || msgType === "CLOSED") && isTerminalRejection && !retireRelay(created)) return;
          if (isRateLimited) backoffRelay(created);
          else if (msgType === "EOSE") {
            const batcher = batchers.get(created);
            if (batcher && batcher.sync.phase === "awaiting-eose" && batcher.sync.pendingSubIds.delete(subId) && batcher.sync.pendingSubIds.size === 0) {
              const { requestedAt } = batcher.sync;
              batcher.retryTimer = cancelTimer(batcher.retryTimer);
              batcher.retryMs = subscriptionRetryMs;
              batcher.sync = { phase: "synced" };
              if (Date.now() - requestedAt >= 1e3) replayAnnouncements(created);
            }
          }
          if (msgType === "CLOSED" && !isTerminalRejection) retrySubscription(created, Boolean(isRateLimited));
          if (!isDuplicate && config.relayConfig?.warnOnRelayFailure !== false) {
            if (msgType === "NOTICE") console.warn(prefix + subId);
            else if (didRejectEvent || msgType === "CLOSED") console.warn(prefix + rejectionReason);
          }
          return;
        }
        if (payload && typeof payload === "object" && "content" in payload) {
          const batcher = batchers.get(created);
          if (batcher?.subIds.includes(subId) && payload.tags) {
            const topicTag = payload.tags.find((t) => Array.isArray(t) && t[0] === "x");
            if (topicTag?.[1]) {
              const matchedTopic = topicTag[1];
              batcher.topics.get(matchedTopic)?.forEach((handler) => {
                handler(matchedTopic, payload.content);
              });
            }
          }
        }
      }, () => resubscribeOnReconnect(created));
      return created;
    });
    return relayManager.lease(client, client.ready);
  }),
  subscribeTopic: (client, topic, onMessage, context) => {
    const key = getRoomKey(context.rootTopic, context.selfTopic);
    const existingSigner = roomSigners.get(key);
    if (existingSigner) existingSigner.refs += 1;
    else roomSigners.set(key, {
      refs: 1,
      signer: null
    });
    let released = false;
    const handler = (receivedTopic, data) => void onMessage(receivedTopic, data);
    batchAdd(client, topic, handler);
    const cleanup = () => {
      if (released) return;
      released = true;
      const entry = roomSigners.get(key);
      if (entry) {
        if (entry.refs <= 1) roomSigners.delete(key);
        else entry.refs -= 1;
      }
      batchRemove(client, topic, handler);
    };
    return context.kind === "root" ? waitForBatchFlush(client).then(() => cleanup) : cleanup;
  },
  publishTopic: (client, topic, msg, { kind, rootTopic, selfTopic }) => {
    const payload = typeof msg === "string" ? msg : toJson(msg);
    const key = getRoomKey(rootTopic, selfTopic);
    const getSigner = () => getRoomSigner(key);
    if (kind === "announce" && batchers.get(client)?.topics.has(topic)) announcementMessages.forRelay(client)[topic] = {
      payload,
      getSigner
    };
    return publishMessage(client, topic, payload, kind === "announce", getSigner);
  }
});
var getRelaySockets = () => relayManager.getSockets();
var defaultRelayUrls = [
  "wss://bucket.coracle.social",
  "wss://fanfares.nostr1.com",
  "wss://no.str.cr",
  "wss://nostr-01.yakihonne.com",
  "wss://nostr-pub.wellorder.net",
  "wss://nostr.azzamo.net",
  "wss://nostr.chaima.info",
  "wss://nostr.data.haus",
  "wss://nostr.hifish.org",
  "wss://nostr.liberty.fans",
  "wss://nostr.overmind.lol",
  "wss://nostr.sathoarder.com",
  "wss://nostrelay.circum.space",
  "wss://relay.angor.io",
  "wss://relay.ditto.pub",
  "wss://relay.dwadziesciajeden.pl",
  "wss://relay.fundstr.me",
  "wss://relay.guggero.org",
  "wss://relay.masize.com",
  "wss://relay.minibolt.info",
  "wss://relay.mostro.network",
  "wss://relay.nostr.com",
  "wss://relay.nostr.net",
  "wss://relay.nostrhub.fr",
  "wss://relay.notoshi.win",
  "wss://relay.primal.net",
  "wss://relay.snort.social",
  "wss://relay.wavlake.com",
  "wss://soloco.nl",
  "wss://yabu.me"
];

// ../node_modules/mqtt/dist/mqtt.esm.js
var Oo = Object.defineProperty;
var Py = Object.getOwnPropertyDescriptor;
var Ty = Object.getOwnPropertyNames;
var Oy = Object.prototype.hasOwnProperty;
var je = (t, e) => () => (t && (e = t(t = 0)), e);
var H = (t, e) => () => (e || t((e = { exports: {} }).exports, e), e.exports);
var Or = (t, e) => {
  for (var r in e) Oo(t, r, { get: e[r], enumerable: true });
};
var Ry = (t, e, r, n) => {
  if (e && typeof e == "object" || typeof e == "function") for (let i of Ty(e)) !Oy.call(t, i) && i !== r && Oo(t, i, { get: () => e[i], enumerable: !(n = Py(e, i)) || n.enumerable });
  return t;
};
var ge = (t) => Ry(Oo({}, "__esModule", { value: true }), t);
var x = je(() => {
});
function Co(t) {
  throw new Error("Node.js process " + t + " is not supported by JSPM core outside of Node.js");
}
function ky() {
  !Rr || !sr || (Rr = false, sr.length ? St = sr.concat(St) : ui = -1, St.length && ul());
}
function ul() {
  if (!Rr) {
    var t = setTimeout(ky, 0);
    Rr = true;
    for (var e = St.length; e; ) {
      for (sr = St, St = []; ++ui < e; ) sr && sr[ui].run();
      ui = -1, e = St.length;
    }
    sr = null, Rr = false, clearTimeout(t);
  }
}
function Cy(t) {
  var e = new Array(arguments.length - 1);
  if (arguments.length > 1) for (var r = 1; r < arguments.length; r++) e[r - 1] = arguments[r];
  St.push(new ll(t, e)), St.length === 1 && !Rr && setTimeout(ul, 0);
}
function ll(t, e) {
  this.fun = t, this.array = e;
}
function Le() {
}
function Pl(t) {
  Co("_linkedBinding");
}
function kl(t) {
  Co("dlopen");
}
function Cl() {
  return [];
}
function Ml() {
  return [];
}
function $l(t, e) {
  if (!t) throw new Error(e || "assertion error");
}
function zl() {
  return false;
}
function lc() {
  return jt.now() / 1e3;
}
function li(t) {
  var e = Math.floor((Date.now() - jt.now()) * 1e-3), r = jt.now() * 1e-3, n = Math.floor(r) + e, i = Math.floor(r % 1 * 1e9);
  return t && (n = n - t[0], i = i - t[1], i < 0 && (n--, i += ko)), [n, i];
}
function Et() {
  return Mo;
}
function vc(t) {
  return [];
}
var St;
var Rr;
var sr;
var ui;
var cl;
var fl;
var dl;
var hl;
var pl;
var gl;
var yl;
var bl;
var ml;
var _l;
var wl;
var vl;
var Sl;
var El;
var Al;
var Il;
var xl;
var Tl;
var Ol;
var Rl;
var Bl;
var Nl;
var ci;
var Ll;
var ql;
var Dl;
var Ul;
var Fl;
var jl;
var Wl;
var Vl;
var Hl;
var Gl;
var Ql;
var Kl;
var Yl;
var Jl;
var Xl;
var Zl;
var ec;
var tc;
var rc;
var nc;
var ic;
var oc;
var sc;
var ac;
var uc;
var jt;
var Ro;
var ko;
var cc;
var fc;
var dc;
var hc;
var pc;
var gc;
var yc;
var bc;
var mc;
var _c;
var wc;
var Mo;
var Bo = je(() => {
  x();
  T();
  P2();
  St = [], Rr = false, ui = -1;
  ll.prototype.run = function() {
    this.fun.apply(null, this.array);
  };
  cl = "browser", fl = "x64", dl = "browser", hl = { PATH: "/usr/bin", LANG: typeof navigator < "u" ? navigator.language + ".UTF-8" : void 0, PWD: "/", HOME: "/home", TMP: "/tmp" }, pl = ["/usr/bin/node"], gl = [], yl = "v16.8.0", bl = {}, ml = function(t, e) {
    console.warn((e ? e + ": " : "") + t);
  }, _l = function(t) {
    Co("binding");
  }, wl = function(t) {
    return 0;
  }, vl = function() {
    return "/";
  }, Sl = function(t) {
  }, El = { name: "node", sourceUrl: "", headersUrl: "", libUrl: "" };
  Al = true, Il = Le, xl = [];
  Tl = {}, Ol = false, Rl = {};
  Bl = Le, Nl = Le, ci = function() {
    return {};
  }, Ll = ci, ql = ci, Dl = Le, Ul = Le, Fl = Le, jl = {};
  Wl = { inspector: false, debug: false, uv: false, ipv6: false, tls_alpn: false, tls_sni: false, tls_ocsp: false, tls: false, cached_builtins: true }, Vl = Le, Hl = Le;
  Gl = Le, Ql = Le, Kl = Le, Yl = Le, Jl = Le, Xl = void 0, Zl = void 0, ec = void 0, tc = Le, rc = 2, nc = 1, ic = "/bin/usr/node", oc = 9229, sc = "node", ac = [], uc = Le, jt = { now: typeof performance < "u" ? performance.now.bind(performance) : void 0, timing: typeof performance < "u" ? performance.timing : void 0 };
  jt.now === void 0 && (Ro = Date.now(), jt.timing && jt.timing.navigationStart && (Ro = jt.timing.navigationStart), jt.now = () => Date.now() - Ro);
  ko = 1e9;
  li.bigint = function(t) {
    var e = li(t);
    return typeof BigInt > "u" ? e[0] * ko + e[1] : BigInt(e[0] * ko) + BigInt(e[1]);
  };
  cc = 10, fc = {}, dc = 0;
  hc = Et, pc = Et, gc = Et, yc = Et, bc = Et, mc = Le, _c = Et, wc = Et;
  Mo = { version: yl, versions: bl, arch: fl, platform: dl, browser: Al, release: El, _rawDebug: Il, moduleLoadList: xl, binding: _l, _linkedBinding: Pl, _events: fc, _eventsCount: dc, _maxListeners: cc, on: Et, addListener: hc, once: pc, off: gc, removeListener: yc, removeAllListeners: bc, emit: mc, prependListener: _c, prependOnceListener: wc, listeners: vc, domain: Tl, _exiting: Ol, config: Rl, dlopen: kl, uptime: lc, _getActiveRequests: Cl, _getActiveHandles: Ml, reallyExit: Bl, _kill: Nl, cpuUsage: ci, resourceUsage: Ll, memoryUsage: ql, kill: Dl, exit: Ul, openStdin: Fl, allowedNodeEnvironmentFlags: jl, assert: $l, features: Wl, _fatalExceptions: Vl, setUncaughtExceptionCaptureCallback: Hl, hasUncaughtExceptionCaptureCallback: zl, emitWarning: ml, nextTick: Cy, _tickCallback: Gl, _debugProcess: Ql, _debugEnd: Kl, _startProfilerIdleNotifier: Yl, _stopProfilerIdleNotifier: Jl, stdout: Xl, stdin: ec, stderr: Zl, abort: tc, umask: wl, chdir: Sl, cwd: vl, env: hl, title: cl, argv: pl, execArgv: gl, pid: rc, ppid: nc, execPath: ic, debugPort: oc, hrtime: li, argv0: sc, _preload_modules: ac, setSourceMapsEnabled: uc };
});
var L2 = {};
Or(L2, { _debugEnd: () => Kl, _debugProcess: () => Ql, _events: () => fc, _eventsCount: () => dc, _exiting: () => Ol, _fatalExceptions: () => Vl, _getActiveHandles: () => Ml, _getActiveRequests: () => Cl, _kill: () => Nl, _linkedBinding: () => Pl, _maxListeners: () => cc, _preload_modules: () => ac, _rawDebug: () => Il, _startProfilerIdleNotifier: () => Yl, _stopProfilerIdleNotifier: () => Jl, _tickCallback: () => Gl, abort: () => tc, addListener: () => hc, allowedNodeEnvironmentFlags: () => jl, arch: () => fl, argv: () => pl, argv0: () => sc, assert: () => $l, binding: () => _l, browser: () => Al, chdir: () => Sl, config: () => Rl, cpuUsage: () => ci, cwd: () => vl, debugPort: () => oc, default: () => By, dlopen: () => kl, domain: () => Tl, emit: () => mc, emitWarning: () => ml, env: () => hl, execArgv: () => gl, execPath: () => ic, exit: () => Ul, features: () => Wl, hasUncaughtExceptionCaptureCallback: () => zl, hrtime: () => li, kill: () => Dl, listeners: () => vc, memoryUsage: () => ql, moduleLoadList: () => xl, nextTick: () => Sc, off: () => gc, on: () => Et, once: () => pc, openStdin: () => Fl, pid: () => rc, platform: () => dl, ppid: () => nc, prependListener: () => _c, prependOnceListener: () => wc, reallyExit: () => Bl, release: () => El, removeAllListeners: () => bc, removeListener: () => yc, resourceUsage: () => Ll, setSourceMapsEnabled: () => uc, setUncaughtExceptionCaptureCallback: () => Hl, stderr: () => Zl, stdin: () => ec, stdout: () => Xl, title: () => cl, umask: () => wl, uptime: () => lc, version: () => yl, versions: () => bl });
function Sc(t, ...e) {
  My(() => t(...e));
}
var My;
var By;
var At = je(() => {
  x();
  T();
  P2();
  Bo();
  Bo();
  My = typeof queueMicrotask == "function" ? queueMicrotask : (t) => setTimeout(t, 0);
  By = { ...Mo, nextTick: Sc };
});
var P2 = je(() => {
  At();
});
function Ny() {
  if (Ec) return ln;
  Ec = true, ln.byteLength = u, ln.toByteArray = f, ln.fromByteArray = _;
  for (var t = [], e = [], r = typeof Uint8Array < "u" ? Uint8Array : Array, n = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", i = 0, s = n.length; i < s; ++i) t[i] = n[i], e[n.charCodeAt(i)] = i;
  e[45] = 62, e[95] = 63;
  function o(p) {
    var I2 = p.length;
    if (I2 % 4 > 0) throw new Error("Invalid string. Length must be a multiple of 4");
    var S = p.indexOf("=");
    S === -1 && (S = I2);
    var b = S === I2 ? 0 : 4 - S % 4;
    return [S, b];
  }
  function u(p) {
    var I2 = o(p), S = I2[0], b = I2[1];
    return (S + b) * 3 / 4 - b;
  }
  function c(p, I2, S) {
    return (I2 + S) * 3 / 4 - S;
  }
  function f(p) {
    var I2, S = o(p), b = S[0], m = S[1], w = new r(c(p, b, m)), R = 0, A = m > 0 ? b - 4 : b, y;
    for (y = 0; y < A; y += 4) I2 = e[p.charCodeAt(y)] << 18 | e[p.charCodeAt(y + 1)] << 12 | e[p.charCodeAt(y + 2)] << 6 | e[p.charCodeAt(y + 3)], w[R++] = I2 >> 16 & 255, w[R++] = I2 >> 8 & 255, w[R++] = I2 & 255;
    return m === 2 && (I2 = e[p.charCodeAt(y)] << 2 | e[p.charCodeAt(y + 1)] >> 4, w[R++] = I2 & 255), m === 1 && (I2 = e[p.charCodeAt(y)] << 10 | e[p.charCodeAt(y + 1)] << 4 | e[p.charCodeAt(y + 2)] >> 2, w[R++] = I2 >> 8 & 255, w[R++] = I2 & 255), w;
  }
  function d(p) {
    return t[p >> 18 & 63] + t[p >> 12 & 63] + t[p >> 6 & 63] + t[p & 63];
  }
  function h(p, I2, S) {
    for (var b, m = [], w = I2; w < S; w += 3) b = (p[w] << 16 & 16711680) + (p[w + 1] << 8 & 65280) + (p[w + 2] & 255), m.push(d(b));
    return m.join("");
  }
  function _(p) {
    for (var I2, S = p.length, b = S % 3, m = [], w = 16383, R = 0, A = S - b; R < A; R += w) m.push(h(p, R, R + w > A ? A : R + w));
    return b === 1 ? (I2 = p[S - 1], m.push(t[I2 >> 2] + t[I2 << 4 & 63] + "==")) : b === 2 && (I2 = (p[S - 2] << 8) + p[S - 1], m.push(t[I2 >> 10] + t[I2 >> 4 & 63] + t[I2 << 2 & 63] + "=")), m.join("");
  }
  return ln;
}
function Ly() {
  if (Ac) return fi;
  Ac = true;
  return fi.read = function(t, e, r, n, i) {
    var s, o, u = i * 8 - n - 1, c = (1 << u) - 1, f = c >> 1, d = -7, h = r ? i - 1 : 0, _ = r ? -1 : 1, p = t[e + h];
    for (h += _, s = p & (1 << -d) - 1, p >>= -d, d += u; d > 0; s = s * 256 + t[e + h], h += _, d -= 8) ;
    for (o = s & (1 << -d) - 1, s >>= -d, d += n; d > 0; o = o * 256 + t[e + h], h += _, d -= 8) ;
    if (s === 0) s = 1 - f;
    else {
      if (s === c) return o ? NaN : (p ? -1 : 1) * (1 / 0);
      o = o + Math.pow(2, n), s = s - f;
    }
    return (p ? -1 : 1) * o * Math.pow(2, s - n);
  }, fi.write = function(t, e, r, n, i, s) {
    var o, u, c, f = s * 8 - i - 1, d = (1 << f) - 1, h = d >> 1, _ = i === 23 ? Math.pow(2, -24) - Math.pow(2, -77) : 0, p = n ? 0 : s - 1, I2 = n ? 1 : -1, S = e < 0 || e === 0 && 1 / e < 0 ? 1 : 0;
    for (e = Math.abs(e), isNaN(e) || e === 1 / 0 ? (u = isNaN(e) ? 1 : 0, o = d) : (o = Math.floor(Math.log(e) / Math.LN2), e * (c = Math.pow(2, -o)) < 1 && (o--, c *= 2), o + h >= 1 ? e += _ / c : e += _ * Math.pow(2, 1 - h), e * c >= 2 && (o++, c /= 2), o + h >= d ? (u = 0, o = d) : o + h >= 1 ? (u = (e * c - 1) * Math.pow(2, i), o = o + h) : (u = e * Math.pow(2, h - 1) * Math.pow(2, i), o = 0)); i >= 8; t[r + p] = u & 255, p += I2, u /= 256, i -= 8) ;
    for (o = o << i | u, f += i; f > 0; t[r + p] = o & 255, p += I2, o /= 256, f -= 8) ;
    t[r + p - I2] |= S * 128;
  }, fi;
}
function xc() {
  if (Ic) return ar;
  Ic = true;
  let t = Ny(), e = Ly(), r = typeof Symbol == "function" && typeof Symbol.for == "function" ? /* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom") : null;
  ar.Buffer = o, ar.SlowBuffer = m, ar.INSPECT_MAX_BYTES = 50;
  let n = 2147483647;
  ar.kMaxLength = n, o.TYPED_ARRAY_SUPPORT = i(), !o.TYPED_ARRAY_SUPPORT && typeof console < "u" && typeof console.error == "function" && console.error("This browser lacks typed array (Uint8Array) support which is required by `buffer` v5.x. Use `buffer` v4.x if you require old browser support.");
  function i() {
    try {
      let g = new Uint8Array(1), a = { foo: function() {
        return 42;
      } };
      return Object.setPrototypeOf(a, Uint8Array.prototype), Object.setPrototypeOf(g, a), g.foo() === 42;
    } catch {
      return false;
    }
  }
  Object.defineProperty(o.prototype, "parent", { enumerable: true, get: function() {
    if (o.isBuffer(this)) return this.buffer;
  } }), Object.defineProperty(o.prototype, "offset", { enumerable: true, get: function() {
    if (o.isBuffer(this)) return this.byteOffset;
  } });
  function s(g) {
    if (g > n) throw new RangeError('The value "' + g + '" is invalid for option "size"');
    let a = new Uint8Array(g);
    return Object.setPrototypeOf(a, o.prototype), a;
  }
  function o(g, a, l) {
    if (typeof g == "number") {
      if (typeof a == "string") throw new TypeError('The "string" argument must be of type string. Received type number');
      return d(g);
    }
    return u(g, a, l);
  }
  o.poolSize = 8192;
  function u(g, a, l) {
    if (typeof g == "string") return h(g, a);
    if (ArrayBuffer.isView(g)) return p(g);
    if (g == null) throw new TypeError("The first argument must be one of type string, Buffer, ArrayBuffer, Array, or Array-like Object. Received type " + typeof g);
    if (Ye(g, ArrayBuffer) || g && Ye(g.buffer, ArrayBuffer) || typeof SharedArrayBuffer < "u" && (Ye(g, SharedArrayBuffer) || g && Ye(g.buffer, SharedArrayBuffer))) return I2(g, a, l);
    if (typeof g == "number") throw new TypeError('The "value" argument must not be of type number. Received type number');
    let E = g.valueOf && g.valueOf();
    if (E != null && E !== g) return o.from(E, a, l);
    let C = S(g);
    if (C) return C;
    if (typeof Symbol < "u" && Symbol.toPrimitive != null && typeof g[Symbol.toPrimitive] == "function") return o.from(g[Symbol.toPrimitive]("string"), a, l);
    throw new TypeError("The first argument must be one of type string, Buffer, ArrayBuffer, Array, or Array-like Object. Received type " + typeof g);
  }
  o.from = function(g, a, l) {
    return u(g, a, l);
  }, Object.setPrototypeOf(o.prototype, Uint8Array.prototype), Object.setPrototypeOf(o, Uint8Array);
  function c(g) {
    if (typeof g != "number") throw new TypeError('"size" argument must be of type number');
    if (g < 0) throw new RangeError('The value "' + g + '" is invalid for option "size"');
  }
  function f(g, a, l) {
    return c(g), g <= 0 ? s(g) : a !== void 0 ? typeof l == "string" ? s(g).fill(a, l) : s(g).fill(a) : s(g);
  }
  o.alloc = function(g, a, l) {
    return f(g, a, l);
  };
  function d(g) {
    return c(g), s(g < 0 ? 0 : b(g) | 0);
  }
  o.allocUnsafe = function(g) {
    return d(g);
  }, o.allocUnsafeSlow = function(g) {
    return d(g);
  };
  function h(g, a) {
    if ((typeof a != "string" || a === "") && (a = "utf8"), !o.isEncoding(a)) throw new TypeError("Unknown encoding: " + a);
    let l = w(g, a) | 0, E = s(l), C = E.write(g, a);
    return C !== l && (E = E.slice(0, C)), E;
  }
  function _(g) {
    let a = g.length < 0 ? 0 : b(g.length) | 0, l = s(a);
    for (let E = 0; E < a; E += 1) l[E] = g[E] & 255;
    return l;
  }
  function p(g) {
    if (Ye(g, Uint8Array)) {
      let a = new Uint8Array(g);
      return I2(a.buffer, a.byteOffset, a.byteLength);
    }
    return _(g);
  }
  function I2(g, a, l) {
    if (a < 0 || g.byteLength < a) throw new RangeError('"offset" is outside of buffer bounds');
    if (g.byteLength < a + (l || 0)) throw new RangeError('"length" is outside of buffer bounds');
    let E;
    return a === void 0 && l === void 0 ? E = new Uint8Array(g) : l === void 0 ? E = new Uint8Array(g, a) : E = new Uint8Array(g, a, l), Object.setPrototypeOf(E, o.prototype), E;
  }
  function S(g) {
    if (o.isBuffer(g)) {
      let a = b(g.length) | 0, l = s(a);
      return l.length === 0 || g.copy(l, 0, 0, a), l;
    }
    if (g.length !== void 0) return typeof g.length != "number" || an(g.length) ? s(0) : _(g);
    if (g.type === "Buffer" && Array.isArray(g.data)) return _(g.data);
  }
  function b(g) {
    if (g >= n) throw new RangeError("Attempt to allocate Buffer larger than maximum size: 0x" + n.toString(16) + " bytes");
    return g | 0;
  }
  function m(g) {
    return +g != g && (g = 0), o.alloc(+g);
  }
  o.isBuffer = function(a) {
    return a != null && a._isBuffer === true && a !== o.prototype;
  }, o.compare = function(a, l) {
    if (Ye(a, Uint8Array) && (a = o.from(a, a.offset, a.byteLength)), Ye(l, Uint8Array) && (l = o.from(l, l.offset, l.byteLength)), !o.isBuffer(a) || !o.isBuffer(l)) throw new TypeError('The "buf1", "buf2" arguments must be one of type Buffer or Uint8Array');
    if (a === l) return 0;
    let E = a.length, C = l.length;
    for (let N2 = 0, F = Math.min(E, C); N2 < F; ++N2) if (a[N2] !== l[N2]) {
      E = a[N2], C = l[N2];
      break;
    }
    return E < C ? -1 : C < E ? 1 : 0;
  }, o.isEncoding = function(a) {
    switch (String(a).toLowerCase()) {
      case "hex":
      case "utf8":
      case "utf-8":
      case "ascii":
      case "latin1":
      case "binary":
      case "base64":
      case "ucs2":
      case "ucs-2":
      case "utf16le":
      case "utf-16le":
        return true;
      default:
        return false;
    }
  }, o.concat = function(a, l) {
    if (!Array.isArray(a)) throw new TypeError('"list" argument must be an Array of Buffers');
    if (a.length === 0) return o.alloc(0);
    let E;
    if (l === void 0) for (l = 0, E = 0; E < a.length; ++E) l += a[E].length;
    let C = o.allocUnsafe(l), N2 = 0;
    for (E = 0; E < a.length; ++E) {
      let F = a[E];
      if (Ye(F, Uint8Array)) N2 + F.length > C.length ? (o.isBuffer(F) || (F = o.from(F)), F.copy(C, N2)) : Uint8Array.prototype.set.call(C, F, N2);
      else if (o.isBuffer(F)) F.copy(C, N2);
      else throw new TypeError('"list" argument must be an Array of Buffers');
      N2 += F.length;
    }
    return C;
  };
  function w(g, a) {
    if (o.isBuffer(g)) return g.length;
    if (ArrayBuffer.isView(g) || Ye(g, ArrayBuffer)) return g.byteLength;
    if (typeof g != "string") throw new TypeError('The "string" argument must be one of type string, Buffer, or ArrayBuffer. Received type ' + typeof g);
    let l = g.length, E = arguments.length > 2 && arguments[2] === true;
    if (!E && l === 0) return 0;
    let C = false;
    for (; ; ) switch (a) {
      case "ascii":
      case "latin1":
      case "binary":
        return l;
      case "utf8":
      case "utf-8":
        return wt(g).length;
      case "ucs2":
      case "ucs-2":
      case "utf16le":
      case "utf-16le":
        return l * 2;
      case "hex":
        return l >>> 1;
      case "base64":
        return oi(g).length;
      default:
        if (C) return E ? -1 : wt(g).length;
        a = ("" + a).toLowerCase(), C = true;
    }
  }
  o.byteLength = w;
  function R(g, a, l) {
    let E = false;
    if ((a === void 0 || a < 0) && (a = 0), a > this.length || ((l === void 0 || l > this.length) && (l = this.length), l <= 0) || (l >>>= 0, a >>>= 0, l <= a)) return "";
    for (g || (g = "utf8"); ; ) switch (g) {
      case "hex":
        return V(this, a, l);
      case "utf8":
      case "utf-8":
        return W(this, a, l);
      case "ascii":
        return ee(this, a, l);
      case "latin1":
      case "binary":
        return z(this, a, l);
      case "base64":
        return U(this, a, l);
      case "ucs2":
      case "ucs-2":
      case "utf16le":
      case "utf-16le":
        return te(this, a, l);
      default:
        if (E) throw new TypeError("Unknown encoding: " + g);
        g = (g + "").toLowerCase(), E = true;
    }
  }
  o.prototype._isBuffer = true;
  function A(g, a, l) {
    let E = g[a];
    g[a] = g[l], g[l] = E;
  }
  o.prototype.swap16 = function() {
    let a = this.length;
    if (a % 2 !== 0) throw new RangeError("Buffer size must be a multiple of 16-bits");
    for (let l = 0; l < a; l += 2) A(this, l, l + 1);
    return this;
  }, o.prototype.swap32 = function() {
    let a = this.length;
    if (a % 4 !== 0) throw new RangeError("Buffer size must be a multiple of 32-bits");
    for (let l = 0; l < a; l += 4) A(this, l, l + 3), A(this, l + 1, l + 2);
    return this;
  }, o.prototype.swap64 = function() {
    let a = this.length;
    if (a % 8 !== 0) throw new RangeError("Buffer size must be a multiple of 64-bits");
    for (let l = 0; l < a; l += 8) A(this, l, l + 7), A(this, l + 1, l + 6), A(this, l + 2, l + 5), A(this, l + 3, l + 4);
    return this;
  }, o.prototype.toString = function() {
    let a = this.length;
    return a === 0 ? "" : arguments.length === 0 ? W(this, 0, a) : R.apply(this, arguments);
  }, o.prototype.toLocaleString = o.prototype.toString, o.prototype.equals = function(a) {
    if (!o.isBuffer(a)) throw new TypeError("Argument must be a Buffer");
    return this === a ? true : o.compare(this, a) === 0;
  }, o.prototype.inspect = function() {
    let a = "", l = ar.INSPECT_MAX_BYTES;
    return a = this.toString("hex", 0, l).replace(/(.{2})/g, "$1 ").trim(), this.length > l && (a += " ... "), "<Buffer " + a + ">";
  }, r && (o.prototype[r] = o.prototype.inspect), o.prototype.compare = function(a, l, E, C, N2) {
    if (Ye(a, Uint8Array) && (a = o.from(a, a.offset, a.byteLength)), !o.isBuffer(a)) throw new TypeError('The "target" argument must be one of type Buffer or Uint8Array. Received type ' + typeof a);
    if (l === void 0 && (l = 0), E === void 0 && (E = a ? a.length : 0), C === void 0 && (C = 0), N2 === void 0 && (N2 = this.length), l < 0 || E > a.length || C < 0 || N2 > this.length) throw new RangeError("out of range index");
    if (C >= N2 && l >= E) return 0;
    if (C >= N2) return -1;
    if (l >= E) return 1;
    if (l >>>= 0, E >>>= 0, C >>>= 0, N2 >>>= 0, this === a) return 0;
    let F = N2 - C, k = E - l, M2 = Math.min(F, k), re = this.slice(C, N2), ie = a.slice(l, E);
    for (let oe = 0; oe < M2; ++oe) if (re[oe] !== ie[oe]) {
      F = re[oe], k = ie[oe];
      break;
    }
    return F < k ? -1 : k < F ? 1 : 0;
  };
  function y(g, a, l, E, C) {
    if (g.length === 0) return -1;
    if (typeof l == "string" ? (E = l, l = 0) : l > 2147483647 ? l = 2147483647 : l < -2147483648 && (l = -2147483648), l = +l, an(l) && (l = C ? 0 : g.length - 1), l < 0 && (l = g.length + l), l >= g.length) {
      if (C) return -1;
      l = g.length - 1;
    } else if (l < 0) if (C) l = 0;
    else return -1;
    if (typeof a == "string" && (a = o.from(a, E)), o.isBuffer(a)) return a.length === 0 ? -1 : O(g, a, l, E, C);
    if (typeof a == "number") return a = a & 255, typeof Uint8Array.prototype.indexOf == "function" ? C ? Uint8Array.prototype.indexOf.call(g, a, l) : Uint8Array.prototype.lastIndexOf.call(g, a, l) : O(g, [a], l, E, C);
    throw new TypeError("val must be string, number or Buffer");
  }
  function O(g, a, l, E, C) {
    let N2 = 1, F = g.length, k = a.length;
    if (E !== void 0 && (E = String(E).toLowerCase(), E === "ucs2" || E === "ucs-2" || E === "utf16le" || E === "utf-16le")) {
      if (g.length < 2 || a.length < 2) return -1;
      N2 = 2, F /= 2, k /= 2, l /= 2;
    }
    function M2(ie, oe) {
      return N2 === 1 ? ie[oe] : ie.readUInt16BE(oe * N2);
    }
    let re;
    if (C) {
      let ie = -1;
      for (re = l; re < F; re++) if (M2(g, re) === M2(a, ie === -1 ? 0 : re - ie)) {
        if (ie === -1 && (ie = re), re - ie + 1 === k) return ie * N2;
      } else ie !== -1 && (re -= re - ie), ie = -1;
    } else for (l + k > F && (l = F - k), re = l; re >= 0; re--) {
      let ie = true;
      for (let oe = 0; oe < k; oe++) if (M2(g, re + oe) !== M2(a, oe)) {
        ie = false;
        break;
      }
      if (ie) return re;
    }
    return -1;
  }
  o.prototype.includes = function(a, l, E) {
    return this.indexOf(a, l, E) !== -1;
  }, o.prototype.indexOf = function(a, l, E) {
    return y(this, a, l, E, true);
  }, o.prototype.lastIndexOf = function(a, l, E) {
    return y(this, a, l, E, false);
  };
  function v(g, a, l, E) {
    l = Number(l) || 0;
    let C = g.length - l;
    E ? (E = Number(E), E > C && (E = C)) : E = C;
    let N2 = a.length;
    E > N2 / 2 && (E = N2 / 2);
    let F;
    for (F = 0; F < E; ++F) {
      let k = parseInt(a.substr(F * 2, 2), 16);
      if (an(k)) return F;
      g[l + F] = k;
    }
    return F;
  }
  function B(g, a, l, E) {
    return xr(wt(a, g.length - l), g, l, E);
  }
  function D(g, a, l, E) {
    return xr(vt(a), g, l, E);
  }
  function q(g, a, l, E) {
    return xr(oi(a), g, l, E);
  }
  function K(g, a, l, E) {
    return xr(sn(a, g.length - l), g, l, E);
  }
  o.prototype.write = function(a, l, E, C) {
    if (l === void 0) C = "utf8", E = this.length, l = 0;
    else if (E === void 0 && typeof l == "string") C = l, E = this.length, l = 0;
    else if (isFinite(l)) l = l >>> 0, isFinite(E) ? (E = E >>> 0, C === void 0 && (C = "utf8")) : (C = E, E = void 0);
    else throw new Error("Buffer.write(string, encoding, offset[, length]) is no longer supported");
    let N2 = this.length - l;
    if ((E === void 0 || E > N2) && (E = N2), a.length > 0 && (E < 0 || l < 0) || l > this.length) throw new RangeError("Attempt to write outside buffer bounds");
    C || (C = "utf8");
    let F = false;
    for (; ; ) switch (C) {
      case "hex":
        return v(this, a, l, E);
      case "utf8":
      case "utf-8":
        return B(this, a, l, E);
      case "ascii":
      case "latin1":
      case "binary":
        return D(this, a, l, E);
      case "base64":
        return q(this, a, l, E);
      case "ucs2":
      case "ucs-2":
      case "utf16le":
      case "utf-16le":
        return K(this, a, l, E);
      default:
        if (F) throw new TypeError("Unknown encoding: " + C);
        C = ("" + C).toLowerCase(), F = true;
    }
  }, o.prototype.toJSON = function() {
    return { type: "Buffer", data: Array.prototype.slice.call(this._arr || this, 0) };
  };
  function U(g, a, l) {
    return a === 0 && l === g.length ? t.fromByteArray(g) : t.fromByteArray(g.slice(a, l));
  }
  function W(g, a, l) {
    l = Math.min(g.length, l);
    let E = [], C = a;
    for (; C < l; ) {
      let N2 = g[C], F = null, k = N2 > 239 ? 4 : N2 > 223 ? 3 : N2 > 191 ? 2 : 1;
      if (C + k <= l) {
        let M2, re, ie, oe;
        switch (k) {
          case 1:
            N2 < 128 && (F = N2);
            break;
          case 2:
            M2 = g[C + 1], (M2 & 192) === 128 && (oe = (N2 & 31) << 6 | M2 & 63, oe > 127 && (F = oe));
            break;
          case 3:
            M2 = g[C + 1], re = g[C + 2], (M2 & 192) === 128 && (re & 192) === 128 && (oe = (N2 & 15) << 12 | (M2 & 63) << 6 | re & 63, oe > 2047 && (oe < 55296 || oe > 57343) && (F = oe));
            break;
          case 4:
            M2 = g[C + 1], re = g[C + 2], ie = g[C + 3], (M2 & 192) === 128 && (re & 192) === 128 && (ie & 192) === 128 && (oe = (N2 & 15) << 18 | (M2 & 63) << 12 | (re & 63) << 6 | ie & 63, oe > 65535 && oe < 1114112 && (F = oe));
        }
      }
      F === null ? (F = 65533, k = 1) : F > 65535 && (F -= 65536, E.push(F >>> 10 & 1023 | 55296), F = 56320 | F & 1023), E.push(F), C += k;
    }
    return J(E);
  }
  let G2 = 4096;
  function J(g) {
    let a = g.length;
    if (a <= G2) return String.fromCharCode.apply(String, g);
    let l = "", E = 0;
    for (; E < a; ) l += String.fromCharCode.apply(String, g.slice(E, E += G2));
    return l;
  }
  function ee(g, a, l) {
    let E = "";
    l = Math.min(g.length, l);
    for (let C = a; C < l; ++C) E += String.fromCharCode(g[C] & 127);
    return E;
  }
  function z(g, a, l) {
    let E = "";
    l = Math.min(g.length, l);
    for (let C = a; C < l; ++C) E += String.fromCharCode(g[C]);
    return E;
  }
  function V(g, a, l) {
    let E = g.length;
    (!a || a < 0) && (a = 0), (!l || l < 0 || l > E) && (l = E);
    let C = "";
    for (let N2 = a; N2 < l; ++N2) C += wo[g[N2]];
    return C;
  }
  function te(g, a, l) {
    let E = g.slice(a, l), C = "";
    for (let N2 = 0; N2 < E.length - 1; N2 += 2) C += String.fromCharCode(E[N2] + E[N2 + 1] * 256);
    return C;
  }
  o.prototype.slice = function(a, l) {
    let E = this.length;
    a = ~~a, l = l === void 0 ? E : ~~l, a < 0 ? (a += E, a < 0 && (a = 0)) : a > E && (a = E), l < 0 ? (l += E, l < 0 && (l = 0)) : l > E && (l = E), l < a && (l = a);
    let C = this.subarray(a, l);
    return Object.setPrototypeOf(C, o.prototype), C;
  };
  function Y(g, a, l) {
    if (g % 1 !== 0 || g < 0) throw new RangeError("offset is not uint");
    if (g + a > l) throw new RangeError("Trying to access beyond buffer length");
  }
  o.prototype.readUintLE = o.prototype.readUIntLE = function(a, l, E) {
    a = a >>> 0, l = l >>> 0, E || Y(a, l, this.length);
    let C = this[a], N2 = 1, F = 0;
    for (; ++F < l && (N2 *= 256); ) C += this[a + F] * N2;
    return C;
  }, o.prototype.readUintBE = o.prototype.readUIntBE = function(a, l, E) {
    a = a >>> 0, l = l >>> 0, E || Y(a, l, this.length);
    let C = this[a + --l], N2 = 1;
    for (; l > 0 && (N2 *= 256); ) C += this[a + --l] * N2;
    return C;
  }, o.prototype.readUint8 = o.prototype.readUInt8 = function(a, l) {
    return a = a >>> 0, l || Y(a, 1, this.length), this[a];
  }, o.prototype.readUint16LE = o.prototype.readUInt16LE = function(a, l) {
    return a = a >>> 0, l || Y(a, 2, this.length), this[a] | this[a + 1] << 8;
  }, o.prototype.readUint16BE = o.prototype.readUInt16BE = function(a, l) {
    return a = a >>> 0, l || Y(a, 2, this.length), this[a] << 8 | this[a + 1];
  }, o.prototype.readUint32LE = o.prototype.readUInt32LE = function(a, l) {
    return a = a >>> 0, l || Y(a, 4, this.length), (this[a] | this[a + 1] << 8 | this[a + 2] << 16) + this[a + 3] * 16777216;
  }, o.prototype.readUint32BE = o.prototype.readUInt32BE = function(a, l) {
    return a = a >>> 0, l || Y(a, 4, this.length), this[a] * 16777216 + (this[a + 1] << 16 | this[a + 2] << 8 | this[a + 3]);
  }, o.prototype.readBigUInt64LE = nt(function(a) {
    a = a >>> 0, xe(a, "offset");
    let l = this[a], E = this[a + 7];
    (l === void 0 || E === void 0) && rt(a, this.length - 8);
    let C = l + this[++a] * 2 ** 8 + this[++a] * 2 ** 16 + this[++a] * 2 ** 24, N2 = this[++a] + this[++a] * 2 ** 8 + this[++a] * 2 ** 16 + E * 2 ** 24;
    return BigInt(C) + (BigInt(N2) << BigInt(32));
  }), o.prototype.readBigUInt64BE = nt(function(a) {
    a = a >>> 0, xe(a, "offset");
    let l = this[a], E = this[a + 7];
    (l === void 0 || E === void 0) && rt(a, this.length - 8);
    let C = l * 2 ** 24 + this[++a] * 2 ** 16 + this[++a] * 2 ** 8 + this[++a], N2 = this[++a] * 2 ** 24 + this[++a] * 2 ** 16 + this[++a] * 2 ** 8 + E;
    return (BigInt(C) << BigInt(32)) + BigInt(N2);
  }), o.prototype.readIntLE = function(a, l, E) {
    a = a >>> 0, l = l >>> 0, E || Y(a, l, this.length);
    let C = this[a], N2 = 1, F = 0;
    for (; ++F < l && (N2 *= 256); ) C += this[a + F] * N2;
    return N2 *= 128, C >= N2 && (C -= Math.pow(2, 8 * l)), C;
  }, o.prototype.readIntBE = function(a, l, E) {
    a = a >>> 0, l = l >>> 0, E || Y(a, l, this.length);
    let C = l, N2 = 1, F = this[a + --C];
    for (; C > 0 && (N2 *= 256); ) F += this[a + --C] * N2;
    return N2 *= 128, F >= N2 && (F -= Math.pow(2, 8 * l)), F;
  }, o.prototype.readInt8 = function(a, l) {
    return a = a >>> 0, l || Y(a, 1, this.length), this[a] & 128 ? (255 - this[a] + 1) * -1 : this[a];
  }, o.prototype.readInt16LE = function(a, l) {
    a = a >>> 0, l || Y(a, 2, this.length);
    let E = this[a] | this[a + 1] << 8;
    return E & 32768 ? E | 4294901760 : E;
  }, o.prototype.readInt16BE = function(a, l) {
    a = a >>> 0, l || Y(a, 2, this.length);
    let E = this[a + 1] | this[a] << 8;
    return E & 32768 ? E | 4294901760 : E;
  }, o.prototype.readInt32LE = function(a, l) {
    return a = a >>> 0, l || Y(a, 4, this.length), this[a] | this[a + 1] << 8 | this[a + 2] << 16 | this[a + 3] << 24;
  }, o.prototype.readInt32BE = function(a, l) {
    return a = a >>> 0, l || Y(a, 4, this.length), this[a] << 24 | this[a + 1] << 16 | this[a + 2] << 8 | this[a + 3];
  }, o.prototype.readBigInt64LE = nt(function(a) {
    a = a >>> 0, xe(a, "offset");
    let l = this[a], E = this[a + 7];
    (l === void 0 || E === void 0) && rt(a, this.length - 8);
    let C = this[a + 4] + this[a + 5] * 2 ** 8 + this[a + 6] * 2 ** 16 + (E << 24);
    return (BigInt(C) << BigInt(32)) + BigInt(l + this[++a] * 2 ** 8 + this[++a] * 2 ** 16 + this[++a] * 2 ** 24);
  }), o.prototype.readBigInt64BE = nt(function(a) {
    a = a >>> 0, xe(a, "offset");
    let l = this[a], E = this[a + 7];
    (l === void 0 || E === void 0) && rt(a, this.length - 8);
    let C = (l << 24) + this[++a] * 2 ** 16 + this[++a] * 2 ** 8 + this[++a];
    return (BigInt(C) << BigInt(32)) + BigInt(this[++a] * 2 ** 24 + this[++a] * 2 ** 16 + this[++a] * 2 ** 8 + E);
  }), o.prototype.readFloatLE = function(a, l) {
    return a = a >>> 0, l || Y(a, 4, this.length), e.read(this, a, true, 23, 4);
  }, o.prototype.readFloatBE = function(a, l) {
    return a = a >>> 0, l || Y(a, 4, this.length), e.read(this, a, false, 23, 4);
  }, o.prototype.readDoubleLE = function(a, l) {
    return a = a >>> 0, l || Y(a, 8, this.length), e.read(this, a, true, 52, 8);
  }, o.prototype.readDoubleBE = function(a, l) {
    return a = a >>> 0, l || Y(a, 8, this.length), e.read(this, a, false, 52, 8);
  };
  function X(g, a, l, E, C, N2) {
    if (!o.isBuffer(g)) throw new TypeError('"buffer" argument must be a Buffer instance');
    if (a > C || a < N2) throw new RangeError('"value" argument is out of bounds');
    if (l + E > g.length) throw new RangeError("Index out of range");
  }
  o.prototype.writeUintLE = o.prototype.writeUIntLE = function(a, l, E, C) {
    if (a = +a, l = l >>> 0, E = E >>> 0, !C) {
      let k = Math.pow(2, 8 * E) - 1;
      X(this, a, l, E, k, 0);
    }
    let N2 = 1, F = 0;
    for (this[l] = a & 255; ++F < E && (N2 *= 256); ) this[l + F] = a / N2 & 255;
    return l + E;
  }, o.prototype.writeUintBE = o.prototype.writeUIntBE = function(a, l, E, C) {
    if (a = +a, l = l >>> 0, E = E >>> 0, !C) {
      let k = Math.pow(2, 8 * E) - 1;
      X(this, a, l, E, k, 0);
    }
    let N2 = E - 1, F = 1;
    for (this[l + N2] = a & 255; --N2 >= 0 && (F *= 256); ) this[l + N2] = a / F & 255;
    return l + E;
  }, o.prototype.writeUint8 = o.prototype.writeUInt8 = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 1, 255, 0), this[l] = a & 255, l + 1;
  }, o.prototype.writeUint16LE = o.prototype.writeUInt16LE = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 2, 65535, 0), this[l] = a & 255, this[l + 1] = a >>> 8, l + 2;
  }, o.prototype.writeUint16BE = o.prototype.writeUInt16BE = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 2, 65535, 0), this[l] = a >>> 8, this[l + 1] = a & 255, l + 2;
  }, o.prototype.writeUint32LE = o.prototype.writeUInt32LE = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 4, 4294967295, 0), this[l + 3] = a >>> 24, this[l + 2] = a >>> 16, this[l + 1] = a >>> 8, this[l] = a & 255, l + 4;
  }, o.prototype.writeUint32BE = o.prototype.writeUInt32BE = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 4, 4294967295, 0), this[l] = a >>> 24, this[l + 1] = a >>> 16, this[l + 2] = a >>> 8, this[l + 3] = a & 255, l + 4;
  };
  function ce(g, a, l, E, C) {
    Te(a, E, C, g, l, 7);
    let N2 = Number(a & BigInt(4294967295));
    g[l++] = N2, N2 = N2 >> 8, g[l++] = N2, N2 = N2 >> 8, g[l++] = N2, N2 = N2 >> 8, g[l++] = N2;
    let F = Number(a >> BigInt(32) & BigInt(4294967295));
    return g[l++] = F, F = F >> 8, g[l++] = F, F = F >> 8, g[l++] = F, F = F >> 8, g[l++] = F, l;
  }
  function Z(g, a, l, E, C) {
    Te(a, E, C, g, l, 7);
    let N2 = Number(a & BigInt(4294967295));
    g[l + 7] = N2, N2 = N2 >> 8, g[l + 6] = N2, N2 = N2 >> 8, g[l + 5] = N2, N2 = N2 >> 8, g[l + 4] = N2;
    let F = Number(a >> BigInt(32) & BigInt(4294967295));
    return g[l + 3] = F, F = F >> 8, g[l + 2] = F, F = F >> 8, g[l + 1] = F, F = F >> 8, g[l] = F, l + 8;
  }
  o.prototype.writeBigUInt64LE = nt(function(a, l = 0) {
    return ce(this, a, l, BigInt(0), BigInt("0xffffffffffffffff"));
  }), o.prototype.writeBigUInt64BE = nt(function(a, l = 0) {
    return Z(this, a, l, BigInt(0), BigInt("0xffffffffffffffff"));
  }), o.prototype.writeIntLE = function(a, l, E, C) {
    if (a = +a, l = l >>> 0, !C) {
      let M2 = Math.pow(2, 8 * E - 1);
      X(this, a, l, E, M2 - 1, -M2);
    }
    let N2 = 0, F = 1, k = 0;
    for (this[l] = a & 255; ++N2 < E && (F *= 256); ) a < 0 && k === 0 && this[l + N2 - 1] !== 0 && (k = 1), this[l + N2] = (a / F >> 0) - k & 255;
    return l + E;
  }, o.prototype.writeIntBE = function(a, l, E, C) {
    if (a = +a, l = l >>> 0, !C) {
      let M2 = Math.pow(2, 8 * E - 1);
      X(this, a, l, E, M2 - 1, -M2);
    }
    let N2 = E - 1, F = 1, k = 0;
    for (this[l + N2] = a & 255; --N2 >= 0 && (F *= 256); ) a < 0 && k === 0 && this[l + N2 + 1] !== 0 && (k = 1), this[l + N2] = (a / F >> 0) - k & 255;
    return l + E;
  }, o.prototype.writeInt8 = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 1, 127, -128), a < 0 && (a = 255 + a + 1), this[l] = a & 255, l + 1;
  }, o.prototype.writeInt16LE = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 2, 32767, -32768), this[l] = a & 255, this[l + 1] = a >>> 8, l + 2;
  }, o.prototype.writeInt16BE = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 2, 32767, -32768), this[l] = a >>> 8, this[l + 1] = a & 255, l + 2;
  }, o.prototype.writeInt32LE = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 4, 2147483647, -2147483648), this[l] = a & 255, this[l + 1] = a >>> 8, this[l + 2] = a >>> 16, this[l + 3] = a >>> 24, l + 4;
  }, o.prototype.writeInt32BE = function(a, l, E) {
    return a = +a, l = l >>> 0, E || X(this, a, l, 4, 2147483647, -2147483648), a < 0 && (a = 4294967295 + a + 1), this[l] = a >>> 24, this[l + 1] = a >>> 16, this[l + 2] = a >>> 8, this[l + 3] = a & 255, l + 4;
  }, o.prototype.writeBigInt64LE = nt(function(a, l = 0) {
    return ce(this, a, l, -BigInt("0x8000000000000000"), BigInt("0x7fffffffffffffff"));
  }), o.prototype.writeBigInt64BE = nt(function(a, l = 0) {
    return Z(this, a, l, -BigInt("0x8000000000000000"), BigInt("0x7fffffffffffffff"));
  });
  function ne(g, a, l, E, C, N2) {
    if (l + E > g.length) throw new RangeError("Index out of range");
    if (l < 0) throw new RangeError("Index out of range");
  }
  function de(g, a, l, E, C) {
    return a = +a, l = l >>> 0, C || ne(g, a, l, 4), e.write(g, a, l, E, 23, 4), l + 4;
  }
  o.prototype.writeFloatLE = function(a, l, E) {
    return de(this, a, l, true, E);
  }, o.prototype.writeFloatBE = function(a, l, E) {
    return de(this, a, l, false, E);
  };
  function me(g, a, l, E, C) {
    return a = +a, l = l >>> 0, C || ne(g, a, l, 8), e.write(g, a, l, E, 52, 8), l + 8;
  }
  o.prototype.writeDoubleLE = function(a, l, E) {
    return me(this, a, l, true, E);
  }, o.prototype.writeDoubleBE = function(a, l, E) {
    return me(this, a, l, false, E);
  }, o.prototype.copy = function(a, l, E, C) {
    if (!o.isBuffer(a)) throw new TypeError("argument should be a Buffer");
    if (E || (E = 0), !C && C !== 0 && (C = this.length), l >= a.length && (l = a.length), l || (l = 0), C > 0 && C < E && (C = E), C === E || a.length === 0 || this.length === 0) return 0;
    if (l < 0) throw new RangeError("targetStart out of bounds");
    if (E < 0 || E >= this.length) throw new RangeError("Index out of range");
    if (C < 0) throw new RangeError("sourceEnd out of bounds");
    C > this.length && (C = this.length), a.length - l < C - E && (C = a.length - l + E);
    let N2 = C - E;
    return this === a && typeof Uint8Array.prototype.copyWithin == "function" ? this.copyWithin(l, E, C) : Uint8Array.prototype.set.call(a, this.subarray(E, C), l), N2;
  }, o.prototype.fill = function(a, l, E, C) {
    if (typeof a == "string") {
      if (typeof l == "string" ? (C = l, l = 0, E = this.length) : typeof E == "string" && (C = E, E = this.length), C !== void 0 && typeof C != "string") throw new TypeError("encoding must be a string");
      if (typeof C == "string" && !o.isEncoding(C)) throw new TypeError("Unknown encoding: " + C);
      if (a.length === 1) {
        let F = a.charCodeAt(0);
        (C === "utf8" && F < 128 || C === "latin1") && (a = F);
      }
    } else typeof a == "number" ? a = a & 255 : typeof a == "boolean" && (a = Number(a));
    if (l < 0 || this.length < l || this.length < E) throw new RangeError("Out of range index");
    if (E <= l) return this;
    l = l >>> 0, E = E === void 0 ? this.length : E >>> 0, a || (a = 0);
    let N2;
    if (typeof a == "number") for (N2 = l; N2 < E; ++N2) this[N2] = a;
    else {
      let F = o.isBuffer(a) ? a : o.from(a, C), k = F.length;
      if (k === 0) throw new TypeError('The value "' + a + '" is invalid for argument "value"');
      for (N2 = 0; N2 < E - l; ++N2) this[N2 + l] = F[N2 % k];
    }
    return this;
  };
  let ye = {};
  function Ae(g, a, l) {
    ye[g] = class extends l {
      constructor() {
        super(), Object.defineProperty(this, "message", { value: a.apply(this, arguments), writable: true, configurable: true }), this.name = `${this.name} [${g}]`, this.stack, delete this.name;
      }
      get code() {
        return g;
      }
      set code(C) {
        Object.defineProperty(this, "code", { configurable: true, enumerable: true, value: C, writable: true });
      }
      toString() {
        return `${this.name} [${g}]: ${this.message}`;
      }
    };
  }
  Ae("ERR_BUFFER_OUT_OF_BOUNDS", function(g) {
    return g ? `${g} is outside of buffer bounds` : "Attempt to access memory outside buffer bounds";
  }, RangeError), Ae("ERR_INVALID_ARG_TYPE", function(g, a) {
    return `The "${g}" argument must be of type number. Received type ${typeof a}`;
  }, TypeError), Ae("ERR_OUT_OF_RANGE", function(g, a, l) {
    let E = `The value of "${g}" is out of range.`, C = l;
    return Number.isInteger(l) && Math.abs(l) > 2 ** 32 ? C = we(String(l)) : typeof l == "bigint" && (C = String(l), (l > BigInt(2) ** BigInt(32) || l < -(BigInt(2) ** BigInt(32))) && (C = we(C)), C += "n"), E += ` It must be ${a}. Received ${C}`, E;
  }, RangeError);
  function we(g) {
    let a = "", l = g.length, E = g[0] === "-" ? 1 : 0;
    for (; l >= E + 4; l -= 3) a = `_${g.slice(l - 3, l)}${a}`;
    return `${g.slice(0, l)}${a}`;
  }
  function ve(g, a, l) {
    xe(a, "offset"), (g[a] === void 0 || g[a + l] === void 0) && rt(a, g.length - (l + 1));
  }
  function Te(g, a, l, E, C, N2) {
    if (g > l || g < a) {
      let F = typeof a == "bigint" ? "n" : "", k;
      throw a === 0 || a === BigInt(0) ? k = `>= 0${F} and < 2${F} ** ${(N2 + 1) * 8}${F}` : k = `>= -(2${F} ** ${(N2 + 1) * 8 - 1}${F}) and < 2 ** ${(N2 + 1) * 8 - 1}${F}`, new ye.ERR_OUT_OF_RANGE("value", k, g);
    }
    ve(E, C, N2);
  }
  function xe(g, a) {
    if (typeof g != "number") throw new ye.ERR_INVALID_ARG_TYPE(a, "number", g);
  }
  function rt(g, a, l) {
    throw Math.floor(g) !== g ? (xe(g, l), new ye.ERR_OUT_OF_RANGE("offset", "an integer", g)) : a < 0 ? new ye.ERR_BUFFER_OUT_OF_BOUNDS() : new ye.ERR_OUT_OF_RANGE("offset", `>= 0 and <= ${a}`, g);
  }
  let Oe = /[^+/0-9A-Za-z-_]/g;
  function Me(g) {
    if (g = g.split("=")[0], g = g.trim().replace(Oe, ""), g.length < 2) return "";
    for (; g.length % 4 !== 0; ) g = g + "=";
    return g;
  }
  function wt(g, a) {
    a = a || 1 / 0;
    let l, E = g.length, C = null, N2 = [];
    for (let F = 0; F < E; ++F) {
      if (l = g.charCodeAt(F), l > 55295 && l < 57344) {
        if (!C) {
          if (l > 56319) {
            (a -= 3) > -1 && N2.push(239, 191, 189);
            continue;
          } else if (F + 1 === E) {
            (a -= 3) > -1 && N2.push(239, 191, 189);
            continue;
          }
          C = l;
          continue;
        }
        if (l < 56320) {
          (a -= 3) > -1 && N2.push(239, 191, 189), C = l;
          continue;
        }
        l = (C - 55296 << 10 | l - 56320) + 65536;
      } else C && (a -= 3) > -1 && N2.push(239, 191, 189);
      if (C = null, l < 128) {
        if ((a -= 1) < 0) break;
        N2.push(l);
      } else if (l < 2048) {
        if ((a -= 2) < 0) break;
        N2.push(l >> 6 | 192, l & 63 | 128);
      } else if (l < 65536) {
        if ((a -= 3) < 0) break;
        N2.push(l >> 12 | 224, l >> 6 & 63 | 128, l & 63 | 128);
      } else if (l < 1114112) {
        if ((a -= 4) < 0) break;
        N2.push(l >> 18 | 240, l >> 12 & 63 | 128, l >> 6 & 63 | 128, l & 63 | 128);
      } else throw new Error("Invalid code point");
    }
    return N2;
  }
  function vt(g) {
    let a = [];
    for (let l = 0; l < g.length; ++l) a.push(g.charCodeAt(l) & 255);
    return a;
  }
  function sn(g, a) {
    let l, E, C, N2 = [];
    for (let F = 0; F < g.length && !((a -= 2) < 0); ++F) l = g.charCodeAt(F), E = l >> 8, C = l % 256, N2.push(C), N2.push(E);
    return N2;
  }
  function oi(g) {
    return t.toByteArray(Me(g));
  }
  function xr(g, a, l, E) {
    let C;
    for (C = 0; C < E && !(C + l >= a.length || C >= g.length); ++C) a[C + l] = g[C];
    return C;
  }
  function Ye(g, a) {
    return g instanceof a || g != null && g.constructor != null && g.constructor.name != null && g.constructor.name === a.name;
  }
  function an(g) {
    return g !== g;
  }
  let wo = (function() {
    let g = "0123456789abcdef", a = new Array(256);
    for (let l = 0; l < 16; ++l) {
      let E = l * 16;
      for (let C = 0; C < 16; ++C) a[E + C] = g[l] + g[C];
    }
    return a;
  })();
  function nt(g) {
    return typeof BigInt > "u" ? vo : g;
  }
  function vo() {
    throw new Error("BigInt not supported");
  }
  return ar;
}
var ln;
var Ec;
var fi;
var Ac;
var ar;
var Ic;
var Pc = je(() => {
  x();
  T();
  P2();
  ln = {}, Ec = false;
  fi = {}, Ac = false;
  ar = {}, Ic = false;
});
var Be = {};
Or(Be, { Buffer: () => $, INSPECT_MAX_BYTES: () => qy, default: () => $t, kMaxLength: () => Dy });
var $t;
var $;
var qy;
var Dy;
var Re = je(() => {
  x();
  T();
  P2();
  Pc();
  $t = xc();
  $t.Buffer;
  $t.SlowBuffer;
  $t.INSPECT_MAX_BYTES;
  $t.kMaxLength;
  $ = $t.Buffer, qy = $t.INSPECT_MAX_BYTES, Dy = $t.kMaxLength;
});
var T = je(() => {
  Re();
});
var Ee = H((Bx, Tc) => {
  "use strict";
  x();
  T();
  P2();
  var No = class extends Error {
    constructor(e) {
      if (!Array.isArray(e)) throw new TypeError(`Expected input to be an Array, got ${typeof e}`);
      let r = "";
      for (let n = 0; n < e.length; n++) r += `    ${e[n].stack}
`;
      super(r), this.name = "AggregateError", this.errors = e;
    }
  };
  Tc.exports = { AggregateError: No, ArrayIsArray(t) {
    return Array.isArray(t);
  }, ArrayPrototypeIncludes(t, e) {
    return t.includes(e);
  }, ArrayPrototypeIndexOf(t, e) {
    return t.indexOf(e);
  }, ArrayPrototypeJoin(t, e) {
    return t.join(e);
  }, ArrayPrototypeMap(t, e) {
    return t.map(e);
  }, ArrayPrototypePop(t, e) {
    return t.pop(e);
  }, ArrayPrototypePush(t, e) {
    return t.push(e);
  }, ArrayPrototypeSlice(t, e, r) {
    return t.slice(e, r);
  }, Error, FunctionPrototypeCall(t, e, ...r) {
    return t.call(e, ...r);
  }, FunctionPrototypeSymbolHasInstance(t, e) {
    return Function.prototype[Symbol.hasInstance].call(t, e);
  }, MathFloor: Math.floor, Number, NumberIsInteger: Number.isInteger, NumberIsNaN: Number.isNaN, NumberMAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER, NumberMIN_SAFE_INTEGER: Number.MIN_SAFE_INTEGER, NumberParseInt: Number.parseInt, ObjectDefineProperties(t, e) {
    return Object.defineProperties(t, e);
  }, ObjectDefineProperty(t, e, r) {
    return Object.defineProperty(t, e, r);
  }, ObjectGetOwnPropertyDescriptor(t, e) {
    return Object.getOwnPropertyDescriptor(t, e);
  }, ObjectKeys(t) {
    return Object.keys(t);
  }, ObjectSetPrototypeOf(t, e) {
    return Object.setPrototypeOf(t, e);
  }, Promise, PromisePrototypeCatch(t, e) {
    return t.catch(e);
  }, PromisePrototypeThen(t, e, r) {
    return t.then(e, r);
  }, PromiseReject(t) {
    return Promise.reject(t);
  }, PromiseResolve(t) {
    return Promise.resolve(t);
  }, ReflectApply: Reflect.apply, RegExpPrototypeTest(t, e) {
    return t.test(e);
  }, SafeSet: Set, String, StringPrototypeSlice(t, e, r) {
    return t.slice(e, r);
  }, StringPrototypeToLowerCase(t) {
    return t.toLowerCase();
  }, StringPrototypeToUpperCase(t) {
    return t.toUpperCase();
  }, StringPrototypeTrim(t) {
    return t.trim();
  }, Symbol, SymbolFor: Symbol.for, SymbolAsyncIterator: Symbol.asyncIterator, SymbolHasInstance: Symbol.hasInstance, SymbolIterator: Symbol.iterator, SymbolDispose: Symbol.dispose || /* @__PURE__ */ Symbol("Symbol.dispose"), SymbolAsyncDispose: Symbol.asyncDispose || /* @__PURE__ */ Symbol("Symbol.asyncDispose"), TypedArrayPrototypeSet(t, e, r) {
    return t.set(e, r);
  }, Boolean, Uint8Array };
});
var Lo = H((Vx, Oc) => {
  "use strict";
  x();
  T();
  P2();
  Oc.exports = { format(t, ...e) {
    return t.replace(/%([sdifj])/g, function(...[r, n]) {
      let i = e.shift();
      return n === "f" ? i.toFixed(6) : n === "j" ? JSON.stringify(i) : n === "s" && typeof i == "object" ? `${i.constructor !== Object ? i.constructor.name : ""} {}`.trim() : i.toString();
    });
  }, inspect(t) {
    switch (typeof t) {
      case "string":
        if (t.includes("'")) if (t.includes('"')) {
          if (!t.includes("`") && !t.includes("${")) return `\`${t}\``;
        } else return `"${t}"`;
        return `'${t}'`;
      case "number":
        return isNaN(t) ? "NaN" : Object.is(t, -0) ? String(t) : t;
      case "bigint":
        return `${String(t)}n`;
      case "boolean":
      case "undefined":
        return String(t);
      case "object":
        return "{}";
    }
  } };
});
var qe = H((eP, Cc) => {
  "use strict";
  x();
  T();
  P2();
  var { format: Uy, inspect: di } = Lo(), { AggregateError: Fy } = Ee(), jy = globalThis.AggregateError || Fy, $y = /* @__PURE__ */ Symbol("kIsNodeError"), Wy = ["string", "function", "number", "object", "Function", "Object", "boolean", "bigint", "symbol"], Vy = /^([A-Z][a-z0-9]*)+$/, Hy = "__node_internal_", hi = {};
  function ur(t, e) {
    if (!t) throw new hi.ERR_INTERNAL_ASSERTION(e);
  }
  function Rc(t) {
    let e = "", r = t.length, n = t[0] === "-" ? 1 : 0;
    for (; r >= n + 4; r -= 3) e = `_${t.slice(r - 3, r)}${e}`;
    return `${t.slice(0, r)}${e}`;
  }
  function zy(t, e, r) {
    if (typeof e == "function") return ur(e.length <= r.length, `Code: ${t}; The provided arguments length (${r.length}) does not match the required ones (${e.length}).`), e(...r);
    let n = (e.match(/%[dfijoOs]/g) || []).length;
    return ur(n === r.length, `Code: ${t}; The provided arguments length (${r.length}) does not match the required ones (${n}).`), r.length === 0 ? e : Uy(e, ...r);
  }
  function Ne(t, e, r) {
    r || (r = Error);
    class n extends r {
      constructor(...s) {
        super(zy(t, e, s));
      }
      toString() {
        return `${this.name} [${t}]: ${this.message}`;
      }
    }
    Object.defineProperties(n.prototype, { name: { value: r.name, writable: true, enumerable: false, configurable: true }, toString: { value() {
      return `${this.name} [${t}]: ${this.message}`;
    }, writable: true, enumerable: false, configurable: true } }), n.prototype.code = t, n.prototype[$y] = true, hi[t] = n;
  }
  function kc(t) {
    let e = Hy + t.name;
    return Object.defineProperty(t, "name", { value: e }), t;
  }
  function Gy2(t, e) {
    if (t && e && t !== e) {
      if (Array.isArray(e.errors)) return e.errors.push(t), e;
      let r = new jy([e, t], e.message);
      return r.code = e.code, r;
    }
    return t || e;
  }
  var qo = class extends Error {
    constructor(e = "The operation was aborted", r = void 0) {
      if (r !== void 0 && typeof r != "object") throw new hi.ERR_INVALID_ARG_TYPE("options", "Object", r);
      super(e, r), this.code = "ABORT_ERR", this.name = "AbortError";
    }
  };
  Ne("ERR_ASSERTION", "%s", Error);
  Ne("ERR_INVALID_ARG_TYPE", (t, e, r) => {
    ur(typeof t == "string", "'name' must be a string"), Array.isArray(e) || (e = [e]);
    let n = "The ";
    t.endsWith(" argument") ? n += `${t} ` : n += `"${t}" ${t.includes(".") ? "property" : "argument"} `, n += "must be ";
    let i = [], s = [], o = [];
    for (let c of e) ur(typeof c == "string", "All expected entries have to be of type string"), Wy.includes(c) ? i.push(c.toLowerCase()) : Vy.test(c) ? s.push(c) : (ur(c !== "object", 'The value "object" should be written as "Object"'), o.push(c));
    if (s.length > 0) {
      let c = i.indexOf("object");
      c !== -1 && (i.splice(i, c, 1), s.push("Object"));
    }
    if (i.length > 0) {
      switch (i.length) {
        case 1:
          n += `of type ${i[0]}`;
          break;
        case 2:
          n += `one of type ${i[0]} or ${i[1]}`;
          break;
        default: {
          let c = i.pop();
          n += `one of type ${i.join(", ")}, or ${c}`;
        }
      }
      (s.length > 0 || o.length > 0) && (n += " or ");
    }
    if (s.length > 0) {
      switch (s.length) {
        case 1:
          n += `an instance of ${s[0]}`;
          break;
        case 2:
          n += `an instance of ${s[0]} or ${s[1]}`;
          break;
        default: {
          let c = s.pop();
          n += `an instance of ${s.join(", ")}, or ${c}`;
        }
      }
      o.length > 0 && (n += " or ");
    }
    switch (o.length) {
      case 0:
        break;
      case 1:
        o[0].toLowerCase() !== o[0] && (n += "an "), n += `${o[0]}`;
        break;
      case 2:
        n += `one of ${o[0]} or ${o[1]}`;
        break;
      default: {
        let c = o.pop();
        n += `one of ${o.join(", ")}, or ${c}`;
      }
    }
    if (r == null) n += `. Received ${r}`;
    else if (typeof r == "function" && r.name) n += `. Received function ${r.name}`;
    else if (typeof r == "object") {
      var u;
      if ((u = r.constructor) !== null && u !== void 0 && u.name) n += `. Received an instance of ${r.constructor.name}`;
      else {
        let c = di(r, { depth: -1 });
        n += `. Received ${c}`;
      }
    } else {
      let c = di(r, { colors: false });
      c.length > 25 && (c = `${c.slice(0, 25)}...`), n += `. Received type ${typeof r} (${c})`;
    }
    return n;
  }, TypeError);
  Ne("ERR_INVALID_ARG_VALUE", (t, e, r = "is invalid") => {
    let n = di(e);
    return n.length > 128 && (n = n.slice(0, 128) + "..."), `The ${t.includes(".") ? "property" : "argument"} '${t}' ${r}. Received ${n}`;
  }, TypeError);
  Ne("ERR_INVALID_RETURN_VALUE", (t, e, r) => {
    var n;
    let i = r != null && (n = r.constructor) !== null && n !== void 0 && n.name ? `instance of ${r.constructor.name}` : `type ${typeof r}`;
    return `Expected ${t} to be returned from the "${e}" function but got ${i}.`;
  }, TypeError);
  Ne("ERR_MISSING_ARGS", (...t) => {
    ur(t.length > 0, "At least one arg needs to be specified");
    let e, r = t.length;
    switch (t = (Array.isArray(t) ? t : [t]).map((n) => `"${n}"`).join(" or "), r) {
      case 1:
        e += `The ${t[0]} argument`;
        break;
      case 2:
        e += `The ${t[0]} and ${t[1]} arguments`;
        break;
      default:
        {
          let n = t.pop();
          e += `The ${t.join(", ")}, and ${n} arguments`;
        }
        break;
    }
    return `${e} must be specified`;
  }, TypeError);
  Ne("ERR_OUT_OF_RANGE", (t, e, r) => {
    ur(e, 'Missing "range" argument');
    let n;
    if (Number.isInteger(r) && Math.abs(r) > 2 ** 32) n = Rc(String(r));
    else if (typeof r == "bigint") {
      n = String(r);
      let i = BigInt(2) ** BigInt(32);
      (r > i || r < -i) && (n = Rc(n)), n += "n";
    } else n = di(r);
    return `The value of "${t}" is out of range. It must be ${e}. Received ${n}`;
  }, RangeError);
  Ne("ERR_MULTIPLE_CALLBACK", "Callback called multiple times", Error);
  Ne("ERR_METHOD_NOT_IMPLEMENTED", "The %s method is not implemented", Error);
  Ne("ERR_STREAM_ALREADY_FINISHED", "Cannot call %s after a stream was finished", Error);
  Ne("ERR_STREAM_CANNOT_PIPE", "Cannot pipe, not readable", Error);
  Ne("ERR_STREAM_DESTROYED", "Cannot call %s after a stream was destroyed", Error);
  Ne("ERR_STREAM_NULL_VALUES", "May not write null values to stream", TypeError);
  Ne("ERR_STREAM_PREMATURE_CLOSE", "Premature close", Error);
  Ne("ERR_STREAM_PUSH_AFTER_EOF", "stream.push() after EOF", Error);
  Ne("ERR_STREAM_UNSHIFT_AFTER_END_EVENT", "stream.unshift() after end event", Error);
  Ne("ERR_STREAM_WRITE_AFTER_END", "write after end", Error);
  Ne("ERR_UNKNOWN_ENCODING", "Unknown encoding: %s", TypeError);
  Cc.exports = { AbortError: qo, aggregateTwoErrors: kc(Gy2), hideStackFrames: kc, codes: hi };
});
var kr = H((cP, pi) => {
  "use strict";
  x();
  T();
  P2();
  var { AbortController: Mc, AbortSignal: Qy } = typeof self < "u" ? self : typeof window < "u" ? window : void 0;
  pi.exports = Mc;
  pi.exports.AbortSignal = Qy;
  pi.exports.default = Mc;
});
var Wt = {};
Or(Wt, { EventEmitter: () => Yy, default: () => cn, defaultMaxListeners: () => Jy, init: () => Xy, listenerCount: () => Zy, on: () => eb, once: () => tb });
function Ky() {
  if (Bc) return gi;
  Bc = true;
  var t = typeof Reflect == "object" ? Reflect : null, e = t && typeof t.apply == "function" ? t.apply : function(y, O, v) {
    return Function.prototype.apply.call(y, O, v);
  }, r;
  t && typeof t.ownKeys == "function" ? r = t.ownKeys : Object.getOwnPropertySymbols ? r = function(y) {
    return Object.getOwnPropertyNames(y).concat(Object.getOwnPropertySymbols(y));
  } : r = function(y) {
    return Object.getOwnPropertyNames(y);
  };
  function n(A) {
    console && console.warn && console.warn(A);
  }
  var i = Number.isNaN || function(y) {
    return y !== y;
  };
  function s() {
    s.init.call(this);
  }
  gi = s, gi.once = m, s.EventEmitter = s, s.prototype._events = void 0, s.prototype._eventsCount = 0, s.prototype._maxListeners = void 0;
  var o = 10;
  function u(A) {
    if (typeof A != "function") throw new TypeError('The "listener" argument must be of type Function. Received type ' + typeof A);
  }
  Object.defineProperty(s, "defaultMaxListeners", { enumerable: true, get: function() {
    return o;
  }, set: function(A) {
    if (typeof A != "number" || A < 0 || i(A)) throw new RangeError('The value of "defaultMaxListeners" is out of range. It must be a non-negative number. Received ' + A + ".");
    o = A;
  } }), s.init = function() {
    (this._events === void 0 || this._events === Object.getPrototypeOf(this)._events) && (this._events = /* @__PURE__ */ Object.create(null), this._eventsCount = 0), this._maxListeners = this._maxListeners || void 0;
  }, s.prototype.setMaxListeners = function(y) {
    if (typeof y != "number" || y < 0 || i(y)) throw new RangeError('The value of "n" is out of range. It must be a non-negative number. Received ' + y + ".");
    return this._maxListeners = y, this;
  };
  function c(A) {
    return A._maxListeners === void 0 ? s.defaultMaxListeners : A._maxListeners;
  }
  s.prototype.getMaxListeners = function() {
    return c(this);
  }, s.prototype.emit = function(y) {
    for (var O = [], v = 1; v < arguments.length; v++) O.push(arguments[v]);
    var B = y === "error", D = this._events;
    if (D !== void 0) B = B && D.error === void 0;
    else if (!B) return false;
    if (B) {
      var q;
      if (O.length > 0 && (q = O[0]), q instanceof Error) throw q;
      var K = new Error("Unhandled error." + (q ? " (" + q.message + ")" : ""));
      throw K.context = q, K;
    }
    var U = D[y];
    if (U === void 0) return false;
    if (typeof U == "function") e(U, this, O);
    else for (var W = U.length, G2 = I2(U, W), v = 0; v < W; ++v) e(G2[v], this, O);
    return true;
  };
  function f(A, y, O, v) {
    var B, D, q;
    if (u(O), D = A._events, D === void 0 ? (D = A._events = /* @__PURE__ */ Object.create(null), A._eventsCount = 0) : (D.newListener !== void 0 && (A.emit("newListener", y, O.listener ? O.listener : O), D = A._events), q = D[y]), q === void 0) q = D[y] = O, ++A._eventsCount;
    else if (typeof q == "function" ? q = D[y] = v ? [O, q] : [q, O] : v ? q.unshift(O) : q.push(O), B = c(A), B > 0 && q.length > B && !q.warned) {
      q.warned = true;
      var K = new Error("Possible EventEmitter memory leak detected. " + q.length + " " + String(y) + " listeners added. Use emitter.setMaxListeners() to increase limit");
      K.name = "MaxListenersExceededWarning", K.emitter = A, K.type = y, K.count = q.length, n(K);
    }
    return A;
  }
  s.prototype.addListener = function(y, O) {
    return f(this, y, O, false);
  }, s.prototype.on = s.prototype.addListener, s.prototype.prependListener = function(y, O) {
    return f(this, y, O, true);
  };
  function d() {
    if (!this.fired) return this.target.removeListener(this.type, this.wrapFn), this.fired = true, arguments.length === 0 ? this.listener.call(this.target) : this.listener.apply(this.target, arguments);
  }
  function h(A, y, O) {
    var v = { fired: false, wrapFn: void 0, target: A, type: y, listener: O }, B = d.bind(v);
    return B.listener = O, v.wrapFn = B, B;
  }
  s.prototype.once = function(y, O) {
    return u(O), this.on(y, h(this, y, O)), this;
  }, s.prototype.prependOnceListener = function(y, O) {
    return u(O), this.prependListener(y, h(this, y, O)), this;
  }, s.prototype.removeListener = function(y, O) {
    var v, B, D, q, K;
    if (u(O), B = this._events, B === void 0) return this;
    if (v = B[y], v === void 0) return this;
    if (v === O || v.listener === O) --this._eventsCount === 0 ? this._events = /* @__PURE__ */ Object.create(null) : (delete B[y], B.removeListener && this.emit("removeListener", y, v.listener || O));
    else if (typeof v != "function") {
      for (D = -1, q = v.length - 1; q >= 0; q--) if (v[q] === O || v[q].listener === O) {
        K = v[q].listener, D = q;
        break;
      }
      if (D < 0) return this;
      D === 0 ? v.shift() : S(v, D), v.length === 1 && (B[y] = v[0]), B.removeListener !== void 0 && this.emit("removeListener", y, K || O);
    }
    return this;
  }, s.prototype.off = s.prototype.removeListener, s.prototype.removeAllListeners = function(y) {
    var O, v, B;
    if (v = this._events, v === void 0) return this;
    if (v.removeListener === void 0) return arguments.length === 0 ? (this._events = /* @__PURE__ */ Object.create(null), this._eventsCount = 0) : v[y] !== void 0 && (--this._eventsCount === 0 ? this._events = /* @__PURE__ */ Object.create(null) : delete v[y]), this;
    if (arguments.length === 0) {
      var D = Object.keys(v), q;
      for (B = 0; B < D.length; ++B) q = D[B], q !== "removeListener" && this.removeAllListeners(q);
      return this.removeAllListeners("removeListener"), this._events = /* @__PURE__ */ Object.create(null), this._eventsCount = 0, this;
    }
    if (O = v[y], typeof O == "function") this.removeListener(y, O);
    else if (O !== void 0) for (B = O.length - 1; B >= 0; B--) this.removeListener(y, O[B]);
    return this;
  };
  function _(A, y, O) {
    var v = A._events;
    if (v === void 0) return [];
    var B = v[y];
    return B === void 0 ? [] : typeof B == "function" ? O ? [B.listener || B] : [B] : O ? b(B) : I2(B, B.length);
  }
  s.prototype.listeners = function(y) {
    return _(this, y, true);
  }, s.prototype.rawListeners = function(y) {
    return _(this, y, false);
  }, s.listenerCount = function(A, y) {
    return typeof A.listenerCount == "function" ? A.listenerCount(y) : p.call(A, y);
  }, s.prototype.listenerCount = p;
  function p(A) {
    var y = this._events;
    if (y !== void 0) {
      var O = y[A];
      if (typeof O == "function") return 1;
      if (O !== void 0) return O.length;
    }
    return 0;
  }
  s.prototype.eventNames = function() {
    return this._eventsCount > 0 ? r(this._events) : [];
  };
  function I2(A, y) {
    for (var O = new Array(y), v = 0; v < y; ++v) O[v] = A[v];
    return O;
  }
  function S(A, y) {
    for (; y + 1 < A.length; y++) A[y] = A[y + 1];
    A.pop();
  }
  function b(A) {
    for (var y = new Array(A.length), O = 0; O < y.length; ++O) y[O] = A[O].listener || A[O];
    return y;
  }
  function m(A, y) {
    return new Promise(function(O, v) {
      function B(q) {
        A.removeListener(y, D), v(q);
      }
      function D() {
        typeof A.removeListener == "function" && A.removeListener("error", B), O([].slice.call(arguments));
      }
      R(A, y, D, { once: true }), y !== "error" && w(A, B, { once: true });
    });
  }
  function w(A, y, O) {
    typeof A.on == "function" && R(A, "error", y, O);
  }
  function R(A, y, O, v) {
    if (typeof A.on == "function") v.once ? A.once(y, O) : A.on(y, O);
    else if (typeof A.addEventListener == "function") A.addEventListener(y, function B(D) {
      v.once && A.removeEventListener(y, B), O(D);
    });
    else throw new TypeError('The "emitter" argument must be of type EventEmitter. Received type ' + typeof A);
  }
  return gi;
}
var gi;
var Bc;
var cn;
var Yy;
var Jy;
var Xy;
var Zy;
var eb;
var tb;
var Vt = je(() => {
  x();
  T();
  P2();
  gi = {}, Bc = false;
  cn = Ky();
  cn.once;
  cn.once = function(t, e) {
    return new Promise((r, n) => {
      function i(...o) {
        s !== void 0 && t.removeListener("error", s), r(o);
      }
      let s;
      e !== "error" && (s = (o) => {
        t.removeListener(name, i), n(o);
      }, t.once("error", s)), t.once(e, i);
    });
  };
  cn.on = function(t, e) {
    let r = [], n = [], i = null, s = false, o = { async next() {
      let f = r.shift();
      if (f) return createIterResult(f, false);
      if (i) {
        let d = Promise.reject(i);
        return i = null, d;
      }
      return s ? createIterResult(void 0, true) : new Promise((d, h) => n.push({ resolve: d, reject: h }));
    }, async return() {
      t.removeListener(e, u), t.removeListener("error", c), s = true;
      for (let f of n) f.resolve(createIterResult(void 0, true));
      return createIterResult(void 0, true);
    }, throw(f) {
      i = f, t.removeListener(e, u), t.removeListener("error", c);
    }, [Symbol.asyncIterator]() {
      return this;
    } };
    return t.on(e, u), t.on("error", c), o;
    function u(...f) {
      let d = n.shift();
      d ? d.resolve(createIterResult(f, false)) : r.push(f);
    }
    function c(f) {
      s = true;
      let d = n.shift();
      d ? d.reject(f) : i = f, o.return();
    }
  };
  ({ EventEmitter: Yy, defaultMaxListeners: Jy, init: Xy, listenerCount: Zy, on: eb, once: tb } = cn);
});
var $e = H((OP, Uo) => {
  "use strict";
  x();
  T();
  P2();
  var rb = (Re(), ge(Be)), { format: nb, inspect: ib } = Lo(), { codes: { ERR_INVALID_ARG_TYPE: Do } } = qe(), { kResistStopPropagation: ob, AggregateError: sb, SymbolDispose: ab } = Ee(), ub = globalThis.AbortSignal || kr().AbortSignal, lb = globalThis.AbortController || kr().AbortController, cb = Object.getPrototypeOf(async function() {
  }).constructor, Nc = globalThis.Blob || rb.Blob, fb = typeof Nc < "u" ? function(e) {
    return e instanceof Nc;
  } : function(e) {
    return false;
  }, Lc = (t, e) => {
    if (t !== void 0 && (t === null || typeof t != "object" || !("aborted" in t))) throw new Do(e, "AbortSignal", t);
  }, db = (t, e) => {
    if (typeof t != "function") throw new Do(e, "Function", t);
  };
  Uo.exports = { AggregateError: sb, kEmptyObject: Object.freeze({}), once(t) {
    let e = false;
    return function(...r) {
      e || (e = true, t.apply(this, r));
    };
  }, createDeferredPromise: function() {
    let t, e;
    return { promise: new Promise((n, i) => {
      t = n, e = i;
    }), resolve: t, reject: e };
  }, promisify(t) {
    return new Promise((e, r) => {
      t((n, ...i) => n ? r(n) : e(...i));
    });
  }, debuglog() {
    return function() {
    };
  }, format: nb, inspect: ib, types: { isAsyncFunction(t) {
    return t instanceof cb;
  }, isArrayBufferView(t) {
    return ArrayBuffer.isView(t);
  } }, isBlob: fb, deprecate(t, e) {
    return t;
  }, addAbortListener: (Vt(), ge(Wt)).addAbortListener || function(e, r) {
    if (e === void 0) throw new Do("signal", "AbortSignal", e);
    Lc(e, "signal"), db(r, "listener");
    let n;
    return e.aborted ? queueMicrotask(() => r()) : (e.addEventListener("abort", r, { __proto__: null, once: true, [ob]: true }), n = () => {
      e.removeEventListener("abort", r);
    }), { __proto__: null, [ab]() {
      var i;
      (i = n) === null || i === void 0 || i();
    } };
  }, AbortSignalAny: ub.any || function(e) {
    if (e.length === 1) return e[0];
    let r = new lb(), n = () => r.abort();
    return e.forEach((i) => {
      Lc(i, "signals"), i.addEventListener("abort", n, { once: true });
    }), r.signal.addEventListener("abort", () => {
      e.forEach((i) => i.removeEventListener("abort", n));
    }, { once: true }), r.signal;
  } };
  Uo.exports.promisify.custom = /* @__PURE__ */ Symbol.for("nodejs.util.promisify.custom");
});
var Mr = H((UP, zc) => {
  "use strict";
  x();
  T();
  P2();
  var { ArrayIsArray: jo, ArrayPrototypeIncludes: Fc, ArrayPrototypeJoin: jc, ArrayPrototypeMap: hb, NumberIsInteger: $o, NumberIsNaN: pb, NumberMAX_SAFE_INTEGER: gb, NumberMIN_SAFE_INTEGER: yb, NumberParseInt: bb, ObjectPrototypeHasOwnProperty: mb, RegExpPrototypeExec: $c, String: _b, StringPrototypeToUpperCase: wb, StringPrototypeTrim: vb } = Ee(), { hideStackFrames: Je, codes: { ERR_SOCKET_BAD_PORT: Sb, ERR_INVALID_ARG_TYPE: De, ERR_INVALID_ARG_VALUE: Cr, ERR_OUT_OF_RANGE: lr, ERR_UNKNOWN_SIGNAL: qc } } = qe(), { normalizeEncoding: Eb } = $e(), { isAsyncFunction: Ab, isArrayBufferView: Ib } = $e().types, Dc = {};
  function xb(t) {
    return t === (t | 0);
  }
  function Pb(t) {
    return t === t >>> 0;
  }
  var Tb = /^[0-7]+$/, Ob = "must be a 32-bit unsigned integer or an octal string";
  function Rb(t, e, r) {
    if (typeof t > "u" && (t = r), typeof t == "string") {
      if ($c(Tb, t) === null) throw new Cr(e, t, Ob);
      t = bb(t, 8);
    }
    return Wc(t, e), t;
  }
  var kb = Je((t, e, r = yb, n = gb) => {
    if (typeof t != "number") throw new De(e, "number", t);
    if (!$o(t)) throw new lr(e, "an integer", t);
    if (t < r || t > n) throw new lr(e, `>= ${r} && <= ${n}`, t);
  }), Cb = Je((t, e, r = -2147483648, n = 2147483647) => {
    if (typeof t != "number") throw new De(e, "number", t);
    if (!$o(t)) throw new lr(e, "an integer", t);
    if (t < r || t > n) throw new lr(e, `>= ${r} && <= ${n}`, t);
  }), Wc = Je((t, e, r = false) => {
    if (typeof t != "number") throw new De(e, "number", t);
    if (!$o(t)) throw new lr(e, "an integer", t);
    let n = r ? 1 : 0, i = 4294967295;
    if (t < n || t > i) throw new lr(e, `>= ${n} && <= ${i}`, t);
  });
  function Wo(t, e) {
    if (typeof t != "string") throw new De(e, "string", t);
  }
  function Mb(t, e, r = void 0, n) {
    if (typeof t != "number") throw new De(e, "number", t);
    if (r != null && t < r || n != null && t > n || (r != null || n != null) && pb(t)) throw new lr(e, `${r != null ? `>= ${r}` : ""}${r != null && n != null ? " && " : ""}${n != null ? `<= ${n}` : ""}`, t);
  }
  var Bb = Je((t, e, r) => {
    if (!Fc(r, t)) {
      let i = "must be one of: " + jc(hb(r, (s) => typeof s == "string" ? `'${s}'` : _b(s)), ", ");
      throw new Cr(e, t, i);
    }
  });
  function Vc(t, e) {
    if (typeof t != "boolean") throw new De(e, "boolean", t);
  }
  function Fo(t, e, r) {
    return t == null || !mb(t, e) ? r : t[e];
  }
  var Nb = Je((t, e, r = null) => {
    let n = Fo(r, "allowArray", false), i = Fo(r, "allowFunction", false);
    if (!Fo(r, "nullable", false) && t === null || !n && jo(t) || typeof t != "object" && (!i || typeof t != "function")) throw new De(e, "Object", t);
  }), Lb = Je((t, e) => {
    if (t != null && typeof t != "object" && typeof t != "function") throw new De(e, "a dictionary", t);
  }), yi = Je((t, e, r = 0) => {
    if (!jo(t)) throw new De(e, "Array", t);
    if (t.length < r) {
      let n = `must be longer than ${r}`;
      throw new Cr(e, t, n);
    }
  });
  function qb(t, e) {
    yi(t, e);
    for (let r = 0; r < t.length; r++) Wo(t[r], `${e}[${r}]`);
  }
  function Db(t, e) {
    yi(t, e);
    for (let r = 0; r < t.length; r++) Vc(t[r], `${e}[${r}]`);
  }
  function Ub(t, e) {
    yi(t, e);
    for (let r = 0; r < t.length; r++) {
      let n = t[r], i = `${e}[${r}]`;
      if (n == null) throw new De(i, "AbortSignal", n);
      Hc(n, i);
    }
  }
  function Fb(t, e = "signal") {
    if (Wo(t, e), Dc[t] === void 0) throw Dc[wb(t)] !== void 0 ? new qc(t + " (signals must use all capital letters)") : new qc(t);
  }
  var jb = Je((t, e = "buffer") => {
    if (!Ib(t)) throw new De(e, ["Buffer", "TypedArray", "DataView"], t);
  });
  function $b(t, e) {
    let r = Eb(e), n = t.length;
    if (r === "hex" && n % 2 !== 0) throw new Cr("encoding", e, `is invalid for data of length ${n}`);
  }
  function Wb(t, e = "Port", r = true) {
    if (typeof t != "number" && typeof t != "string" || typeof t == "string" && vb(t).length === 0 || +t !== +t >>> 0 || t > 65535 || t === 0 && !r) throw new Sb(e, t, r);
    return t | 0;
  }
  var Hc = Je((t, e) => {
    if (t !== void 0 && (t === null || typeof t != "object" || !("aborted" in t))) throw new De(e, "AbortSignal", t);
  }), Vb = Je((t, e) => {
    if (typeof t != "function") throw new De(e, "Function", t);
  }), Hb = Je((t, e) => {
    if (typeof t != "function" || Ab(t)) throw new De(e, "Function", t);
  }), zb = Je((t, e) => {
    if (t !== void 0) throw new De(e, "undefined", t);
  });
  function Gb(t, e, r) {
    if (!Fc(r, t)) throw new De(e, `('${jc(r, "|")}')`, t);
  }
  var Qb = /^(?:<[^>]*>)(?:\s*;\s*[^;"\s]+(?:=(")?[^;"\s]*\1)?)*$/;
  function Uc(t, e) {
    if (typeof t > "u" || !$c(Qb, t)) throw new Cr(e, t, 'must be an array or string of format "</styles.css>; rel=preload; as=style"');
  }
  function Kb(t) {
    if (typeof t == "string") return Uc(t, "hints"), t;
    if (jo(t)) {
      let e = t.length, r = "";
      if (e === 0) return r;
      for (let n = 0; n < e; n++) {
        let i = t[n];
        Uc(i, "hints"), r += i, n !== e - 1 && (r += ", ");
      }
      return r;
    }
    throw new Cr("hints", t, 'must be an array or string of format "</styles.css>; rel=preload; as=style"');
  }
  zc.exports = { isInt32: xb, isUint32: Pb, parseFileMode: Rb, validateArray: yi, validateStringArray: qb, validateBooleanArray: Db, validateAbortSignalArray: Ub, validateBoolean: Vc, validateBuffer: jb, validateDictionary: Lb, validateEncoding: $b, validateFunction: Vb, validateInt32: Cb, validateInteger: kb, validateNumber: Mb, validateObject: Nb, validateOneOf: Bb, validatePlainFunction: Hb, validatePort: Wb, validateSignalName: Fb, validateString: Wo, validateUint32: Wc, validateUndefined: zb, validateUnion: Gb, validateAbortSignal: Hc, validateLinkHeaderValue: Kb };
});
var dt = H((KP, uf) => {
  "use strict";
  x();
  T();
  P2();
  var { SymbolAsyncIterator: Gc, SymbolIterator: Qc, SymbolFor: cr } = Ee(), Kc = cr("nodejs.stream.destroyed"), Yc = cr("nodejs.stream.errored"), Vo = cr("nodejs.stream.readable"), Ho = cr("nodejs.stream.writable"), Jc = cr("nodejs.stream.disturbed"), Yb = cr("nodejs.webstream.isClosedPromise"), Jb = cr("nodejs.webstream.controllerErrorFunction");
  function bi(t, e = false) {
    var r;
    return !!(t && typeof t.pipe == "function" && typeof t.on == "function" && (!e || typeof t.pause == "function" && typeof t.resume == "function") && (!t._writableState || ((r = t._readableState) === null || r === void 0 ? void 0 : r.readable) !== false) && (!t._writableState || t._readableState));
  }
  function mi(t) {
    var e;
    return !!(t && typeof t.write == "function" && typeof t.on == "function" && (!t._readableState || ((e = t._writableState) === null || e === void 0 ? void 0 : e.writable) !== false));
  }
  function Xb(t) {
    return !!(t && typeof t.pipe == "function" && t._readableState && typeof t.on == "function" && typeof t.write == "function");
  }
  function ft(t) {
    return t && (t._readableState || t._writableState || typeof t.write == "function" && typeof t.on == "function" || typeof t.pipe == "function" && typeof t.on == "function");
  }
  function Xc(t) {
    return !!(t && !ft(t) && typeof t.pipeThrough == "function" && typeof t.getReader == "function" && typeof t.cancel == "function");
  }
  function Zc(t) {
    return !!(t && !ft(t) && typeof t.getWriter == "function" && typeof t.abort == "function");
  }
  function ef(t) {
    return !!(t && !ft(t) && typeof t.readable == "object" && typeof t.writable == "object");
  }
  function Zb(t) {
    return Xc(t) || Zc(t) || ef(t);
  }
  function em(t, e) {
    return t == null ? false : e === true ? typeof t[Gc] == "function" : e === false ? typeof t[Qc] == "function" : typeof t[Gc] == "function" || typeof t[Qc] == "function";
  }
  function _i(t) {
    if (!ft(t)) return null;
    let e = t._writableState, r = t._readableState, n = e || r;
    return !!(t.destroyed || t[Kc] || n != null && n.destroyed);
  }
  function tf(t) {
    if (!mi(t)) return null;
    if (t.writableEnded === true) return true;
    let e = t._writableState;
    return e != null && e.errored ? false : typeof e?.ended != "boolean" ? null : e.ended;
  }
  function tm(t, e) {
    if (!mi(t)) return null;
    if (t.writableFinished === true) return true;
    let r = t._writableState;
    return r != null && r.errored ? false : typeof r?.finished != "boolean" ? null : !!(r.finished || e === false && r.ended === true && r.length === 0);
  }
  function rm(t) {
    if (!bi(t)) return null;
    if (t.readableEnded === true) return true;
    let e = t._readableState;
    return !e || e.errored ? false : typeof e?.ended != "boolean" ? null : e.ended;
  }
  function rf(t, e) {
    if (!bi(t)) return null;
    let r = t._readableState;
    return r != null && r.errored ? false : typeof r?.endEmitted != "boolean" ? null : !!(r.endEmitted || e === false && r.ended === true && r.length === 0);
  }
  function nf(t) {
    return t && t[Vo] != null ? t[Vo] : typeof t?.readable != "boolean" ? null : _i(t) ? false : bi(t) && t.readable && !rf(t);
  }
  function of(t) {
    return t && t[Ho] != null ? t[Ho] : typeof t?.writable != "boolean" ? null : _i(t) ? false : mi(t) && t.writable && !tf(t);
  }
  function nm(t, e) {
    return ft(t) ? _i(t) ? true : !(e?.readable !== false && nf(t) || e?.writable !== false && of(t)) : null;
  }
  function im(t) {
    var e, r;
    return ft(t) ? t.writableErrored ? t.writableErrored : (e = (r = t._writableState) === null || r === void 0 ? void 0 : r.errored) !== null && e !== void 0 ? e : null : null;
  }
  function om(t) {
    var e, r;
    return ft(t) ? t.readableErrored ? t.readableErrored : (e = (r = t._readableState) === null || r === void 0 ? void 0 : r.errored) !== null && e !== void 0 ? e : null : null;
  }
  function sm(t) {
    if (!ft(t)) return null;
    if (typeof t.closed == "boolean") return t.closed;
    let e = t._writableState, r = t._readableState;
    return typeof e?.closed == "boolean" || typeof r?.closed == "boolean" ? e?.closed || r?.closed : typeof t._closed == "boolean" && sf(t) ? t._closed : null;
  }
  function sf(t) {
    return typeof t._closed == "boolean" && typeof t._defaultKeepAlive == "boolean" && typeof t._removedConnection == "boolean" && typeof t._removedContLen == "boolean";
  }
  function af(t) {
    return typeof t._sent100 == "boolean" && sf(t);
  }
  function am(t) {
    var e;
    return typeof t._consuming == "boolean" && typeof t._dumped == "boolean" && ((e = t.req) === null || e === void 0 ? void 0 : e.upgradeOrConnect) === void 0;
  }
  function um(t) {
    if (!ft(t)) return null;
    let e = t._writableState, r = t._readableState, n = e || r;
    return !n && af(t) || !!(n && n.autoDestroy && n.emitClose && n.closed === false);
  }
  function lm(t) {
    var e;
    return !!(t && ((e = t[Jc]) !== null && e !== void 0 ? e : t.readableDidRead || t.readableAborted));
  }
  function cm(t) {
    var e, r, n, i, s, o, u, c, f, d;
    return !!(t && ((e = (r = (n = (i = (s = (o = t[Yc]) !== null && o !== void 0 ? o : t.readableErrored) !== null && s !== void 0 ? s : t.writableErrored) !== null && i !== void 0 ? i : (u = t._readableState) === null || u === void 0 ? void 0 : u.errorEmitted) !== null && n !== void 0 ? n : (c = t._writableState) === null || c === void 0 ? void 0 : c.errorEmitted) !== null && r !== void 0 ? r : (f = t._readableState) === null || f === void 0 ? void 0 : f.errored) !== null && e !== void 0 ? e : !((d = t._writableState) === null || d === void 0) && d.errored));
  }
  uf.exports = { isDestroyed: _i, kIsDestroyed: Kc, isDisturbed: lm, kIsDisturbed: Jc, isErrored: cm, kIsErrored: Yc, isReadable: nf, kIsReadable: Vo, kIsClosedPromise: Yb, kControllerErrorFunction: Jb, kIsWritable: Ho, isClosed: sm, isDuplexNodeStream: Xb, isFinished: nm, isIterable: em, isReadableNodeStream: bi, isReadableStream: Xc, isReadableEnded: rm, isReadableFinished: rf, isReadableErrored: om, isNodeStream: ft, isWebStream: Zb, isWritable: of, isWritableNodeStream: mi, isWritableStream: Zc, isWritableEnded: tf, isWritableFinished: tm, isWritableErrored: im, isServerRequest: am, isServerResponse: af, willEmitClose: um, isTransformStream: ef };
});
var It = H((oT, Yo) => {
  "use strict";
  x();
  T();
  P2();
  var Ht = (At(), ge(L2)), { AbortError: bf, codes: fm } = qe(), { ERR_INVALID_ARG_TYPE: dm, ERR_STREAM_PREMATURE_CLOSE: lf } = fm, { kEmptyObject: Go, once: Qo } = $e(), { validateAbortSignal: hm, validateFunction: pm, validateObject: gm, validateBoolean: ym } = Mr(), { Promise: bm, PromisePrototypeThen: mm, SymbolDispose: mf } = Ee(), { isClosed: _m, isReadable: cf, isReadableNodeStream: zo, isReadableStream: wm, isReadableFinished: ff, isReadableErrored: df, isWritable: hf, isWritableNodeStream: pf, isWritableStream: vm, isWritableFinished: gf, isWritableErrored: yf, isNodeStream: Sm, willEmitClose: Em, kIsClosedPromise: Am } = dt(), Br;
  function Im(t) {
    return t.setHeader && typeof t.abort == "function";
  }
  var Ko = () => {
  };
  function _f(t, e, r) {
    var n, i;
    if (arguments.length === 2 ? (r = e, e = Go) : e == null ? e = Go : gm(e, "options"), pm(r, "callback"), hm(e.signal, "options.signal"), r = Qo(r), wm(t) || vm(t)) return xm(t, e, r);
    if (!Sm(t)) throw new dm("stream", ["ReadableStream", "WritableStream", "Stream"], t);
    let s = (n = e.readable) !== null && n !== void 0 ? n : zo(t), o = (i = e.writable) !== null && i !== void 0 ? i : pf(t), u = t._writableState, c = t._readableState, f = () => {
      t.writable || _();
    }, d = Em(t) && zo(t) === s && pf(t) === o, h = gf(t, false), _ = () => {
      h = true, t.destroyed && (d = false), !(d && (!t.readable || s)) && (!s || p) && r.call(t);
    }, p = ff(t, false), I2 = () => {
      p = true, t.destroyed && (d = false), !(d && (!t.writable || o)) && (!o || h) && r.call(t);
    }, S = (y) => {
      r.call(t, y);
    }, b = _m(t), m = () => {
      b = true;
      let y = yf(t) || df(t);
      if (y && typeof y != "boolean") return r.call(t, y);
      if (s && !p && zo(t, true) && !ff(t, false)) return r.call(t, new lf());
      if (o && !h && !gf(t, false)) return r.call(t, new lf());
      r.call(t);
    }, w = () => {
      b = true;
      let y = yf(t) || df(t);
      if (y && typeof y != "boolean") return r.call(t, y);
      r.call(t);
    }, R = () => {
      t.req.on("finish", _);
    };
    Im(t) ? (t.on("complete", _), d || t.on("abort", m), t.req ? R() : t.on("request", R)) : o && !u && (t.on("end", f), t.on("close", f)), !d && typeof t.aborted == "boolean" && t.on("aborted", m), t.on("end", I2), t.on("finish", _), e.error !== false && t.on("error", S), t.on("close", m), b ? Ht.nextTick(m) : u != null && u.errorEmitted || c != null && c.errorEmitted ? d || Ht.nextTick(w) : (!s && (!d || cf(t)) && (h || hf(t) === false) || !o && (!d || hf(t)) && (p || cf(t) === false) || c && t.req && t.aborted) && Ht.nextTick(w);
    let A = () => {
      r = Ko, t.removeListener("aborted", m), t.removeListener("complete", _), t.removeListener("abort", m), t.removeListener("request", R), t.req && t.req.removeListener("finish", _), t.removeListener("end", f), t.removeListener("close", f), t.removeListener("finish", _), t.removeListener("end", I2), t.removeListener("error", S), t.removeListener("close", m);
    };
    if (e.signal && !b) {
      let y = () => {
        let O = r;
        A(), O.call(t, new bf(void 0, { cause: e.signal.reason }));
      };
      if (e.signal.aborted) Ht.nextTick(y);
      else {
        Br = Br || $e().addAbortListener;
        let O = Br(e.signal, y), v = r;
        r = Qo((...B) => {
          O[mf](), v.apply(t, B);
        });
      }
    }
    return A;
  }
  function xm(t, e, r) {
    let n = false, i = Ko;
    if (e.signal) if (i = () => {
      n = true, r.call(t, new bf(void 0, { cause: e.signal.reason }));
    }, e.signal.aborted) Ht.nextTick(i);
    else {
      Br = Br || $e().addAbortListener;
      let o = Br(e.signal, i), u = r;
      r = Qo((...c) => {
        o[mf](), u.apply(t, c);
      });
    }
    let s = (...o) => {
      n || Ht.nextTick(() => r.apply(t, o));
    };
    return mm(t[Am].promise, s, s), Ko;
  }
  function Pm(t, e) {
    var r;
    let n = false;
    return e === null && (e = Go), (r = e) !== null && r !== void 0 && r.cleanup && (ym(e.cleanup, "cleanup"), n = e.cleanup), new bm((i, s) => {
      let o = _f(t, e, (u) => {
        n && o(), u ? s(u) : i();
      });
    });
  }
  Yo.exports = _f;
  Yo.exports.finished = Pm;
});
var fr = H((gT, Pf) => {
  "use strict";
  x();
  T();
  P2();
  var ht = (At(), ge(L2)), { aggregateTwoErrors: Tm, codes: { ERR_MULTIPLE_CALLBACK: Om }, AbortError: Rm } = qe(), { Symbol: Sf } = Ee(), { kIsDestroyed: km, isDestroyed: Cm, isFinished: Mm, isServerRequest: Bm } = dt(), Ef = Sf("kDestroy"), Jo = Sf("kConstruct");
  function Af(t, e, r) {
    t && (t.stack, e && !e.errored && (e.errored = t), r && !r.errored && (r.errored = t));
  }
  function Nm(t, e) {
    let r = this._readableState, n = this._writableState, i = n || r;
    return n != null && n.destroyed || r != null && r.destroyed ? (typeof e == "function" && e(), this) : (Af(t, n, r), n && (n.destroyed = true), r && (r.destroyed = true), i.constructed ? wf(this, t, e) : this.once(Ef, function(s) {
      wf(this, Tm(s, t), e);
    }), this);
  }
  function wf(t, e, r) {
    let n = false;
    function i(s) {
      if (n) return;
      n = true;
      let o = t._readableState, u = t._writableState;
      Af(s, u, o), u && (u.closed = true), o && (o.closed = true), typeof r == "function" && r(s), s ? ht.nextTick(Lm, t, s) : ht.nextTick(If, t);
    }
    try {
      t._destroy(e || null, i);
    } catch (s) {
      i(s);
    }
  }
  function Lm(t, e) {
    Xo(t, e), If(t);
  }
  function If(t) {
    let e = t._readableState, r = t._writableState;
    r && (r.closeEmitted = true), e && (e.closeEmitted = true), (r != null && r.emitClose || e != null && e.emitClose) && t.emit("close");
  }
  function Xo(t, e) {
    let r = t._readableState, n = t._writableState;
    n != null && n.errorEmitted || r != null && r.errorEmitted || (n && (n.errorEmitted = true), r && (r.errorEmitted = true), t.emit("error", e));
  }
  function qm() {
    let t = this._readableState, e = this._writableState;
    t && (t.constructed = true, t.closed = false, t.closeEmitted = false, t.destroyed = false, t.errored = null, t.errorEmitted = false, t.reading = false, t.ended = t.readable === false, t.endEmitted = t.readable === false), e && (e.constructed = true, e.destroyed = false, e.closed = false, e.closeEmitted = false, e.errored = null, e.errorEmitted = false, e.finalCalled = false, e.prefinished = false, e.ended = e.writable === false, e.ending = e.writable === false, e.finished = e.writable === false);
  }
  function Zo(t, e, r) {
    let n = t._readableState, i = t._writableState;
    if (i != null && i.destroyed || n != null && n.destroyed) return this;
    n != null && n.autoDestroy || i != null && i.autoDestroy ? t.destroy(e) : e && (e.stack, i && !i.errored && (i.errored = e), n && !n.errored && (n.errored = e), r ? ht.nextTick(Xo, t, e) : Xo(t, e));
  }
  function Dm(t, e) {
    if (typeof t._construct != "function") return;
    let r = t._readableState, n = t._writableState;
    r && (r.constructed = false), n && (n.constructed = false), t.once(Jo, e), !(t.listenerCount(Jo) > 1) && ht.nextTick(Um, t);
  }
  function Um(t) {
    let e = false;
    function r(n) {
      if (e) {
        Zo(t, n ?? new Om());
        return;
      }
      e = true;
      let i = t._readableState, s = t._writableState, o = s || i;
      i && (i.constructed = true), s && (s.constructed = true), o.destroyed ? t.emit(Ef, n) : n ? Zo(t, n, true) : ht.nextTick(Fm, t);
    }
    try {
      t._construct((n) => {
        ht.nextTick(r, n);
      });
    } catch (n) {
      ht.nextTick(r, n);
    }
  }
  function Fm(t) {
    t.emit(Jo);
  }
  function vf(t) {
    return t?.setHeader && typeof t.abort == "function";
  }
  function xf(t) {
    t.emit("close");
  }
  function jm(t, e) {
    t.emit("error", e), ht.nextTick(xf, t);
  }
  function $m(t, e) {
    !t || Cm(t) || (!e && !Mm(t) && (e = new Rm()), Bm(t) ? (t.socket = null, t.destroy(e)) : vf(t) ? t.abort() : vf(t.req) ? t.req.abort() : typeof t.destroy == "function" ? t.destroy(e) : typeof t.close == "function" ? t.close() : e ? ht.nextTick(jm, t, e) : ht.nextTick(xf, t), t.destroyed || (t[km] = true));
  }
  Pf.exports = { construct: Dm, destroyer: $m, destroy: Nm, undestroy: qm, errorOrDestroy: Zo };
});
var Si = H((IT, Of) => {
  "use strict";
  x();
  T();
  P2();
  var { ArrayIsArray: Wm, ObjectSetPrototypeOf: Tf } = Ee(), { EventEmitter: wi } = (Vt(), ge(Wt));
  function vi(t) {
    wi.call(this, t);
  }
  Tf(vi.prototype, wi.prototype);
  Tf(vi, wi);
  vi.prototype.pipe = function(t, e) {
    let r = this;
    function n(d) {
      t.writable && t.write(d) === false && r.pause && r.pause();
    }
    r.on("data", n);
    function i() {
      r.readable && r.resume && r.resume();
    }
    t.on("drain", i), !t._isStdio && (!e || e.end !== false) && (r.on("end", o), r.on("close", u));
    let s = false;
    function o() {
      s || (s = true, t.end());
    }
    function u() {
      s || (s = true, typeof t.destroy == "function" && t.destroy());
    }
    function c(d) {
      f(), wi.listenerCount(this, "error") === 0 && this.emit("error", d);
    }
    es(r, "error", c), es(t, "error", c);
    function f() {
      r.removeListener("data", n), t.removeListener("drain", i), r.removeListener("end", o), r.removeListener("close", u), r.removeListener("error", c), t.removeListener("error", c), r.removeListener("end", f), r.removeListener("close", f), t.removeListener("close", f);
    }
    return r.on("end", f), r.on("close", f), t.on("close", f), t.emit("pipe", r), t;
  };
  function es(t, e, r) {
    if (typeof t.prependListener == "function") return t.prependListener(e, r);
    !t._events || !t._events[e] ? t.on(e, r) : Wm(t._events[e]) ? t._events[e].unshift(r) : t._events[e] = [r, t._events[e]];
  }
  Of.exports = { Stream: vi, prependListener: es };
});
var fn = H((NT, Ei) => {
  "use strict";
  x();
  T();
  P2();
  var { SymbolDispose: Vm } = Ee(), { AbortError: Rf, codes: Hm } = qe(), { isNodeStream: kf, isWebStream: zm, kControllerErrorFunction: Gm } = dt(), Qm = It(), { ERR_INVALID_ARG_TYPE: Cf } = Hm, ts, Km = (t, e) => {
    if (typeof t != "object" || !("aborted" in t)) throw new Cf(e, "AbortSignal", t);
  };
  Ei.exports.addAbortSignal = function(e, r) {
    if (Km(e, "signal"), !kf(r) && !zm(r)) throw new Cf("stream", ["ReadableStream", "WritableStream", "Stream"], r);
    return Ei.exports.addAbortSignalNoValidate(e, r);
  };
  Ei.exports.addAbortSignalNoValidate = function(t, e) {
    if (typeof t != "object" || !("aborted" in t)) return e;
    let r = kf(e) ? () => {
      e.destroy(new Rf(void 0, { cause: t.reason }));
    } : () => {
      e[Gm](new Rf(void 0, { cause: t.reason }));
    };
    if (t.aborted) r();
    else {
      ts = ts || $e().addAbortListener;
      let n = ts(t, r);
      Qm(e, n[Vm]);
    }
    return e;
  };
});
var Nf = H((zT, Bf) => {
  "use strict";
  x();
  T();
  P2();
  var { StringPrototypeSlice: Mf, SymbolIterator: Ym, TypedArrayPrototypeSet: Ai, Uint8Array: Jm } = Ee(), { Buffer: rs } = (Re(), ge(Be)), { inspect: Xm } = $e();
  Bf.exports = class {
    constructor() {
      this.head = null, this.tail = null, this.length = 0;
    }
    push(e) {
      let r = { data: e, next: null };
      this.length > 0 ? this.tail.next = r : this.head = r, this.tail = r, ++this.length;
    }
    unshift(e) {
      let r = { data: e, next: this.head };
      this.length === 0 && (this.tail = r), this.head = r, ++this.length;
    }
    shift() {
      if (this.length === 0) return;
      let e = this.head.data;
      return this.length === 1 ? this.head = this.tail = null : this.head = this.head.next, --this.length, e;
    }
    clear() {
      this.head = this.tail = null, this.length = 0;
    }
    join(e) {
      if (this.length === 0) return "";
      let r = this.head, n = "" + r.data;
      for (; (r = r.next) !== null; ) n += e + r.data;
      return n;
    }
    concat(e) {
      if (this.length === 0) return rs.alloc(0);
      let r = rs.allocUnsafe(e >>> 0), n = this.head, i = 0;
      for (; n; ) Ai(r, n.data, i), i += n.data.length, n = n.next;
      return r;
    }
    consume(e, r) {
      let n = this.head.data;
      if (e < n.length) {
        let i = n.slice(0, e);
        return this.head.data = n.slice(e), i;
      }
      return e === n.length ? this.shift() : r ? this._getString(e) : this._getBuffer(e);
    }
    first() {
      return this.head.data;
    }
    *[Ym]() {
      for (let e = this.head; e; e = e.next) yield e.data;
    }
    _getString(e) {
      let r = "", n = this.head, i = 0;
      do {
        let s = n.data;
        if (e > s.length) r += s, e -= s.length;
        else {
          e === s.length ? (r += s, ++i, n.next ? this.head = n.next : this.head = this.tail = null) : (r += Mf(s, 0, e), this.head = n, n.data = Mf(s, e));
          break;
        }
        ++i;
      } while ((n = n.next) !== null);
      return this.length -= i, r;
    }
    _getBuffer(e) {
      let r = rs.allocUnsafe(e), n = e, i = this.head, s = 0;
      do {
        let o = i.data;
        if (e > o.length) Ai(r, o, n - e), e -= o.length;
        else {
          e === o.length ? (Ai(r, o, n - e), ++s, i.next ? this.head = i.next : this.head = this.tail = null) : (Ai(r, new Jm(o.buffer, o.byteOffset, e), n - e), this.head = i, i.data = o.slice(e));
          break;
        }
        ++s;
      } while ((i = i.next) !== null);
      return this.length -= s, r;
    }
    [/* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom")](e, r) {
      return Xm(this, { ...r, depth: 0, customInspect: false });
    }
  };
});
var dn = H((rO, Uf) => {
  "use strict";
  x();
  T();
  P2();
  var { MathFloor: Zm, NumberIsInteger: e_ } = Ee(), { validateInteger: t_ } = Mr(), { ERR_INVALID_ARG_VALUE: r_ } = qe().codes, Lf = 16 * 1024, qf = 16;
  function n_(t, e, r) {
    return t.highWaterMark != null ? t.highWaterMark : e ? t[r] : null;
  }
  function Df(t) {
    return t ? qf : Lf;
  }
  function i_(t, e) {
    t_(e, "value", 0), t ? qf = e : Lf = e;
  }
  function o_(t, e, r, n) {
    let i = n_(e, n, r);
    if (i != null) {
      if (!e_(i) || i < 0) {
        let s = n ? `options.${r}` : "options.highWaterMark";
        throw new r_(s, i);
      }
      return Zm(i);
    }
    return Df(t.objectMode);
  }
  Uf.exports = { getHighWaterMark: o_, getDefaultHighWaterMark: Df, setDefaultHighWaterMark: i_ };
});
var $f = H((ns, jf) => {
  x();
  T();
  P2();
  var Ii = (Re(), ge(Be)), pt = Ii.Buffer;
  function Ff(t, e) {
    for (var r in t) e[r] = t[r];
  }
  pt.from && pt.alloc && pt.allocUnsafe && pt.allocUnsafeSlow ? jf.exports = Ii : (Ff(Ii, ns), ns.Buffer = dr);
  function dr(t, e, r) {
    return pt(t, e, r);
  }
  dr.prototype = Object.create(pt.prototype);
  Ff(pt, dr);
  dr.from = function(t, e, r) {
    if (typeof t == "number") throw new TypeError("Argument must not be a number");
    return pt(t, e, r);
  };
  dr.alloc = function(t, e, r) {
    if (typeof t != "number") throw new TypeError("Argument must be a number");
    var n = pt(t);
    return e !== void 0 ? typeof r == "string" ? n.fill(e, r) : n.fill(e) : n.fill(0), n;
  };
  dr.allocUnsafe = function(t) {
    if (typeof t != "number") throw new TypeError("Argument must be a number");
    return pt(t);
  };
  dr.allocUnsafeSlow = function(t) {
    if (typeof t != "number") throw new TypeError("Argument must be a number");
    return Ii.SlowBuffer(t);
  };
});
var Hf = H((Vf) => {
  "use strict";
  x();
  T();
  P2();
  var os = $f().Buffer, Wf = os.isEncoding || function(t) {
    switch (t = "" + t, t && t.toLowerCase()) {
      case "hex":
      case "utf8":
      case "utf-8":
      case "ascii":
      case "binary":
      case "base64":
      case "ucs2":
      case "ucs-2":
      case "utf16le":
      case "utf-16le":
      case "raw":
        return true;
      default:
        return false;
    }
  };
  function s_(t) {
    if (!t) return "utf8";
    for (var e; ; ) switch (t) {
      case "utf8":
      case "utf-8":
        return "utf8";
      case "ucs2":
      case "ucs-2":
      case "utf16le":
      case "utf-16le":
        return "utf16le";
      case "latin1":
      case "binary":
        return "latin1";
      case "base64":
      case "ascii":
      case "hex":
        return t;
      default:
        if (e) return;
        t = ("" + t).toLowerCase(), e = true;
    }
  }
  function a_(t) {
    var e = s_(t);
    if (typeof e != "string" && (os.isEncoding === Wf || !Wf(t))) throw new Error("Unknown encoding: " + t);
    return e || t;
  }
  Vf.StringDecoder = hn;
  function hn(t) {
    this.encoding = a_(t);
    var e;
    switch (this.encoding) {
      case "utf16le":
        this.text = h_, this.end = p_, e = 4;
        break;
      case "utf8":
        this.fillLast = c_, e = 4;
        break;
      case "base64":
        this.text = g_, this.end = y_, e = 3;
        break;
      default:
        this.write = b_, this.end = m_;
        return;
    }
    this.lastNeed = 0, this.lastTotal = 0, this.lastChar = os.allocUnsafe(e);
  }
  hn.prototype.write = function(t) {
    if (t.length === 0) return "";
    var e, r;
    if (this.lastNeed) {
      if (e = this.fillLast(t), e === void 0) return "";
      r = this.lastNeed, this.lastNeed = 0;
    } else r = 0;
    return r < t.length ? e ? e + this.text(t, r) : this.text(t, r) : e || "";
  };
  hn.prototype.end = d_;
  hn.prototype.text = f_;
  hn.prototype.fillLast = function(t) {
    if (this.lastNeed <= t.length) return t.copy(this.lastChar, this.lastTotal - this.lastNeed, 0, this.lastNeed), this.lastChar.toString(this.encoding, 0, this.lastTotal);
    t.copy(this.lastChar, this.lastTotal - this.lastNeed, 0, t.length), this.lastNeed -= t.length;
  };
  function is(t) {
    return t <= 127 ? 0 : t >> 5 === 6 ? 2 : t >> 4 === 14 ? 3 : t >> 3 === 30 ? 4 : t >> 6 === 2 ? -1 : -2;
  }
  function u_(t, e, r) {
    var n = e.length - 1;
    if (n < r) return 0;
    var i = is(e[n]);
    return i >= 0 ? (i > 0 && (t.lastNeed = i - 1), i) : --n < r || i === -2 ? 0 : (i = is(e[n]), i >= 0 ? (i > 0 && (t.lastNeed = i - 2), i) : --n < r || i === -2 ? 0 : (i = is(e[n]), i >= 0 ? (i > 0 && (i === 2 ? i = 0 : t.lastNeed = i - 3), i) : 0));
  }
  function l_(t, e, r) {
    if ((e[0] & 192) !== 128) return t.lastNeed = 0, "\uFFFD";
    if (t.lastNeed > 1 && e.length > 1) {
      if ((e[1] & 192) !== 128) return t.lastNeed = 1, "\uFFFD";
      if (t.lastNeed > 2 && e.length > 2 && (e[2] & 192) !== 128) return t.lastNeed = 2, "\uFFFD";
    }
  }
  function c_(t) {
    var e = this.lastTotal - this.lastNeed, r = l_(this, t, e);
    if (r !== void 0) return r;
    if (this.lastNeed <= t.length) return t.copy(this.lastChar, e, 0, this.lastNeed), this.lastChar.toString(this.encoding, 0, this.lastTotal);
    t.copy(this.lastChar, e, 0, t.length), this.lastNeed -= t.length;
  }
  function f_(t, e) {
    var r = u_(this, t, e);
    if (!this.lastNeed) return t.toString("utf8", e);
    this.lastTotal = r;
    var n = t.length - (r - this.lastNeed);
    return t.copy(this.lastChar, 0, n), t.toString("utf8", e, n);
  }
  function d_(t) {
    var e = t && t.length ? this.write(t) : "";
    return this.lastNeed ? e + "\uFFFD" : e;
  }
  function h_(t, e) {
    if ((t.length - e) % 2 === 0) {
      var r = t.toString("utf16le", e);
      if (r) {
        var n = r.charCodeAt(r.length - 1);
        if (n >= 55296 && n <= 56319) return this.lastNeed = 2, this.lastTotal = 4, this.lastChar[0] = t[t.length - 2], this.lastChar[1] = t[t.length - 1], r.slice(0, -1);
      }
      return r;
    }
    return this.lastNeed = 1, this.lastTotal = 2, this.lastChar[0] = t[t.length - 1], t.toString("utf16le", e, t.length - 1);
  }
  function p_(t) {
    var e = t && t.length ? this.write(t) : "";
    if (this.lastNeed) {
      var r = this.lastTotal - this.lastNeed;
      return e + this.lastChar.toString("utf16le", 0, r);
    }
    return e;
  }
  function g_(t, e) {
    var r = (t.length - e) % 3;
    return r === 0 ? t.toString("base64", e) : (this.lastNeed = 3 - r, this.lastTotal = 3, r === 1 ? this.lastChar[0] = t[t.length - 1] : (this.lastChar[0] = t[t.length - 2], this.lastChar[1] = t[t.length - 1]), t.toString("base64", e, t.length - r));
  }
  function y_(t) {
    var e = t && t.length ? this.write(t) : "";
    return this.lastNeed ? e + this.lastChar.toString("base64", 0, 3 - this.lastNeed) : e;
  }
  function b_(t) {
    return t.toString(this.encoding);
  }
  function m_(t) {
    return t && t.length ? this.write(t) : "";
  }
});
var ss = H((kO, Kf) => {
  "use strict";
  x();
  T();
  P2();
  var zf = (At(), ge(L2)), { PromisePrototypeThen: __, SymbolAsyncIterator: Gf, SymbolIterator: Qf } = Ee(), { Buffer: w_ } = (Re(), ge(Be)), { ERR_INVALID_ARG_TYPE: v_, ERR_STREAM_NULL_VALUES: S_ } = qe().codes;
  function E_(t, e, r) {
    let n;
    if (typeof e == "string" || e instanceof w_) return new t({ objectMode: true, ...r, read() {
      this.push(e), this.push(null);
    } });
    let i;
    if (e && e[Gf]) i = true, n = e[Gf]();
    else if (e && e[Qf]) i = false, n = e[Qf]();
    else throw new v_("iterable", ["Iterable"], e);
    let s = new t({ objectMode: true, highWaterMark: 1, ...r }), o = false;
    s._read = function() {
      o || (o = true, c());
    }, s._destroy = function(f, d) {
      __(u(f), () => zf.nextTick(d, f), (h) => zf.nextTick(d, h || f));
    };
    async function u(f) {
      let d = f != null, h = typeof n.throw == "function";
      if (d && h) {
        let { value: _, done: p } = await n.throw(f);
        if (await _, p) return;
      }
      if (typeof n.return == "function") {
        let { value: _ } = await n.return();
        await _;
      }
    }
    async function c() {
      for (; ; ) {
        try {
          let { value: f, done: d } = i ? await n.next() : n.next();
          if (d) s.push(null);
          else {
            let h = f && typeof f.then == "function" ? await f : f;
            if (h === null) throw o = false, new S_();
            if (s.push(h)) continue;
            o = false;
          }
        } catch (f) {
          s.destroy(f);
        }
        break;
      }
    }
    return s;
  }
  Kf.exports = E_;
});
var gn = H((jO, hd) => {
  "use strict";
  x();
  T();
  P2();
  var ot = (At(), ge(L2)), { ArrayPrototypeIndexOf: A_, NumberIsInteger: I_, NumberIsNaN: x_, NumberParseInt: P_, ObjectDefineProperties: ps, ObjectKeys: T_, ObjectSetPrototypeOf: Xf, Promise: Zf, SafeSet: O_, SymbolAsyncDispose: R_, SymbolAsyncIterator: k_, Symbol: C_ } = Ee();
  hd.exports = le;
  le.ReadableState = Oi;
  var { EventEmitter: M_ } = (Vt(), ge(Wt)), { Stream: zt, prependListener: B_ } = Si(), { Buffer: as } = (Re(), ge(Be)), { addAbortSignal: N_ } = fn(), ed = It(), he = $e().debuglog("stream", (t) => {
    he = t;
  }), L_ = Nf(), qr = fr(), { getHighWaterMark: q_, getDefaultHighWaterMark: D_ } = dn(), { aggregateTwoErrors: Yf, codes: { ERR_INVALID_ARG_TYPE: U_, ERR_METHOD_NOT_IMPLEMENTED: F_, ERR_OUT_OF_RANGE: j_, ERR_STREAM_PUSH_AFTER_EOF: $_, ERR_STREAM_UNSHIFT_AFTER_END_EVENT: W_ }, AbortError: V_ } = qe(), { validateObject: H_ } = Mr(), hr = C_("kPaused"), { StringDecoder: td } = Hf(), z_ = ss();
  Xf(le.prototype, zt.prototype);
  Xf(le, zt);
  var us = () => {
  }, { errorOrDestroy: Nr } = qr, Lr = 1, G_ = 2, rd = 4, pn = 8, nd = 16, xi = 32, Pi = 64, id = 128, Q_ = 256, K_ = 512, Y_ = 1024, ds = 2048, hs = 4096, J_ = 8192, X_ = 16384, Z_ = 32768, od = 65536, ew = 1 << 17, tw = 1 << 18;
  function ke(t) {
    return { enumerable: false, get() {
      return (this.state & t) !== 0;
    }, set(e) {
      e ? this.state |= t : this.state &= ~t;
    } };
  }
  ps(Oi.prototype, { objectMode: ke(Lr), ended: ke(G_), endEmitted: ke(rd), reading: ke(pn), constructed: ke(nd), sync: ke(xi), needReadable: ke(Pi), emittedReadable: ke(id), readableListening: ke(Q_), resumeScheduled: ke(K_), errorEmitted: ke(Y_), emitClose: ke(ds), autoDestroy: ke(hs), destroyed: ke(J_), closed: ke(X_), closeEmitted: ke(Z_), multiAwaitDrain: ke(od), readingMore: ke(ew), dataEmitted: ke(tw) });
  function Oi(t, e, r) {
    typeof r != "boolean" && (r = e instanceof gt()), this.state = ds | hs | nd | xi, t && t.objectMode && (this.state |= Lr), r && t && t.readableObjectMode && (this.state |= Lr), this.highWaterMark = t ? q_(this, t, "readableHighWaterMark", r) : D_(false), this.buffer = new L_(), this.length = 0, this.pipes = [], this.flowing = null, this[hr] = null, t && t.emitClose === false && (this.state &= ~ds), t && t.autoDestroy === false && (this.state &= ~hs), this.errored = null, this.defaultEncoding = t && t.defaultEncoding || "utf8", this.awaitDrainWriters = null, this.decoder = null, this.encoding = null, t && t.encoding && (this.decoder = new td(t.encoding), this.encoding = t.encoding);
  }
  function le(t) {
    if (!(this instanceof le)) return new le(t);
    let e = this instanceof gt();
    this._readableState = new Oi(t, this, e), t && (typeof t.read == "function" && (this._read = t.read), typeof t.destroy == "function" && (this._destroy = t.destroy), typeof t.construct == "function" && (this._construct = t.construct), t.signal && !e && N_(t.signal, this)), zt.call(this, t), qr.construct(this, () => {
      this._readableState.needReadable && Ti(this, this._readableState);
    });
  }
  le.prototype.destroy = qr.destroy;
  le.prototype._undestroy = qr.undestroy;
  le.prototype._destroy = function(t, e) {
    e(t);
  };
  le.prototype[M_.captureRejectionSymbol] = function(t) {
    this.destroy(t);
  };
  le.prototype[R_] = function() {
    let t;
    return this.destroyed || (t = this.readableEnded ? null : new V_(), this.destroy(t)), new Zf((e, r) => ed(this, (n) => n && n !== t ? r(n) : e(null)));
  };
  le.prototype.push = function(t, e) {
    return sd(this, t, e, false);
  };
  le.prototype.unshift = function(t, e) {
    return sd(this, t, e, true);
  };
  function sd(t, e, r, n) {
    he("readableAddChunk", e);
    let i = t._readableState, s;
    if ((i.state & Lr) === 0 && (typeof e == "string" ? (r = r || i.defaultEncoding, i.encoding !== r && (n && i.encoding ? e = as.from(e, r).toString(i.encoding) : (e = as.from(e, r), r = ""))) : e instanceof as ? r = "" : zt._isUint8Array(e) ? (e = zt._uint8ArrayToBuffer(e), r = "") : e != null && (s = new U_("chunk", ["string", "Buffer", "Uint8Array"], e))), s) Nr(t, s);
    else if (e === null) i.state &= ~pn, iw(t, i);
    else if ((i.state & Lr) !== 0 || e && e.length > 0) if (n) if ((i.state & rd) !== 0) Nr(t, new W_());
    else {
      if (i.destroyed || i.errored) return false;
      ls(t, i, e, true);
    }
    else if (i.ended) Nr(t, new $_());
    else {
      if (i.destroyed || i.errored) return false;
      i.state &= ~pn, i.decoder && !r ? (e = i.decoder.write(e), i.objectMode || e.length !== 0 ? ls(t, i, e, false) : Ti(t, i)) : ls(t, i, e, false);
    }
    else n || (i.state &= ~pn, Ti(t, i));
    return !i.ended && (i.length < i.highWaterMark || i.length === 0);
  }
  function ls(t, e, r, n) {
    e.flowing && e.length === 0 && !e.sync && t.listenerCount("data") > 0 ? ((e.state & od) !== 0 ? e.awaitDrainWriters.clear() : e.awaitDrainWriters = null, e.dataEmitted = true, t.emit("data", r)) : (e.length += e.objectMode ? 1 : r.length, n ? e.buffer.unshift(r) : e.buffer.push(r), (e.state & Pi) !== 0 && Ri(t)), Ti(t, e);
  }
  le.prototype.isPaused = function() {
    let t = this._readableState;
    return t[hr] === true || t.flowing === false;
  };
  le.prototype.setEncoding = function(t) {
    let e = new td(t);
    this._readableState.decoder = e, this._readableState.encoding = this._readableState.decoder.encoding;
    let r = this._readableState.buffer, n = "";
    for (let i of r) n += e.write(i);
    return r.clear(), n !== "" && r.push(n), this._readableState.length = n.length, this;
  };
  var rw = 1073741824;
  function nw(t) {
    if (t > rw) throw new j_("size", "<= 1GiB", t);
    return t--, t |= t >>> 1, t |= t >>> 2, t |= t >>> 4, t |= t >>> 8, t |= t >>> 16, t++, t;
  }
  function Jf(t, e) {
    return t <= 0 || e.length === 0 && e.ended ? 0 : (e.state & Lr) !== 0 ? 1 : x_(t) ? e.flowing && e.length ? e.buffer.first().length : e.length : t <= e.length ? t : e.ended ? e.length : 0;
  }
  le.prototype.read = function(t) {
    he("read", t), t === void 0 ? t = NaN : I_(t) || (t = P_(t, 10));
    let e = this._readableState, r = t;
    if (t > e.highWaterMark && (e.highWaterMark = nw(t)), t !== 0 && (e.state &= ~id), t === 0 && e.needReadable && ((e.highWaterMark !== 0 ? e.length >= e.highWaterMark : e.length > 0) || e.ended)) return he("read: emitReadable", e.length, e.ended), e.length === 0 && e.ended ? cs(this) : Ri(this), null;
    if (t = Jf(t, e), t === 0 && e.ended) return e.length === 0 && cs(this), null;
    let n = (e.state & Pi) !== 0;
    if (he("need readable", n), (e.length === 0 || e.length - t < e.highWaterMark) && (n = true, he("length less than watermark", n)), e.ended || e.reading || e.destroyed || e.errored || !e.constructed) n = false, he("reading, ended or constructing", n);
    else if (n) {
      he("do read"), e.state |= pn | xi, e.length === 0 && (e.state |= Pi);
      try {
        this._read(e.highWaterMark);
      } catch (s) {
        Nr(this, s);
      }
      e.state &= ~xi, e.reading || (t = Jf(r, e));
    }
    let i;
    return t > 0 ? i = fd(t, e) : i = null, i === null ? (e.needReadable = e.length <= e.highWaterMark, t = 0) : (e.length -= t, e.multiAwaitDrain ? e.awaitDrainWriters.clear() : e.awaitDrainWriters = null), e.length === 0 && (e.ended || (e.needReadable = true), r !== t && e.ended && cs(this)), i !== null && !e.errorEmitted && !e.closeEmitted && (e.dataEmitted = true, this.emit("data", i)), i;
  };
  function iw(t, e) {
    if (he("onEofChunk"), !e.ended) {
      if (e.decoder) {
        let r = e.decoder.end();
        r && r.length && (e.buffer.push(r), e.length += e.objectMode ? 1 : r.length);
      }
      e.ended = true, e.sync ? Ri(t) : (e.needReadable = false, e.emittedReadable = true, ad(t));
    }
  }
  function Ri(t) {
    let e = t._readableState;
    he("emitReadable", e.needReadable, e.emittedReadable), e.needReadable = false, e.emittedReadable || (he("emitReadable", e.flowing), e.emittedReadable = true, ot.nextTick(ad, t));
  }
  function ad(t) {
    let e = t._readableState;
    he("emitReadable_", e.destroyed, e.length, e.ended), !e.destroyed && !e.errored && (e.length || e.ended) && (t.emit("readable"), e.emittedReadable = false), e.needReadable = !e.flowing && !e.ended && e.length <= e.highWaterMark, ld(t);
  }
  function Ti(t, e) {
    !e.readingMore && e.constructed && (e.readingMore = true, ot.nextTick(ow, t, e));
  }
  function ow(t, e) {
    for (; !e.reading && !e.ended && (e.length < e.highWaterMark || e.flowing && e.length === 0); ) {
      let r = e.length;
      if (he("maybeReadMore read 0"), t.read(0), r === e.length) break;
    }
    e.readingMore = false;
  }
  le.prototype._read = function(t) {
    throw new F_("_read()");
  };
  le.prototype.pipe = function(t, e) {
    let r = this, n = this._readableState;
    n.pipes.length === 1 && (n.multiAwaitDrain || (n.multiAwaitDrain = true, n.awaitDrainWriters = new O_(n.awaitDrainWriters ? [n.awaitDrainWriters] : []))), n.pipes.push(t), he("pipe count=%d opts=%j", n.pipes.length, e);
    let s = (!e || e.end !== false) && t !== ot.stdout && t !== ot.stderr ? u : b;
    n.endEmitted ? ot.nextTick(s) : r.once("end", s), t.on("unpipe", o);
    function o(m, w) {
      he("onunpipe"), m === r && w && w.hasUnpiped === false && (w.hasUnpiped = true, d());
    }
    function u() {
      he("onend"), t.end();
    }
    let c, f = false;
    function d() {
      he("cleanup"), t.removeListener("close", I2), t.removeListener("finish", S), c && t.removeListener("drain", c), t.removeListener("error", p), t.removeListener("unpipe", o), r.removeListener("end", u), r.removeListener("end", b), r.removeListener("data", _), f = true, c && n.awaitDrainWriters && (!t._writableState || t._writableState.needDrain) && c();
    }
    function h() {
      f || (n.pipes.length === 1 && n.pipes[0] === t ? (he("false write response, pause", 0), n.awaitDrainWriters = t, n.multiAwaitDrain = false) : n.pipes.length > 1 && n.pipes.includes(t) && (he("false write response, pause", n.awaitDrainWriters.size), n.awaitDrainWriters.add(t)), r.pause()), c || (c = sw(r, t), t.on("drain", c));
    }
    r.on("data", _);
    function _(m) {
      he("ondata");
      let w = t.write(m);
      he("dest.write", w), w === false && h();
    }
    function p(m) {
      if (he("onerror", m), b(), t.removeListener("error", p), t.listenerCount("error") === 0) {
        let w = t._writableState || t._readableState;
        w && !w.errorEmitted ? Nr(t, m) : t.emit("error", m);
      }
    }
    B_(t, "error", p);
    function I2() {
      t.removeListener("finish", S), b();
    }
    t.once("close", I2);
    function S() {
      he("onfinish"), t.removeListener("close", I2), b();
    }
    t.once("finish", S);
    function b() {
      he("unpipe"), r.unpipe(t);
    }
    return t.emit("pipe", r), t.writableNeedDrain === true ? h() : n.flowing || (he("pipe resume"), r.resume()), t;
  };
  function sw(t, e) {
    return function() {
      let n = t._readableState;
      n.awaitDrainWriters === e ? (he("pipeOnDrain", 1), n.awaitDrainWriters = null) : n.multiAwaitDrain && (he("pipeOnDrain", n.awaitDrainWriters.size), n.awaitDrainWriters.delete(e)), (!n.awaitDrainWriters || n.awaitDrainWriters.size === 0) && t.listenerCount("data") && t.resume();
    };
  }
  le.prototype.unpipe = function(t) {
    let e = this._readableState, r = { hasUnpiped: false };
    if (e.pipes.length === 0) return this;
    if (!t) {
      let i = e.pipes;
      e.pipes = [], this.pause();
      for (let s = 0; s < i.length; s++) i[s].emit("unpipe", this, { hasUnpiped: false });
      return this;
    }
    let n = A_(e.pipes, t);
    return n === -1 ? this : (e.pipes.splice(n, 1), e.pipes.length === 0 && this.pause(), t.emit("unpipe", this, r), this);
  };
  le.prototype.on = function(t, e) {
    let r = zt.prototype.on.call(this, t, e), n = this._readableState;
    return t === "data" ? (n.readableListening = this.listenerCount("readable") > 0, n.flowing !== false && this.resume()) : t === "readable" && !n.endEmitted && !n.readableListening && (n.readableListening = n.needReadable = true, n.flowing = false, n.emittedReadable = false, he("on readable", n.length, n.reading), n.length ? Ri(this) : n.reading || ot.nextTick(aw, this)), r;
  };
  le.prototype.addListener = le.prototype.on;
  le.prototype.removeListener = function(t, e) {
    let r = zt.prototype.removeListener.call(this, t, e);
    return t === "readable" && ot.nextTick(ud, this), r;
  };
  le.prototype.off = le.prototype.removeListener;
  le.prototype.removeAllListeners = function(t) {
    let e = zt.prototype.removeAllListeners.apply(this, arguments);
    return (t === "readable" || t === void 0) && ot.nextTick(ud, this), e;
  };
  function ud(t) {
    let e = t._readableState;
    e.readableListening = t.listenerCount("readable") > 0, e.resumeScheduled && e[hr] === false ? e.flowing = true : t.listenerCount("data") > 0 ? t.resume() : e.readableListening || (e.flowing = null);
  }
  function aw(t) {
    he("readable nexttick read 0"), t.read(0);
  }
  le.prototype.resume = function() {
    let t = this._readableState;
    return t.flowing || (he("resume"), t.flowing = !t.readableListening, uw(this, t)), t[hr] = false, this;
  };
  function uw(t, e) {
    e.resumeScheduled || (e.resumeScheduled = true, ot.nextTick(lw, t, e));
  }
  function lw(t, e) {
    he("resume", e.reading), e.reading || t.read(0), e.resumeScheduled = false, t.emit("resume"), ld(t), e.flowing && !e.reading && t.read(0);
  }
  le.prototype.pause = function() {
    return he("call pause flowing=%j", this._readableState.flowing), this._readableState.flowing !== false && (he("pause"), this._readableState.flowing = false, this.emit("pause")), this._readableState[hr] = true, this;
  };
  function ld(t) {
    let e = t._readableState;
    for (he("flow", e.flowing); e.flowing && t.read() !== null; ) ;
  }
  le.prototype.wrap = function(t) {
    let e = false;
    t.on("data", (n) => {
      !this.push(n) && t.pause && (e = true, t.pause());
    }), t.on("end", () => {
      this.push(null);
    }), t.on("error", (n) => {
      Nr(this, n);
    }), t.on("close", () => {
      this.destroy();
    }), t.on("destroy", () => {
      this.destroy();
    }), this._read = () => {
      e && t.resume && (e = false, t.resume());
    };
    let r = T_(t);
    for (let n = 1; n < r.length; n++) {
      let i = r[n];
      this[i] === void 0 && typeof t[i] == "function" && (this[i] = t[i].bind(t));
    }
    return this;
  };
  le.prototype[k_] = function() {
    return cd(this);
  };
  le.prototype.iterator = function(t) {
    return t !== void 0 && H_(t, "options"), cd(this, t);
  };
  function cd(t, e) {
    typeof t.read != "function" && (t = le.wrap(t, { objectMode: true }));
    let r = cw(t, e);
    return r.stream = t, r;
  }
  async function* cw(t, e) {
    let r = us;
    function n(o) {
      this === t ? (r(), r = us) : r = o;
    }
    t.on("readable", n);
    let i, s = ed(t, { writable: false }, (o) => {
      i = o ? Yf(i, o) : null, r(), r = us;
    });
    try {
      for (; ; ) {
        let o = t.destroyed ? null : t.read();
        if (o !== null) yield o;
        else {
          if (i) throw i;
          if (i === null) return;
          await new Zf(n);
        }
      }
    } catch (o) {
      throw i = Yf(i, o), i;
    } finally {
      (i || e?.destroyOnReturn !== false) && (i === void 0 || t._readableState.autoDestroy) ? qr.destroyer(t, null) : (t.off("readable", n), s());
    }
  }
  ps(le.prototype, { readable: { __proto__: null, get() {
    let t = this._readableState;
    return !!t && t.readable !== false && !t.destroyed && !t.errorEmitted && !t.endEmitted;
  }, set(t) {
    this._readableState && (this._readableState.readable = !!t);
  } }, readableDidRead: { __proto__: null, enumerable: false, get: function() {
    return this._readableState.dataEmitted;
  } }, readableAborted: { __proto__: null, enumerable: false, get: function() {
    return !!(this._readableState.readable !== false && (this._readableState.destroyed || this._readableState.errored) && !this._readableState.endEmitted);
  } }, readableHighWaterMark: { __proto__: null, enumerable: false, get: function() {
    return this._readableState.highWaterMark;
  } }, readableBuffer: { __proto__: null, enumerable: false, get: function() {
    return this._readableState && this._readableState.buffer;
  } }, readableFlowing: { __proto__: null, enumerable: false, get: function() {
    return this._readableState.flowing;
  }, set: function(t) {
    this._readableState && (this._readableState.flowing = t);
  } }, readableLength: { __proto__: null, enumerable: false, get() {
    return this._readableState.length;
  } }, readableObjectMode: { __proto__: null, enumerable: false, get() {
    return this._readableState ? this._readableState.objectMode : false;
  } }, readableEncoding: { __proto__: null, enumerable: false, get() {
    return this._readableState ? this._readableState.encoding : null;
  } }, errored: { __proto__: null, enumerable: false, get() {
    return this._readableState ? this._readableState.errored : null;
  } }, closed: { __proto__: null, get() {
    return this._readableState ? this._readableState.closed : false;
  } }, destroyed: { __proto__: null, enumerable: false, get() {
    return this._readableState ? this._readableState.destroyed : false;
  }, set(t) {
    this._readableState && (this._readableState.destroyed = t);
  } }, readableEnded: { __proto__: null, enumerable: false, get() {
    return this._readableState ? this._readableState.endEmitted : false;
  } } });
  ps(Oi.prototype, { pipesCount: { __proto__: null, get() {
    return this.pipes.length;
  } }, paused: { __proto__: null, get() {
    return this[hr] !== false;
  }, set(t) {
    this[hr] = !!t;
  } } });
  le._fromList = fd;
  function fd(t, e) {
    if (e.length === 0) return null;
    let r;
    return e.objectMode ? r = e.buffer.shift() : !t || t >= e.length ? (e.decoder ? r = e.buffer.join("") : e.buffer.length === 1 ? r = e.buffer.first() : r = e.buffer.concat(e.length), e.buffer.clear()) : r = e.buffer.consume(t, e.decoder), r;
  }
  function cs(t) {
    let e = t._readableState;
    he("endReadable", e.endEmitted), e.endEmitted || (e.ended = true, ot.nextTick(fw, e, t));
  }
  function fw(t, e) {
    if (he("endReadableNT", t.endEmitted, t.length), !t.errored && !t.closeEmitted && !t.endEmitted && t.length === 0) {
      if (t.endEmitted = true, e.emit("end"), e.writable && e.allowHalfOpen === false) ot.nextTick(dw, e);
      else if (t.autoDestroy) {
        let r = e._writableState;
        (!r || r.autoDestroy && (r.finished || r.writable === false)) && e.destroy();
      }
    }
  }
  function dw(t) {
    t.writable && !t.writableEnded && !t.destroyed && t.end();
  }
  le.from = function(t, e) {
    return z_(le, t, e);
  };
  var fs;
  function dd() {
    return fs === void 0 && (fs = {}), fs;
  }
  le.fromWeb = function(t, e) {
    return dd().newStreamReadableFromReadableStream(t, e);
  };
  le.toWeb = function(t, e) {
    return dd().newReadableStreamFromStreamReadable(t, e);
  };
  le.wrap = function(t, e) {
    var r, n;
    return new le({ objectMode: (r = (n = t.readableObjectMode) !== null && n !== void 0 ? n : t.objectMode) !== null && r !== void 0 ? r : true, ...e, destroy(i, s) {
      qr.destroyer(t, i), s(i);
    } }).wrap(t);
  };
});
var Ni = H((JO, Id) => {
  "use strict";
  x();
  T();
  P2();
  var pr = (At(), ge(L2)), { ArrayPrototypeSlice: yd, Error: hw, FunctionPrototypeSymbolHasInstance: bd, ObjectDefineProperty: md, ObjectDefineProperties: pw, ObjectSetPrototypeOf: _d, StringPrototypeToLowerCase: gw, Symbol: yw, SymbolHasInstance: bw } = Ee();
  Id.exports = Ie;
  Ie.WritableState = mn;
  var { EventEmitter: mw } = (Vt(), ge(Wt)), yn = Si().Stream, { Buffer: ki } = (Re(), ge(Be)), Bi = fr(), { addAbortSignal: _w } = fn(), { getHighWaterMark: ww, getDefaultHighWaterMark: vw } = dn(), { ERR_INVALID_ARG_TYPE: Sw, ERR_METHOD_NOT_IMPLEMENTED: Ew, ERR_MULTIPLE_CALLBACK: wd, ERR_STREAM_CANNOT_PIPE: Aw, ERR_STREAM_DESTROYED: bn, ERR_STREAM_ALREADY_FINISHED: Iw, ERR_STREAM_NULL_VALUES: xw, ERR_STREAM_WRITE_AFTER_END: Pw, ERR_UNKNOWN_ENCODING: vd } = qe().codes, { errorOrDestroy: Dr } = Bi;
  _d(Ie.prototype, yn.prototype);
  _d(Ie, yn);
  function bs() {
  }
  var Ur = yw("kOnFinished");
  function mn(t, e, r) {
    typeof r != "boolean" && (r = e instanceof gt()), this.objectMode = !!(t && t.objectMode), r && (this.objectMode = this.objectMode || !!(t && t.writableObjectMode)), this.highWaterMark = t ? ww(this, t, "writableHighWaterMark", r) : vw(false), this.finalCalled = false, this.needDrain = false, this.ending = false, this.ended = false, this.finished = false, this.destroyed = false;
    let n = !!(t && t.decodeStrings === false);
    this.decodeStrings = !n, this.defaultEncoding = t && t.defaultEncoding || "utf8", this.length = 0, this.writing = false, this.corked = 0, this.sync = true, this.bufferProcessing = false, this.onwrite = Ow.bind(void 0, e), this.writecb = null, this.writelen = 0, this.afterWriteTickInfo = null, Mi(this), this.pendingcb = 0, this.constructed = true, this.prefinished = false, this.errorEmitted = false, this.emitClose = !t || t.emitClose !== false, this.autoDestroy = !t || t.autoDestroy !== false, this.errored = null, this.closed = false, this.closeEmitted = false, this[Ur] = [];
  }
  function Mi(t) {
    t.buffered = [], t.bufferedIndex = 0, t.allBuffers = true, t.allNoop = true;
  }
  mn.prototype.getBuffer = function() {
    return yd(this.buffered, this.bufferedIndex);
  };
  md(mn.prototype, "bufferedRequestCount", { __proto__: null, get() {
    return this.buffered.length - this.bufferedIndex;
  } });
  function Ie(t) {
    let e = this instanceof gt();
    if (!e && !bd(Ie, this)) return new Ie(t);
    this._writableState = new mn(t, this, e), t && (typeof t.write == "function" && (this._write = t.write), typeof t.writev == "function" && (this._writev = t.writev), typeof t.destroy == "function" && (this._destroy = t.destroy), typeof t.final == "function" && (this._final = t.final), typeof t.construct == "function" && (this._construct = t.construct), t.signal && _w(t.signal, this)), yn.call(this, t), Bi.construct(this, () => {
      let r = this._writableState;
      r.writing || _s(this, r), ws(this, r);
    });
  }
  md(Ie, bw, { __proto__: null, value: function(t) {
    return bd(this, t) ? true : this !== Ie ? false : t && t._writableState instanceof mn;
  } });
  Ie.prototype.pipe = function() {
    Dr(this, new Aw());
  };
  function Sd(t, e, r, n) {
    let i = t._writableState;
    if (typeof r == "function") n = r, r = i.defaultEncoding;
    else {
      if (!r) r = i.defaultEncoding;
      else if (r !== "buffer" && !ki.isEncoding(r)) throw new vd(r);
      typeof n != "function" && (n = bs);
    }
    if (e === null) throw new xw();
    if (!i.objectMode) if (typeof e == "string") i.decodeStrings !== false && (e = ki.from(e, r), r = "buffer");
    else if (e instanceof ki) r = "buffer";
    else if (yn._isUint8Array(e)) e = yn._uint8ArrayToBuffer(e), r = "buffer";
    else throw new Sw("chunk", ["string", "Buffer", "Uint8Array"], e);
    let s;
    return i.ending ? s = new Pw() : i.destroyed && (s = new bn("write")), s ? (pr.nextTick(n, s), Dr(t, s, true), s) : (i.pendingcb++, Tw(t, i, e, r, n));
  }
  Ie.prototype.write = function(t, e, r) {
    return Sd(this, t, e, r) === true;
  };
  Ie.prototype.cork = function() {
    this._writableState.corked++;
  };
  Ie.prototype.uncork = function() {
    let t = this._writableState;
    t.corked && (t.corked--, t.writing || _s(this, t));
  };
  Ie.prototype.setDefaultEncoding = function(e) {
    if (typeof e == "string" && (e = gw(e)), !ki.isEncoding(e)) throw new vd(e);
    return this._writableState.defaultEncoding = e, this;
  };
  function Tw(t, e, r, n, i) {
    let s = e.objectMode ? 1 : r.length;
    e.length += s;
    let o = e.length < e.highWaterMark;
    return o || (e.needDrain = true), e.writing || e.corked || e.errored || !e.constructed ? (e.buffered.push({ chunk: r, encoding: n, callback: i }), e.allBuffers && n !== "buffer" && (e.allBuffers = false), e.allNoop && i !== bs && (e.allNoop = false)) : (e.writelen = s, e.writecb = i, e.writing = true, e.sync = true, t._write(r, n, e.onwrite), e.sync = false), o && !e.errored && !e.destroyed;
  }
  function pd(t, e, r, n, i, s, o) {
    e.writelen = n, e.writecb = o, e.writing = true, e.sync = true, e.destroyed ? e.onwrite(new bn("write")) : r ? t._writev(i, e.onwrite) : t._write(i, s, e.onwrite), e.sync = false;
  }
  function gd(t, e, r, n) {
    --e.pendingcb, n(r), ms(e), Dr(t, r);
  }
  function Ow(t, e) {
    let r = t._writableState, n = r.sync, i = r.writecb;
    if (typeof i != "function") {
      Dr(t, new wd());
      return;
    }
    r.writing = false, r.writecb = null, r.length -= r.writelen, r.writelen = 0, e ? (e.stack, r.errored || (r.errored = e), t._readableState && !t._readableState.errored && (t._readableState.errored = e), n ? pr.nextTick(gd, t, r, e, i) : gd(t, r, e, i)) : (r.buffered.length > r.bufferedIndex && _s(t, r), n ? r.afterWriteTickInfo !== null && r.afterWriteTickInfo.cb === i ? r.afterWriteTickInfo.count++ : (r.afterWriteTickInfo = { count: 1, cb: i, stream: t, state: r }, pr.nextTick(Rw, r.afterWriteTickInfo)) : Ed(t, r, 1, i));
  }
  function Rw({ stream: t, state: e, count: r, cb: n }) {
    return e.afterWriteTickInfo = null, Ed(t, e, r, n);
  }
  function Ed(t, e, r, n) {
    for (!e.ending && !t.destroyed && e.length === 0 && e.needDrain && (e.needDrain = false, t.emit("drain")); r-- > 0; ) e.pendingcb--, n();
    e.destroyed && ms(e), ws(t, e);
  }
  function ms(t) {
    if (t.writing) return;
    for (let i = t.bufferedIndex; i < t.buffered.length; ++i) {
      var e;
      let { chunk: s, callback: o } = t.buffered[i], u = t.objectMode ? 1 : s.length;
      t.length -= u, o((e = t.errored) !== null && e !== void 0 ? e : new bn("write"));
    }
    let r = t[Ur].splice(0);
    for (let i = 0; i < r.length; i++) {
      var n;
      r[i]((n = t.errored) !== null && n !== void 0 ? n : new bn("end"));
    }
    Mi(t);
  }
  function _s(t, e) {
    if (e.corked || e.bufferProcessing || e.destroyed || !e.constructed) return;
    let { buffered: r, bufferedIndex: n, objectMode: i } = e, s = r.length - n;
    if (!s) return;
    let o = n;
    if (e.bufferProcessing = true, s > 1 && t._writev) {
      e.pendingcb -= s - 1;
      let u = e.allNoop ? bs : (f) => {
        for (let d = o; d < r.length; ++d) r[d].callback(f);
      }, c = e.allNoop && o === 0 ? r : yd(r, o);
      c.allBuffers = e.allBuffers, pd(t, e, true, e.length, c, "", u), Mi(e);
    } else {
      do {
        let { chunk: u, encoding: c, callback: f } = r[o];
        r[o++] = null;
        let d = i ? 1 : u.length;
        pd(t, e, false, d, u, c, f);
      } while (o < r.length && !e.writing);
      o === r.length ? Mi(e) : o > 256 ? (r.splice(0, o), e.bufferedIndex = 0) : e.bufferedIndex = o;
    }
    e.bufferProcessing = false;
  }
  Ie.prototype._write = function(t, e, r) {
    if (this._writev) this._writev([{ chunk: t, encoding: e }], r);
    else throw new Ew("_write()");
  };
  Ie.prototype._writev = null;
  Ie.prototype.end = function(t, e, r) {
    let n = this._writableState;
    typeof t == "function" ? (r = t, t = null, e = null) : typeof e == "function" && (r = e, e = null);
    let i;
    if (t != null) {
      let s = Sd(this, t, e);
      s instanceof hw && (i = s);
    }
    return n.corked && (n.corked = 1, this.uncork()), i || (!n.errored && !n.ending ? (n.ending = true, ws(this, n, true), n.ended = true) : n.finished ? i = new Iw("end") : n.destroyed && (i = new bn("end"))), typeof r == "function" && (i || n.finished ? pr.nextTick(r, i) : n[Ur].push(r)), this;
  };
  function Ci(t) {
    return t.ending && !t.destroyed && t.constructed && t.length === 0 && !t.errored && t.buffered.length === 0 && !t.finished && !t.writing && !t.errorEmitted && !t.closeEmitted;
  }
  function kw(t, e) {
    let r = false;
    function n(i) {
      if (r) {
        Dr(t, i ?? wd());
        return;
      }
      if (r = true, e.pendingcb--, i) {
        let s = e[Ur].splice(0);
        for (let o = 0; o < s.length; o++) s[o](i);
        Dr(t, i, e.sync);
      } else Ci(e) && (e.prefinished = true, t.emit("prefinish"), e.pendingcb++, pr.nextTick(ys, t, e));
    }
    e.sync = true, e.pendingcb++;
    try {
      t._final(n);
    } catch (i) {
      n(i);
    }
    e.sync = false;
  }
  function Cw(t, e) {
    !e.prefinished && !e.finalCalled && (typeof t._final == "function" && !e.destroyed ? (e.finalCalled = true, kw(t, e)) : (e.prefinished = true, t.emit("prefinish")));
  }
  function ws(t, e, r) {
    Ci(e) && (Cw(t, e), e.pendingcb === 0 && (r ? (e.pendingcb++, pr.nextTick((n, i) => {
      Ci(i) ? ys(n, i) : i.pendingcb--;
    }, t, e)) : Ci(e) && (e.pendingcb++, ys(t, e))));
  }
  function ys(t, e) {
    e.pendingcb--, e.finished = true;
    let r = e[Ur].splice(0);
    for (let n = 0; n < r.length; n++) r[n]();
    if (t.emit("finish"), e.autoDestroy) {
      let n = t._readableState;
      (!n || n.autoDestroy && (n.endEmitted || n.readable === false)) && t.destroy();
    }
  }
  pw(Ie.prototype, { closed: { __proto__: null, get() {
    return this._writableState ? this._writableState.closed : false;
  } }, destroyed: { __proto__: null, get() {
    return this._writableState ? this._writableState.destroyed : false;
  }, set(t) {
    this._writableState && (this._writableState.destroyed = t);
  } }, writable: { __proto__: null, get() {
    let t = this._writableState;
    return !!t && t.writable !== false && !t.destroyed && !t.errored && !t.ending && !t.ended;
  }, set(t) {
    this._writableState && (this._writableState.writable = !!t);
  } }, writableFinished: { __proto__: null, get() {
    return this._writableState ? this._writableState.finished : false;
  } }, writableObjectMode: { __proto__: null, get() {
    return this._writableState ? this._writableState.objectMode : false;
  } }, writableBuffer: { __proto__: null, get() {
    return this._writableState && this._writableState.getBuffer();
  } }, writableEnded: { __proto__: null, get() {
    return this._writableState ? this._writableState.ending : false;
  } }, writableNeedDrain: { __proto__: null, get() {
    let t = this._writableState;
    return t ? !t.destroyed && !t.ending && t.needDrain : false;
  } }, writableHighWaterMark: { __proto__: null, get() {
    return this._writableState && this._writableState.highWaterMark;
  } }, writableCorked: { __proto__: null, get() {
    return this._writableState ? this._writableState.corked : 0;
  } }, writableLength: { __proto__: null, get() {
    return this._writableState && this._writableState.length;
  } }, errored: { __proto__: null, enumerable: false, get() {
    return this._writableState ? this._writableState.errored : null;
  } }, writableAborted: { __proto__: null, enumerable: false, get: function() {
    return !!(this._writableState.writable !== false && (this._writableState.destroyed || this._writableState.errored) && !this._writableState.finished);
  } } });
  var Mw = Bi.destroy;
  Ie.prototype.destroy = function(t, e) {
    let r = this._writableState;
    return !r.destroyed && (r.bufferedIndex < r.buffered.length || r[Ur].length) && pr.nextTick(ms, r), Mw.call(this, t, e), this;
  };
  Ie.prototype._undestroy = Bi.undestroy;
  Ie.prototype._destroy = function(t, e) {
    e(t);
  };
  Ie.prototype[mw.captureRejectionSymbol] = function(t) {
    this.destroy(t);
  };
  var gs;
  function Ad() {
    return gs === void 0 && (gs = {}), gs;
  }
  Ie.fromWeb = function(t, e) {
    return Ad().newStreamWritableFromWritableStream(t, e);
  };
  Ie.toWeb = function(t) {
    return Ad().newWritableStreamFromStreamWritable(t);
  };
});
var Fd = H((aR, Ud) => {
  x();
  T();
  P2();
  var vs = (At(), ge(L2)), Bw = (Re(), ge(Be)), { isReadable: Nw, isWritable: Lw, isIterable: xd, isNodeStream: qw, isReadableNodeStream: Pd, isWritableNodeStream: Td, isDuplexNodeStream: Dw, isReadableStream: Od, isWritableStream: Rd } = dt(), kd = It(), { AbortError: qd, codes: { ERR_INVALID_ARG_TYPE: Uw, ERR_INVALID_RETURN_VALUE: Cd } } = qe(), { destroyer: jr } = fr(), Fw = gt(), Dd = gn(), jw = Ni(), { createDeferredPromise: Md } = $e(), Bd = ss(), Nd = globalThis.Blob || Bw.Blob, $w = typeof Nd < "u" ? function(e) {
    return e instanceof Nd;
  } : function(e) {
    return false;
  }, Ww = globalThis.AbortController || kr().AbortController, { FunctionPrototypeCall: Ld } = Ee(), Gt = class extends Fw {
    constructor(e) {
      super(e), e?.readable === false && (this._readableState.readable = false, this._readableState.ended = true, this._readableState.endEmitted = true), e?.writable === false && (this._writableState.writable = false, this._writableState.ending = true, this._writableState.ended = true, this._writableState.finished = true);
    }
  };
  Ud.exports = function t(e, r) {
    if (Dw(e)) return e;
    if (Pd(e)) return Fr({ readable: e });
    if (Td(e)) return Fr({ writable: e });
    if (qw(e)) return Fr({ writable: false, readable: false });
    if (Od(e)) return Fr({ readable: Dd.fromWeb(e) });
    if (Rd(e)) return Fr({ writable: jw.fromWeb(e) });
    if (typeof e == "function") {
      let { value: i, write: s, final: o, destroy: u } = Vw(e);
      if (xd(i)) return Bd(Gt, i, { objectMode: true, write: s, final: o, destroy: u });
      let c = i?.then;
      if (typeof c == "function") {
        let f, d = Ld(c, i, (h) => {
          if (h != null) throw new Cd("nully", "body", h);
        }, (h) => {
          jr(f, h);
        });
        return f = new Gt({ objectMode: true, readable: false, write: s, final(h) {
          o(async () => {
            try {
              await d, vs.nextTick(h, null);
            } catch (_) {
              vs.nextTick(h, _);
            }
          });
        }, destroy: u });
      }
      throw new Cd("Iterable, AsyncIterable or AsyncFunction", r, i);
    }
    if ($w(e)) return t(e.arrayBuffer());
    if (xd(e)) return Bd(Gt, e, { objectMode: true, writable: false });
    if (Od(e?.readable) && Rd(e?.writable)) return Gt.fromWeb(e);
    if (typeof e?.writable == "object" || typeof e?.readable == "object") {
      let i = e != null && e.readable ? Pd(e?.readable) ? e?.readable : t(e.readable) : void 0, s = e != null && e.writable ? Td(e?.writable) ? e?.writable : t(e.writable) : void 0;
      return Fr({ readable: i, writable: s });
    }
    let n = e?.then;
    if (typeof n == "function") {
      let i;
      return Ld(n, e, (s) => {
        s != null && i.push(s), i.push(null);
      }, (s) => {
        jr(i, s);
      }), i = new Gt({ objectMode: true, writable: false, read() {
      } });
    }
    throw new Uw(r, ["Blob", "ReadableStream", "WritableStream", "Stream", "Iterable", "AsyncIterable", "Function", "{ readable, writable } pair", "Promise"], e);
  };
  function Vw(t) {
    let { promise: e, resolve: r } = Md(), n = new Ww(), i = n.signal;
    return { value: t((async function* () {
      for (; ; ) {
        let o = e;
        e = null;
        let { chunk: u, done: c, cb: f } = await o;
        if (vs.nextTick(f), c) return;
        if (i.aborted) throw new qd(void 0, { cause: i.reason });
        ({ promise: e, resolve: r } = Md()), yield u;
      }
    })(), { signal: i }), write(o, u, c) {
      let f = r;
      r = null, f({ chunk: o, done: false, cb: c });
    }, final(o) {
      let u = r;
      r = null, u({ done: true, cb: o });
    }, destroy(o, u) {
      n.abort(), u(o);
    } };
  }
  function Fr(t) {
    let e = t.readable && typeof t.readable.read != "function" ? Dd.wrap(t.readable) : t.readable, r = t.writable, n = !!Nw(e), i = !!Lw(r), s, o, u, c, f;
    function d(h) {
      let _ = c;
      c = null, _ ? _(h) : h && f.destroy(h);
    }
    return f = new Gt({ readableObjectMode: !!(e != null && e.readableObjectMode), writableObjectMode: !!(r != null && r.writableObjectMode), readable: n, writable: i }), i && (kd(r, (h) => {
      i = false, h && jr(e, h), d(h);
    }), f._write = function(h, _, p) {
      r.write(h, _) ? p() : s = p;
    }, f._final = function(h) {
      r.end(), o = h;
    }, r.on("drain", function() {
      if (s) {
        let h = s;
        s = null, h();
      }
    }), r.on("finish", function() {
      if (o) {
        let h = o;
        o = null, h();
      }
    })), n && (kd(e, (h) => {
      n = false, h && jr(e, h), d(h);
    }), e.on("readable", function() {
      if (u) {
        let h = u;
        u = null, h();
      }
    }), e.on("end", function() {
      f.push(null);
    }), f._read = function() {
      for (; ; ) {
        let h = e.read();
        if (h === null) {
          u = f._read;
          return;
        }
        if (!f.push(h)) return;
      }
    }), f._destroy = function(h, _) {
      !h && c !== null && (h = new qd()), u = null, s = null, o = null, c === null ? _(h) : (c = _, jr(r, h), jr(e, h));
    }, f;
  }
});
var gt = H((bR, Wd) => {
  "use strict";
  x();
  T();
  P2();
  var { ObjectDefineProperties: Hw, ObjectGetOwnPropertyDescriptor: xt, ObjectKeys: zw, ObjectSetPrototypeOf: jd } = Ee();
  Wd.exports = st;
  var As = gn(), Xe = Ni();
  jd(st.prototype, As.prototype);
  jd(st, As);
  {
    let t = zw(Xe.prototype);
    for (let e = 0; e < t.length; e++) {
      let r = t[e];
      st.prototype[r] || (st.prototype[r] = Xe.prototype[r]);
    }
  }
  function st(t) {
    if (!(this instanceof st)) return new st(t);
    As.call(this, t), Xe.call(this, t), t ? (this.allowHalfOpen = t.allowHalfOpen !== false, t.readable === false && (this._readableState.readable = false, this._readableState.ended = true, this._readableState.endEmitted = true), t.writable === false && (this._writableState.writable = false, this._writableState.ending = true, this._writableState.ended = true, this._writableState.finished = true)) : this.allowHalfOpen = true;
  }
  Hw(st.prototype, { writable: { __proto__: null, ...xt(Xe.prototype, "writable") }, writableHighWaterMark: { __proto__: null, ...xt(Xe.prototype, "writableHighWaterMark") }, writableObjectMode: { __proto__: null, ...xt(Xe.prototype, "writableObjectMode") }, writableBuffer: { __proto__: null, ...xt(Xe.prototype, "writableBuffer") }, writableLength: { __proto__: null, ...xt(Xe.prototype, "writableLength") }, writableFinished: { __proto__: null, ...xt(Xe.prototype, "writableFinished") }, writableCorked: { __proto__: null, ...xt(Xe.prototype, "writableCorked") }, writableEnded: { __proto__: null, ...xt(Xe.prototype, "writableEnded") }, writableNeedDrain: { __proto__: null, ...xt(Xe.prototype, "writableNeedDrain") }, destroyed: { __proto__: null, get() {
    return this._readableState === void 0 || this._writableState === void 0 ? false : this._readableState.destroyed && this._writableState.destroyed;
  }, set(t) {
    this._readableState && this._writableState && (this._readableState.destroyed = t, this._writableState.destroyed = t);
  } } });
  var Ss;
  function $d() {
    return Ss === void 0 && (Ss = {}), Ss;
  }
  st.fromWeb = function(t, e) {
    return $d().newStreamDuplexFromReadableWritablePair(t, e);
  };
  st.toWeb = function(t) {
    return $d().newReadableWritablePairFromDuplex(t);
  };
  var Es;
  st.from = function(t) {
    return Es || (Es = Fd()), Es(t, "body");
  };
});
var Ps = H((PR, Hd) => {
  "use strict";
  x();
  T();
  P2();
  var { ObjectSetPrototypeOf: Vd, Symbol: Gw } = Ee();
  Hd.exports = Pt;
  var { ERR_METHOD_NOT_IMPLEMENTED: Qw } = qe().codes, xs = gt(), { getHighWaterMark: Kw } = dn();
  Vd(Pt.prototype, xs.prototype);
  Vd(Pt, xs);
  var _n = Gw("kCallback");
  function Pt(t) {
    if (!(this instanceof Pt)) return new Pt(t);
    let e = t ? Kw(this, t, "readableHighWaterMark", true) : null;
    e === 0 && (t = { ...t, highWaterMark: null, readableHighWaterMark: e, writableHighWaterMark: t.writableHighWaterMark || 0 }), xs.call(this, t), this._readableState.sync = false, this[_n] = null, t && (typeof t.transform == "function" && (this._transform = t.transform), typeof t.flush == "function" && (this._flush = t.flush)), this.on("prefinish", Yw);
  }
  function Is(t) {
    typeof this._flush == "function" && !this.destroyed ? this._flush((e, r) => {
      if (e) {
        t ? t(e) : this.destroy(e);
        return;
      }
      r != null && this.push(r), this.push(null), t && t();
    }) : (this.push(null), t && t());
  }
  function Yw() {
    this._final !== Is && Is.call(this);
  }
  Pt.prototype._final = Is;
  Pt.prototype._transform = function(t, e, r) {
    throw new Qw("_transform()");
  };
  Pt.prototype._write = function(t, e, r) {
    let n = this._readableState, i = this._writableState, s = n.length;
    this._transform(t, e, (o, u) => {
      if (o) {
        r(o);
        return;
      }
      u != null && this.push(u), i.ended || s === n.length || n.length < n.highWaterMark ? r() : this[_n] = r;
    });
  };
  Pt.prototype._read = function() {
    if (this[_n]) {
      let t = this[_n];
      this[_n] = null, t();
    }
  };
});
var Os = H((qR, Gd) => {
  "use strict";
  x();
  T();
  P2();
  var { ObjectSetPrototypeOf: zd } = Ee();
  Gd.exports = $r;
  var Ts = Ps();
  zd($r.prototype, Ts.prototype);
  zd($r, Ts);
  function $r(t) {
    if (!(this instanceof $r)) return new $r(t);
    Ts.call(this, t);
  }
  $r.prototype._transform = function(t, e, r) {
    r(null, t);
  };
});
var Ui = H((GR, Xd) => {
  x();
  T();
  P2();
  var wn = (At(), ge(L2)), { ArrayIsArray: Jw, Promise: Xw, SymbolAsyncIterator: Zw, SymbolDispose: ev } = Ee(), Di = It(), { once: tv } = $e(), rv = fr(), Qd = gt(), { aggregateTwoErrors: nv, codes: { ERR_INVALID_ARG_TYPE: Ds, ERR_INVALID_RETURN_VALUE: Rs, ERR_MISSING_ARGS: iv, ERR_STREAM_DESTROYED: ov, ERR_STREAM_PREMATURE_CLOSE: sv }, AbortError: av } = qe(), { validateFunction: uv, validateAbortSignal: lv } = Mr(), { isIterable: gr, isReadable: ks, isReadableNodeStream: qi, isNodeStream: Kd, isTransformStream: Wr, isWebStream: cv, isReadableStream: Cs, isReadableFinished: fv } = dt(), dv = globalThis.AbortController || kr().AbortController, Ms, Bs, Ns;
  function Yd(t, e, r) {
    let n = false;
    t.on("close", () => {
      n = true;
    });
    let i = Di(t, { readable: e, writable: r }, (s) => {
      n = !s;
    });
    return { destroy: (s) => {
      n || (n = true, rv.destroyer(t, s || new ov("pipe")));
    }, cleanup: i };
  }
  function hv(t) {
    return uv(t[t.length - 1], "streams[stream.length - 1]"), t.pop();
  }
  function Ls(t) {
    if (gr(t)) return t;
    if (qi(t)) return pv(t);
    throw new Ds("val", ["Readable", "Iterable", "AsyncIterable"], t);
  }
  async function* pv(t) {
    Bs || (Bs = gn()), yield* Bs.prototype[Zw].call(t);
  }
  async function Li(t, e, r, { end: n }) {
    let i, s = null, o = (f) => {
      if (f && (i = f), s) {
        let d = s;
        s = null, d();
      }
    }, u = () => new Xw((f, d) => {
      i ? d(i) : s = () => {
        i ? d(i) : f();
      };
    });
    e.on("drain", o);
    let c = Di(e, { readable: false }, o);
    try {
      e.writableNeedDrain && await u();
      for await (let f of t) e.write(f) || await u();
      n && (e.end(), await u()), r();
    } catch (f) {
      r(i !== f ? nv(i, f) : f);
    } finally {
      c(), e.off("drain", o);
    }
  }
  async function qs(t, e, r, { end: n }) {
    Wr(e) && (e = e.writable);
    let i = e.getWriter();
    try {
      for await (let s of t) await i.ready, i.write(s).catch(() => {
      });
      await i.ready, n && await i.close(), r();
    } catch (s) {
      try {
        await i.abort(s), r(s);
      } catch (o) {
        r(o);
      }
    }
  }
  function gv(...t) {
    return Jd(t, tv(hv(t)));
  }
  function Jd(t, e, r) {
    if (t.length === 1 && Jw(t[0]) && (t = t[0]), t.length < 2) throw new iv("streams");
    let n = new dv(), i = n.signal, s = r?.signal, o = [];
    lv(s, "options.signal");
    function u() {
      I2(new av());
    }
    Ns = Ns || $e().addAbortListener;
    let c;
    s && (c = Ns(s, u));
    let f, d, h = [], _ = 0;
    function p(R) {
      I2(R, --_ === 0);
    }
    function I2(R, A) {
      var y;
      if (R && (!f || f.code === "ERR_STREAM_PREMATURE_CLOSE") && (f = R), !(!f && !A)) {
        for (; h.length; ) h.shift()(f);
        (y = c) === null || y === void 0 || y[ev](), n.abort(), A && (f || o.forEach((O) => O()), wn.nextTick(e, f, d));
      }
    }
    let S;
    for (let R = 0; R < t.length; R++) {
      let A = t[R], y = R < t.length - 1, O = R > 0, v = y || r?.end !== false, B = R === t.length - 1;
      if (Kd(A)) {
        let D = function(q) {
          q && q.name !== "AbortError" && q.code !== "ERR_STREAM_PREMATURE_CLOSE" && p(q);
        };
        var w = D;
        if (v) {
          let { destroy: q, cleanup: K } = Yd(A, y, O);
          h.push(q), ks(A) && B && o.push(K);
        }
        A.on("error", D), ks(A) && B && o.push(() => {
          A.removeListener("error", D);
        });
      }
      if (R === 0) if (typeof A == "function") {
        if (S = A({ signal: i }), !gr(S)) throw new Rs("Iterable, AsyncIterable or Stream", "source", S);
      } else gr(A) || qi(A) || Wr(A) ? S = A : S = Qd.from(A);
      else if (typeof A == "function") {
        if (Wr(S)) {
          var b;
          S = Ls((b = S) === null || b === void 0 ? void 0 : b.readable);
        } else S = Ls(S);
        if (S = A(S, { signal: i }), y) {
          if (!gr(S, true)) throw new Rs("AsyncIterable", `transform[${R - 1}]`, S);
        } else {
          var m;
          Ms || (Ms = Os());
          let D = new Ms({ objectMode: true }), q = (m = S) === null || m === void 0 ? void 0 : m.then;
          if (typeof q == "function") _++, q.call(S, (W) => {
            d = W, W != null && D.write(W), v && D.end(), wn.nextTick(p);
          }, (W) => {
            D.destroy(W), wn.nextTick(p, W);
          });
          else if (gr(S, true)) _++, Li(S, D, p, { end: v });
          else if (Cs(S) || Wr(S)) {
            let W = S.readable || S;
            _++, Li(W, D, p, { end: v });
          } else throw new Rs("AsyncIterable or Promise", "destination", S);
          S = D;
          let { destroy: K, cleanup: U } = Yd(S, false, true);
          h.push(K), B && o.push(U);
        }
      } else if (Kd(A)) {
        if (qi(S)) {
          _ += 2;
          let D = yv(S, A, p, { end: v });
          ks(A) && B && o.push(D);
        } else if (Wr(S) || Cs(S)) {
          let D = S.readable || S;
          _++, Li(D, A, p, { end: v });
        } else if (gr(S)) _++, Li(S, A, p, { end: v });
        else throw new Ds("val", ["Readable", "Iterable", "AsyncIterable", "ReadableStream", "TransformStream"], S);
        S = A;
      } else if (cv(A)) {
        if (qi(S)) _++, qs(Ls(S), A, p, { end: v });
        else if (Cs(S) || gr(S)) _++, qs(S, A, p, { end: v });
        else if (Wr(S)) _++, qs(S.readable, A, p, { end: v });
        else throw new Ds("val", ["Readable", "Iterable", "AsyncIterable", "ReadableStream", "TransformStream"], S);
        S = A;
      } else S = Qd.from(A);
    }
    return (i != null && i.aborted || s != null && s.aborted) && wn.nextTick(u), S;
  }
  function yv(t, e, r, { end: n }) {
    let i = false;
    if (e.on("close", () => {
      i || r(new sv());
    }), t.pipe(e, { end: false }), n) {
      let o = function() {
        i = true, e.end();
      };
      var s = o;
      fv(t) ? wn.nextTick(o) : t.once("end", o);
    } else r();
    return Di(t, { readable: true, writable: false }, (o) => {
      let u = t._readableState;
      o && o.code === "ERR_STREAM_PREMATURE_CLOSE" && u && u.ended && !u.errored && !u.errorEmitted ? t.once("end", r).once("error", r) : r(o);
    }), Di(e, { readable: false, writable: true }, r);
  }
  Xd.exports = { pipelineImpl: Jd, pipeline: gv };
});
var Fs = H((nk, ih) => {
  "use strict";
  x();
  T();
  P2();
  var { pipeline: bv } = Ui(), Fi = gt(), { destroyer: mv } = fr(), { isNodeStream: ji, isReadable: Zd, isWritable: eh, isWebStream: Us, isTransformStream: yr, isWritableStream: th, isReadableStream: rh } = dt(), { AbortError: _v, codes: { ERR_INVALID_ARG_VALUE: nh, ERR_MISSING_ARGS: wv } } = qe(), vv = It();
  ih.exports = function(...e) {
    if (e.length === 0) throw new wv("streams");
    if (e.length === 1) return Fi.from(e[0]);
    let r = [...e];
    if (typeof e[0] == "function" && (e[0] = Fi.from(e[0])), typeof e[e.length - 1] == "function") {
      let p = e.length - 1;
      e[p] = Fi.from(e[p]);
    }
    for (let p = 0; p < e.length; ++p) if (!(!ji(e[p]) && !Us(e[p]))) {
      if (p < e.length - 1 && !(Zd(e[p]) || rh(e[p]) || yr(e[p]))) throw new nh(`streams[${p}]`, r[p], "must be readable");
      if (p > 0 && !(eh(e[p]) || th(e[p]) || yr(e[p]))) throw new nh(`streams[${p}]`, r[p], "must be writable");
    }
    let n, i, s, o, u;
    function c(p) {
      let I2 = o;
      o = null, I2 ? I2(p) : p ? u.destroy(p) : !_ && !h && u.destroy();
    }
    let f = e[0], d = bv(e, c), h = !!(eh(f) || th(f) || yr(f)), _ = !!(Zd(d) || rh(d) || yr(d));
    if (u = new Fi({ writableObjectMode: !!(f != null && f.writableObjectMode), readableObjectMode: !!(d != null && d.readableObjectMode), writable: h, readable: _ }), h) {
      if (ji(f)) u._write = function(I2, S, b) {
        f.write(I2, S) ? b() : n = b;
      }, u._final = function(I2) {
        f.end(), i = I2;
      }, f.on("drain", function() {
        if (n) {
          let I2 = n;
          n = null, I2();
        }
      });
      else if (Us(f)) {
        let S = (yr(f) ? f.writable : f).getWriter();
        u._write = async function(b, m, w) {
          try {
            await S.ready, S.write(b).catch(() => {
            }), w();
          } catch (R) {
            w(R);
          }
        }, u._final = async function(b) {
          try {
            await S.ready, S.close().catch(() => {
            }), i = b;
          } catch (m) {
            b(m);
          }
        };
      }
      let p = yr(d) ? d.readable : d;
      vv(p, () => {
        if (i) {
          let I2 = i;
          i = null, I2();
        }
      });
    }
    if (_) {
      if (ji(d)) d.on("readable", function() {
        if (s) {
          let p = s;
          s = null, p();
        }
      }), d.on("end", function() {
        u.push(null);
      }), u._read = function() {
        for (; ; ) {
          let p = d.read();
          if (p === null) {
            s = u._read;
            return;
          }
          if (!u.push(p)) return;
        }
      };
      else if (Us(d)) {
        let I2 = (yr(d) ? d.readable : d).getReader();
        u._read = async function() {
          for (; ; ) try {
            let { value: S, done: b } = await I2.read();
            if (!u.push(S)) return;
            if (b) {
              u.push(null);
              return;
            }
          } catch {
            return;
          }
        };
      }
    }
    return u._destroy = function(p, I2) {
      !p && o !== null && (p = new _v()), s = null, n = null, i = null, o === null ? I2(p) : (o = I2, ji(d) && mv(d, p));
    }, u;
  };
});
var ph = H((hk, Ws) => {
  "use strict";
  x();
  T();
  P2();
  var Sv = globalThis.AbortController || kr().AbortController, { codes: { ERR_INVALID_ARG_VALUE: Ev, ERR_INVALID_ARG_TYPE: vn, ERR_MISSING_ARGS: Av, ERR_OUT_OF_RANGE: Iv }, AbortError: yt } = qe(), { validateAbortSignal: br, validateInteger: oh, validateObject: mr } = Mr(), xv = Ee().Symbol("kWeak"), Pv = Ee().Symbol("kResistStopPropagation"), { finished: Tv } = It(), Ov = Fs(), { addAbortSignalNoValidate: Rv } = fn(), { isWritable: kv, isNodeStream: Cv } = dt(), { deprecate: Mv } = $e(), { ArrayPrototypePush: Bv, Boolean: Nv, MathFloor: sh, Number: Lv, NumberIsNaN: qv, Promise: ah, PromiseReject: uh, PromiseResolve: Dv, PromisePrototypeThen: lh, Symbol: fh } = Ee(), $i = fh("kEmpty"), ch = fh("kEof");
  function Uv(t, e) {
    if (e != null && mr(e, "options"), e?.signal != null && br(e.signal, "options.signal"), Cv(t) && !kv(t)) throw new Ev("stream", t, "must be writable");
    let r = Ov(this, t);
    return e != null && e.signal && Rv(e.signal, r), r;
  }
  function Wi(t, e) {
    if (typeof t != "function") throw new vn("fn", ["Function", "AsyncFunction"], t);
    e != null && mr(e, "options"), e?.signal != null && br(e.signal, "options.signal");
    let r = 1;
    e?.concurrency != null && (r = sh(e.concurrency));
    let n = r - 1;
    return e?.highWaterMark != null && (n = sh(e.highWaterMark)), oh(r, "options.concurrency", 1), oh(n, "options.highWaterMark", 0), n += r, async function* () {
      let s = $e().AbortSignalAny([e?.signal].filter(Nv)), o = this, u = [], c = { signal: s }, f, d, h = false, _ = 0;
      function p() {
        h = true, I2();
      }
      function I2() {
        _ -= 1, S();
      }
      function S() {
        d && !h && _ < r && u.length < n && (d(), d = null);
      }
      async function b() {
        try {
          for await (let m of o) {
            if (h) return;
            if (s.aborted) throw new yt();
            try {
              if (m = t(m, c), m === $i) continue;
              m = Dv(m);
            } catch (w) {
              m = uh(w);
            }
            _ += 1, lh(m, I2, p), u.push(m), f && (f(), f = null), !h && (u.length >= n || _ >= r) && await new ah((w) => {
              d = w;
            });
          }
          u.push(ch);
        } catch (m) {
          let w = uh(m);
          lh(w, I2, p), u.push(w);
        } finally {
          h = true, f && (f(), f = null);
        }
      }
      b();
      try {
        for (; ; ) {
          for (; u.length > 0; ) {
            let m = await u[0];
            if (m === ch) return;
            if (s.aborted) throw new yt();
            m !== $i && (yield m), u.shift(), S();
          }
          await new ah((m) => {
            f = m;
          });
        }
      } finally {
        h = true, d && (d(), d = null);
      }
    }.call(this);
  }
  function Fv(t = void 0) {
    return t != null && mr(t, "options"), t?.signal != null && br(t.signal, "options.signal"), async function* () {
      let r = 0;
      for await (let i of this) {
        var n;
        if (t != null && (n = t.signal) !== null && n !== void 0 && n.aborted) throw new yt({ cause: t.signal.reason });
        yield [r++, i];
      }
    }.call(this);
  }
  async function dh(t, e = void 0) {
    for await (let r of $s.call(this, t, e)) return true;
    return false;
  }
  async function jv(t, e = void 0) {
    if (typeof t != "function") throw new vn("fn", ["Function", "AsyncFunction"], t);
    return !await dh.call(this, async (...r) => !await t(...r), e);
  }
  async function $v(t, e) {
    for await (let r of $s.call(this, t, e)) return r;
  }
  async function Wv(t, e) {
    if (typeof t != "function") throw new vn("fn", ["Function", "AsyncFunction"], t);
    async function r(n, i) {
      return await t(n, i), $i;
    }
    for await (let n of Wi.call(this, r, e)) ;
  }
  function $s(t, e) {
    if (typeof t != "function") throw new vn("fn", ["Function", "AsyncFunction"], t);
    async function r(n, i) {
      return await t(n, i) ? n : $i;
    }
    return Wi.call(this, r, e);
  }
  var js = class extends Av {
    constructor() {
      super("reduce"), this.message = "Reduce of an empty stream requires an initial value";
    }
  };
  async function Vv(t, e, r) {
    var n;
    if (typeof t != "function") throw new vn("reducer", ["Function", "AsyncFunction"], t);
    r != null && mr(r, "options"), r?.signal != null && br(r.signal, "options.signal");
    let i = arguments.length > 1;
    if (r != null && (n = r.signal) !== null && n !== void 0 && n.aborted) {
      let f = new yt(void 0, { cause: r.signal.reason });
      throw this.once("error", () => {
      }), await Tv(this.destroy(f)), f;
    }
    let s = new Sv(), o = s.signal;
    if (r != null && r.signal) {
      let f = { once: true, [xv]: this, [Pv]: true };
      r.signal.addEventListener("abort", () => s.abort(), f);
    }
    let u = false;
    try {
      for await (let f of this) {
        var c;
        if (u = true, r != null && (c = r.signal) !== null && c !== void 0 && c.aborted) throw new yt();
        i ? e = await t(e, f, { signal: o }) : (e = f, i = true);
      }
      if (!u && !i) throw new js();
    } finally {
      s.abort();
    }
    return e;
  }
  async function Hv(t) {
    t != null && mr(t, "options"), t?.signal != null && br(t.signal, "options.signal");
    let e = [];
    for await (let n of this) {
      var r;
      if (t != null && (r = t.signal) !== null && r !== void 0 && r.aborted) throw new yt(void 0, { cause: t.signal.reason });
      Bv(e, n);
    }
    return e;
  }
  function zv(t, e) {
    let r = Wi.call(this, t, e);
    return async function* () {
      for await (let i of r) yield* i;
    }.call(this);
  }
  function hh(t) {
    if (t = Lv(t), qv(t)) return 0;
    if (t < 0) throw new Iv("number", ">= 0", t);
    return t;
  }
  function Gv(t, e = void 0) {
    return e != null && mr(e, "options"), e?.signal != null && br(e.signal, "options.signal"), t = hh(t), async function* () {
      var n;
      if (e != null && (n = e.signal) !== null && n !== void 0 && n.aborted) throw new yt();
      for await (let s of this) {
        var i;
        if (e != null && (i = e.signal) !== null && i !== void 0 && i.aborted) throw new yt();
        t-- <= 0 && (yield s);
      }
    }.call(this);
  }
  function Qv(t, e = void 0) {
    return e != null && mr(e, "options"), e?.signal != null && br(e.signal, "options.signal"), t = hh(t), async function* () {
      var n;
      if (e != null && (n = e.signal) !== null && n !== void 0 && n.aborted) throw new yt();
      for await (let s of this) {
        var i;
        if (e != null && (i = e.signal) !== null && i !== void 0 && i.aborted) throw new yt();
        if (t-- > 0 && (yield s), t <= 0) return;
      }
    }.call(this);
  }
  Ws.exports.streamReturningOperators = { asIndexedPairs: Mv(Fv, "readable.asIndexedPairs will be removed in a future version."), drop: Gv, filter: $s, flatMap: zv, map: Wi, take: Qv, compose: Uv };
  Ws.exports.promiseReturningOperators = { every: jv, forEach: Wv, reduce: Vv, toArray: Hv, some: dh, find: $v };
});
var Vs = H((Ek, gh) => {
  "use strict";
  x();
  T();
  P2();
  var { ArrayPrototypePop: Kv, Promise: Yv } = Ee(), { isIterable: Jv, isNodeStream: Xv, isWebStream: Zv } = dt(), { pipelineImpl: e0 } = Ui(), { finished: t0 } = It();
  Hs();
  function r0(...t) {
    return new Yv((e, r) => {
      let n, i, s = t[t.length - 1];
      if (s && typeof s == "object" && !Xv(s) && !Jv(s) && !Zv(s)) {
        let o = Kv(t);
        n = o.signal, i = o.end;
      }
      e0(t, (o, u) => {
        o ? r(o) : e(u);
      }, { signal: n, end: i });
    });
  }
  gh.exports = { finished: t0, pipeline: r0 };
});
var Hs = H((Mk, Ah) => {
  "use strict";
  x();
  T();
  P2();
  var { Buffer: n0 } = (Re(), ge(Be)), { ObjectDefineProperty: Tt, ObjectKeys: mh, ReflectApply: _h } = Ee(), { promisify: { custom: wh } } = $e(), { streamReturningOperators: yh, promiseReturningOperators: bh } = ph(), { codes: { ERR_ILLEGAL_CONSTRUCTOR: vh } } = qe(), i0 = Fs(), { setDefaultHighWaterMark: o0, getDefaultHighWaterMark: s0 } = dn(), { pipeline: Sh } = Ui(), { destroyer: a0 } = fr(), Eh = It(), zs = Vs(), Sn = dt(), Se = Ah.exports = Si().Stream;
  Se.isDestroyed = Sn.isDestroyed;
  Se.isDisturbed = Sn.isDisturbed;
  Se.isErrored = Sn.isErrored;
  Se.isReadable = Sn.isReadable;
  Se.isWritable = Sn.isWritable;
  Se.Readable = gn();
  for (let t of mh(yh)) {
    let r = function(...n) {
      if (new.target) throw vh();
      return Se.Readable.from(_h(e, this, n));
    }, e = yh[t];
    Tt(r, "name", { __proto__: null, value: e.name }), Tt(r, "length", { __proto__: null, value: e.length }), Tt(Se.Readable.prototype, t, { __proto__: null, value: r, enumerable: false, configurable: true, writable: true });
  }
  for (let t of mh(bh)) {
    let r = function(...n) {
      if (new.target) throw vh();
      return _h(e, this, n);
    }, e = bh[t];
    Tt(r, "name", { __proto__: null, value: e.name }), Tt(r, "length", { __proto__: null, value: e.length }), Tt(Se.Readable.prototype, t, { __proto__: null, value: r, enumerable: false, configurable: true, writable: true });
  }
  Se.Writable = Ni();
  Se.Duplex = gt();
  Se.Transform = Ps();
  Se.PassThrough = Os();
  Se.pipeline = Sh;
  var { addAbortSignal: u0 } = fn();
  Se.addAbortSignal = u0;
  Se.finished = Eh;
  Se.destroy = a0;
  Se.compose = i0;
  Se.setDefaultHighWaterMark = o0;
  Se.getDefaultHighWaterMark = s0;
  Tt(Se, "promises", { __proto__: null, configurable: true, enumerable: true, get() {
    return zs;
  } });
  Tt(Sh, wh, { __proto__: null, enumerable: true, get() {
    return zs.pipeline;
  } });
  Tt(Eh, wh, { __proto__: null, enumerable: true, get() {
    return zs.finished;
  } });
  Se.Stream = Se;
  Se._isUint8Array = function(e) {
    return e instanceof Uint8Array;
  };
  Se._uint8ArrayToBuffer = function(e) {
    return n0.from(e.buffer, e.byteOffset, e.byteLength);
  };
});
var Qt = H((Wk, Pe) => {
  "use strict";
  x();
  T();
  P2();
  var Ce = Hs(), l0 = Vs(), c0 = Ce.Readable.destroy;
  Pe.exports = Ce.Readable;
  Pe.exports._uint8ArrayToBuffer = Ce._uint8ArrayToBuffer;
  Pe.exports._isUint8Array = Ce._isUint8Array;
  Pe.exports.isDisturbed = Ce.isDisturbed;
  Pe.exports.isErrored = Ce.isErrored;
  Pe.exports.isReadable = Ce.isReadable;
  Pe.exports.Readable = Ce.Readable;
  Pe.exports.Writable = Ce.Writable;
  Pe.exports.Duplex = Ce.Duplex;
  Pe.exports.Transform = Ce.Transform;
  Pe.exports.PassThrough = Ce.PassThrough;
  Pe.exports.addAbortSignal = Ce.addAbortSignal;
  Pe.exports.finished = Ce.finished;
  Pe.exports.destroy = Ce.destroy;
  Pe.exports.destroy = c0;
  Pe.exports.pipeline = Ce.pipeline;
  Pe.exports.compose = Ce.compose;
  Object.defineProperty(Ce, "promises", { configurable: true, enumerable: true, get() {
    return l0;
  } });
  Pe.exports.Stream = Ce.Stream;
  Pe.exports.default = Pe.exports;
});
var Ih = H((Zk, Gs) => {
  x();
  T();
  P2();
  typeof Object.create == "function" ? Gs.exports = function(e, r) {
    r && (e.super_ = r, e.prototype = Object.create(r.prototype, { constructor: { value: e, enumerable: false, writable: true, configurable: true } }));
  } : Gs.exports = function(e, r) {
    if (r) {
      e.super_ = r;
      var n = function() {
      };
      n.prototype = r.prototype, e.prototype = new n(), e.prototype.constructor = e;
    }
  };
});
var Th = H((lC, Ph) => {
  "use strict";
  x();
  T();
  P2();
  var { Buffer: at } = (Re(), ge(Be)), xh = /* @__PURE__ */ Symbol.for("BufferList");
  function _e(t) {
    if (!(this instanceof _e)) return new _e(t);
    _e._init.call(this, t);
  }
  _e._init = function(e) {
    Object.defineProperty(this, xh, { value: true }), this._bufs = [], this.length = 0, e && this.append(e);
  };
  _e.prototype._new = function(e) {
    return new _e(e);
  };
  _e.prototype._offset = function(e) {
    if (e === 0) return [0, 0];
    let r = 0;
    for (let n = 0; n < this._bufs.length; n++) {
      let i = r + this._bufs[n].length;
      if (e < i || n === this._bufs.length - 1) return [n, e - r];
      r = i;
    }
  };
  _e.prototype._reverseOffset = function(t) {
    let e = t[0], r = t[1];
    for (let n = 0; n < e; n++) r += this._bufs[n].length;
    return r;
  };
  _e.prototype.getBuffers = function() {
    return this._bufs;
  };
  _e.prototype.get = function(e) {
    if (e > this.length || e < 0) return;
    let r = this._offset(e);
    return this._bufs[r[0]][r[1]];
  };
  _e.prototype.slice = function(e, r) {
    return typeof e == "number" && e < 0 && (e += this.length), typeof r == "number" && r < 0 && (r += this.length), this.copy(null, 0, e, r);
  };
  _e.prototype.copy = function(e, r, n, i) {
    if ((typeof n != "number" || n < 0) && (n = 0), (typeof i != "number" || i > this.length) && (i = this.length), n >= this.length || i <= 0) return e || at.alloc(0);
    let s = !!e, o = this._offset(n), u = i - n, c = u, f = s && r || 0, d = o[1];
    if (n === 0 && i === this.length) {
      if (!s) return this._bufs.length === 1 ? this._bufs[0] : at.concat(this._bufs, this.length);
      for (let h = 0; h < this._bufs.length; h++) this._bufs[h].copy(e, f), f += this._bufs[h].length;
      return e;
    }
    if (c <= this._bufs[o[0]].length - d) return s ? this._bufs[o[0]].copy(e, r, d, d + c) : this._bufs[o[0]].slice(d, d + c);
    s || (e = at.allocUnsafe(u));
    for (let h = o[0]; h < this._bufs.length; h++) {
      let _ = this._bufs[h].length - d;
      if (c > _) this._bufs[h].copy(e, f, d), f += _;
      else {
        this._bufs[h].copy(e, f, d, d + c), f += _;
        break;
      }
      c -= _, d && (d = 0);
    }
    return e.length > f ? e.slice(0, f) : e;
  };
  _e.prototype.shallowSlice = function(e, r) {
    if (e = e || 0, r = typeof r != "number" ? this.length : r, e < 0 && (e += this.length), r < 0 && (r += this.length), e === r) return this._new();
    let n = this._offset(e), i = this._offset(r), s = this._bufs.slice(n[0], i[0] + 1);
    return i[1] === 0 ? s.pop() : s[s.length - 1] = s[s.length - 1].slice(0, i[1]), n[1] !== 0 && (s[0] = s[0].slice(n[1])), this._new(s);
  };
  _e.prototype.toString = function(e, r, n) {
    return this.slice(r, n).toString(e);
  };
  _e.prototype.consume = function(e) {
    if (e = Math.trunc(e), Number.isNaN(e) || e <= 0) return this;
    for (; this._bufs.length; ) if (e >= this._bufs[0].length) e -= this._bufs[0].length, this.length -= this._bufs[0].length, this._bufs.shift();
    else {
      this._bufs[0] = this._bufs[0].slice(e), this.length -= e;
      break;
    }
    return this;
  };
  _e.prototype.duplicate = function() {
    let e = this._new();
    for (let r = 0; r < this._bufs.length; r++) e.append(this._bufs[r]);
    return e;
  };
  _e.prototype.append = function(e) {
    return this._attach(e, _e.prototype._appendBuffer);
  };
  _e.prototype.prepend = function(e) {
    return this._attach(e, _e.prototype._prependBuffer, true);
  };
  _e.prototype._attach = function(e, r, n) {
    if (e == null) return this;
    if (e.buffer) r.call(this, at.from(e.buffer, e.byteOffset, e.byteLength));
    else if (Array.isArray(e)) {
      let [i, s] = n ? [e.length - 1, -1] : [0, 1];
      for (let o = i; o >= 0 && o < e.length; o += s) this._attach(e[o], r, n);
    } else if (this._isBufferList(e)) {
      let [i, s] = n ? [e._bufs.length - 1, -1] : [0, 1];
      for (let o = i; o >= 0 && o < e._bufs.length; o += s) this._attach(e._bufs[o], r, n);
    } else typeof e == "number" && (e = e.toString()), r.call(this, at.from(e));
    return this;
  };
  _e.prototype._appendBuffer = function(e) {
    this._bufs.push(e), this.length += e.length;
  };
  _e.prototype._prependBuffer = function(e) {
    this._bufs.unshift(e), this.length += e.length;
  };
  _e.prototype.indexOf = function(t, e, r) {
    if (r === void 0 && typeof e == "string" && (r = e, e = void 0), typeof t == "function" || Array.isArray(t)) throw new TypeError('The "value" argument must be one of type string, Buffer, BufferList, or Uint8Array.');
    if (typeof t == "number" ? t = at.from([t]) : typeof t == "string" ? t = at.from(t, r) : this._isBufferList(t) ? t = t.slice() : Array.isArray(t.buffer) ? t = at.from(t.buffer, t.byteOffset, t.byteLength) : at.isBuffer(t) || (t = at.from(t)), e = Number(e || 0), isNaN(e) && (e = 0), e < 0 && (e = this.length + e), e < 0 && (e = 0), t.length === 0) return e > this.length ? this.length : e;
    let n = this._offset(e), i = n[0], s = n[1];
    for (; i < this._bufs.length; i++) {
      let o = this._bufs[i];
      for (; s < o.length; ) if (o.length - s >= t.length) {
        let c = o.indexOf(t, s);
        if (c !== -1) return this._reverseOffset([i, c]);
        s = o.length - t.length + 1;
      } else {
        let c = this._reverseOffset([i, s]);
        if (this._match(c, t)) return c;
        s++;
      }
      s = 0;
    }
    return -1;
  };
  _e.prototype._match = function(t, e) {
    if (this.length - t < e.length) return false;
    for (let r = 0; r < e.length; r++) if (this.get(t + r) !== e[r]) return false;
    return true;
  };
  (function() {
    let t = { readDoubleBE: 8, readDoubleLE: 8, readFloatBE: 4, readFloatLE: 4, readBigInt64BE: 8, readBigInt64LE: 8, readBigUInt64BE: 8, readBigUInt64LE: 8, readInt32BE: 4, readInt32LE: 4, readUInt32BE: 4, readUInt32LE: 4, readInt16BE: 2, readInt16LE: 2, readUInt16BE: 2, readUInt16LE: 2, readInt8: 1, readUInt8: 1, readIntBE: null, readIntLE: null, readUIntBE: null, readUIntLE: null };
    for (let e in t) (function(r) {
      t[r] === null ? _e.prototype[r] = function(n, i) {
        return this.slice(n, n + i)[r](0, i);
      } : _e.prototype[r] = function(n = 0) {
        return this.slice(n, n + t[r])[r](0);
      };
    })(e);
  })();
  _e.prototype._isBufferList = function(e) {
    return e instanceof _e || _e.isBufferList(e);
  };
  _e.isBufferList = function(e) {
    return e != null && e[xh];
  };
  Ph.exports = _e;
});
var Oh = H((_C, Vi) => {
  "use strict";
  x();
  T();
  P2();
  var Qs = Qt().Duplex, f0 = Ih(), En = Th();
  function Ue(t) {
    if (!(this instanceof Ue)) return new Ue(t);
    if (typeof t == "function") {
      this._callback = t;
      let e = function(n) {
        this._callback && (this._callback(n), this._callback = null);
      }.bind(this);
      this.on("pipe", function(n) {
        n.on("error", e);
      }), this.on("unpipe", function(n) {
        n.removeListener("error", e);
      }), t = null;
    }
    En._init.call(this, t), Qs.call(this);
  }
  f0(Ue, Qs);
  Object.assign(Ue.prototype, En.prototype);
  Ue.prototype._new = function(e) {
    return new Ue(e);
  };
  Ue.prototype._write = function(e, r, n) {
    this._appendBuffer(e), typeof n == "function" && n();
  };
  Ue.prototype._read = function(e) {
    if (!this.length) return this.push(null);
    e = Math.min(e, this.length), this.push(this.slice(0, e)), this.consume(e);
  };
  Ue.prototype.end = function(e) {
    Qs.prototype.end.call(this, e), this._callback && (this._callback(null, this.slice()), this._callback = null);
  };
  Ue.prototype._destroy = function(e, r) {
    this._bufs.length = 0, this.length = 0, r(e);
  };
  Ue.prototype._isBufferList = function(e) {
    return e instanceof Ue || e instanceof En || Ue.isBufferList(e);
  };
  Ue.isBufferList = En.isBufferList;
  Vi.exports = Ue;
  Vi.exports.BufferListStream = Ue;
  Vi.exports.BufferList = En;
});
var kh = H((OC, Rh) => {
  x();
  T();
  P2();
  var Ks = class {
    constructor() {
      this.cmd = null, this.retain = false, this.qos = 0, this.dup = false, this.length = -1, this.topic = null, this.payload = null;
    }
  };
  Rh.exports = Ks;
});
var Ys = H((UC, Ch) => {
  x();
  T();
  P2();
  var Q = Ch.exports, { Buffer: He } = (Re(), ge(Be));
  Q.types = { 0: "reserved", 1: "connect", 2: "connack", 3: "publish", 4: "puback", 5: "pubrec", 6: "pubrel", 7: "pubcomp", 8: "subscribe", 9: "suback", 10: "unsubscribe", 11: "unsuback", 12: "pingreq", 13: "pingresp", 14: "disconnect", 15: "auth" };
  Q.requiredHeaderFlags = { 1: 0, 2: 0, 4: 0, 5: 0, 6: 2, 7: 0, 8: 2, 9: 0, 10: 2, 11: 0, 12: 0, 13: 0, 14: 0, 15: 0 };
  Q.requiredHeaderFlagsErrors = {};
  for (let t in Q.requiredHeaderFlags) {
    let e = Q.requiredHeaderFlags[t];
    Q.requiredHeaderFlagsErrors[t] = "Invalid header flag bits, must be 0x" + e.toString(16) + " for " + Q.types[t] + " packet";
  }
  Q.codes = {};
  for (let t in Q.types) {
    let e = Q.types[t];
    Q.codes[e] = t;
  }
  Q.CMD_SHIFT = 4;
  Q.CMD_MASK = 240;
  Q.DUP_MASK = 8;
  Q.QOS_MASK = 3;
  Q.QOS_SHIFT = 1;
  Q.RETAIN_MASK = 1;
  Q.VARBYTEINT_MASK = 127;
  Q.VARBYTEINT_FIN_MASK = 128;
  Q.VARBYTEINT_MAX = 268435455;
  Q.SESSIONPRESENT_MASK = 1;
  Q.SESSIONPRESENT_HEADER = He.from([Q.SESSIONPRESENT_MASK]);
  Q.CONNACK_HEADER = He.from([Q.codes.connack << Q.CMD_SHIFT]);
  Q.USERNAME_MASK = 128;
  Q.PASSWORD_MASK = 64;
  Q.WILL_RETAIN_MASK = 32;
  Q.WILL_QOS_MASK = 24;
  Q.WILL_QOS_SHIFT = 3;
  Q.WILL_FLAG_MASK = 4;
  Q.CLEAN_SESSION_MASK = 2;
  Q.CONNECT_HEADER = He.from([Q.codes.connect << Q.CMD_SHIFT]);
  Q.properties = { sessionExpiryInterval: 17, willDelayInterval: 24, receiveMaximum: 33, maximumPacketSize: 39, topicAliasMaximum: 34, requestResponseInformation: 25, requestProblemInformation: 23, userProperties: 38, authenticationMethod: 21, authenticationData: 22, payloadFormatIndicator: 1, messageExpiryInterval: 2, contentType: 3, responseTopic: 8, correlationData: 9, maximumQoS: 36, retainAvailable: 37, assignedClientIdentifier: 18, reasonString: 31, wildcardSubscriptionAvailable: 40, subscriptionIdentifiersAvailable: 41, sharedSubscriptionAvailable: 42, serverKeepAlive: 19, responseInformation: 26, serverReference: 28, topicAlias: 35, subscriptionIdentifier: 11 };
  Q.propertiesCodes = {};
  for (let t in Q.properties) {
    let e = Q.properties[t];
    Q.propertiesCodes[e] = t;
  }
  Q.propertiesTypes = { sessionExpiryInterval: "int32", willDelayInterval: "int32", receiveMaximum: "int16", maximumPacketSize: "int32", topicAliasMaximum: "int16", requestResponseInformation: "byte", requestProblemInformation: "byte", userProperties: "pair", authenticationMethod: "string", authenticationData: "binary", payloadFormatIndicator: "byte", messageExpiryInterval: "int32", contentType: "string", responseTopic: "string", correlationData: "binary", maximumQoS: "int8", retainAvailable: "byte", assignedClientIdentifier: "string", reasonString: "string", wildcardSubscriptionAvailable: "byte", subscriptionIdentifiersAvailable: "byte", sharedSubscriptionAvailable: "byte", serverKeepAlive: "int16", responseInformation: "string", serverReference: "string", topicAlias: "int16", subscriptionIdentifier: "var" };
  function Kt(t) {
    return [0, 1, 2].map((e) => [0, 1].map((r) => [0, 1].map((n) => {
      let i = He.alloc(1);
      return i.writeUInt8(Q.codes[t] << Q.CMD_SHIFT | (r ? Q.DUP_MASK : 0) | e << Q.QOS_SHIFT | n, 0, true), i;
    })));
  }
  Q.PUBLISH_HEADER = Kt("publish");
  Q.SUBSCRIBE_HEADER = Kt("subscribe");
  Q.SUBSCRIBE_OPTIONS_QOS_MASK = 3;
  Q.SUBSCRIBE_OPTIONS_NL_MASK = 1;
  Q.SUBSCRIBE_OPTIONS_NL_SHIFT = 2;
  Q.SUBSCRIBE_OPTIONS_RAP_MASK = 1;
  Q.SUBSCRIBE_OPTIONS_RAP_SHIFT = 3;
  Q.SUBSCRIBE_OPTIONS_RH_MASK = 3;
  Q.SUBSCRIBE_OPTIONS_RH_SHIFT = 4;
  Q.SUBSCRIBE_OPTIONS_RH = [0, 16, 32];
  Q.SUBSCRIBE_OPTIONS_NL = 4;
  Q.SUBSCRIBE_OPTIONS_RAP = 8;
  Q.SUBSCRIBE_OPTIONS_QOS = [0, 1, 2];
  Q.UNSUBSCRIBE_HEADER = Kt("unsubscribe");
  Q.ACKS = { unsuback: Kt("unsuback"), puback: Kt("puback"), pubcomp: Kt("pubcomp"), pubrel: Kt("pubrel"), pubrec: Kt("pubrec") };
  Q.SUBACK_HEADER = He.from([Q.codes.suback << Q.CMD_SHIFT]);
  Q.VERSION3 = He.from([3]);
  Q.VERSION4 = He.from([4]);
  Q.VERSION5 = He.from([5]);
  Q.VERSION131 = He.from([131]);
  Q.VERSION132 = He.from([132]);
  Q.QOS = [0, 1, 2].map((t) => He.from([t]));
  Q.EMPTY = { pingreq: He.from([Q.codes.pingreq << 4, 0]), pingresp: He.from([Q.codes.pingresp << 4, 0]), disconnect: He.from([Q.codes.disconnect << 4, 0]) };
  Q.MQTT5_PUBACK_PUBREC_CODES = { 0: "Success", 16: "No matching subscribers", 128: "Unspecified error", 131: "Implementation specific error", 135: "Not authorized", 144: "Topic Name invalid", 145: "Packet identifier in use", 151: "Quota exceeded", 153: "Payload format invalid" };
  Q.MQTT5_PUBREL_PUBCOMP_CODES = { 0: "Success", 146: "Packet Identifier not found" };
  Q.MQTT5_SUBACK_CODES = { 0: "Granted QoS 0", 1: "Granted QoS 1", 2: "Granted QoS 2", 128: "Unspecified error", 131: "Implementation specific error", 135: "Not authorized", 143: "Topic Filter invalid", 145: "Packet Identifier in use", 151: "Quota exceeded", 158: "Shared Subscriptions not supported", 161: "Subscription Identifiers not supported", 162: "Wildcard Subscriptions not supported" };
  Q.MQTT5_UNSUBACK_CODES = { 0: "Success", 17: "No subscription existed", 128: "Unspecified error", 131: "Implementation specific error", 135: "Not authorized", 143: "Topic Filter invalid", 145: "Packet Identifier in use" };
  Q.MQTT5_DISCONNECT_CODES = { 0: "Normal disconnection", 4: "Disconnect with Will Message", 128: "Unspecified error", 129: "Malformed Packet", 130: "Protocol Error", 131: "Implementation specific error", 135: "Not authorized", 137: "Server busy", 139: "Server shutting down", 141: "Keep Alive timeout", 142: "Session taken over", 143: "Topic Filter invalid", 144: "Topic Name invalid", 147: "Receive Maximum exceeded", 148: "Topic Alias invalid", 149: "Packet too large", 150: "Message rate too high", 151: "Quota exceeded", 152: "Administrative action", 153: "Payload format invalid", 154: "Retain not supported", 155: "QoS not supported", 156: "Use another server", 157: "Server moved", 158: "Shared Subscriptions not supported", 159: "Connection rate exceeded", 160: "Maximum connect time", 161: "Subscription Identifiers not supported", 162: "Wildcard Subscriptions not supported" };
  Q.MQTT5_AUTH_CODES = { 0: "Success", 24: "Continue authentication", 25: "Re-authenticate" };
});
var Bh = H((KC, Mh) => {
  x();
  T();
  P2();
  var Vr = 1e3, Hr = Vr * 60, zr = Hr * 60, _r = zr * 24, d0 = _r * 7, h0 = _r * 365.25;
  Mh.exports = function(t, e) {
    e = e || {};
    var r = typeof t;
    if (r === "string" && t.length > 0) return p0(t);
    if (r === "number" && isFinite(t)) return e.long ? y0(t) : g0(t);
    throw new Error("val is not a non-empty string or a valid number. val=" + JSON.stringify(t));
  };
  function p0(t) {
    if (t = String(t), !(t.length > 100)) {
      var e = /^(-?(?:\d+)?\.?\d+) *(milliseconds?|msecs?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)?$/i.exec(t);
      if (e) {
        var r = parseFloat(e[1]), n = (e[2] || "ms").toLowerCase();
        switch (n) {
          case "years":
          case "year":
          case "yrs":
          case "yr":
          case "y":
            return r * h0;
          case "weeks":
          case "week":
          case "w":
            return r * d0;
          case "days":
          case "day":
          case "d":
            return r * _r;
          case "hours":
          case "hour":
          case "hrs":
          case "hr":
          case "h":
            return r * zr;
          case "minutes":
          case "minute":
          case "mins":
          case "min":
          case "m":
            return r * Hr;
          case "seconds":
          case "second":
          case "secs":
          case "sec":
          case "s":
            return r * Vr;
          case "milliseconds":
          case "millisecond":
          case "msecs":
          case "msec":
          case "ms":
            return r;
          default:
            return;
        }
      }
    }
  }
  function g0(t) {
    var e = Math.abs(t);
    return e >= _r ? Math.round(t / _r) + "d" : e >= zr ? Math.round(t / zr) + "h" : e >= Hr ? Math.round(t / Hr) + "m" : e >= Vr ? Math.round(t / Vr) + "s" : t + "ms";
  }
  function y0(t) {
    var e = Math.abs(t);
    return e >= _r ? Hi(t, e, _r, "day") : e >= zr ? Hi(t, e, zr, "hour") : e >= Hr ? Hi(t, e, Hr, "minute") : e >= Vr ? Hi(t, e, Vr, "second") : t + " ms";
  }
  function Hi(t, e, r, n) {
    var i = e >= r * 1.5;
    return Math.round(t / r) + " " + n + (i ? "s" : "");
  }
});
var Lh = H((oM, Nh) => {
  x();
  T();
  P2();
  function b0(t) {
    r.debug = r, r.default = r, r.coerce = c, r.disable = o, r.enable = i, r.enabled = u, r.humanize = Bh(), r.destroy = f, Object.keys(t).forEach((d) => {
      r[d] = t[d];
    }), r.names = [], r.skips = [], r.formatters = {};
    function e(d) {
      let h = 0;
      for (let _ = 0; _ < d.length; _++) h = (h << 5) - h + d.charCodeAt(_), h |= 0;
      return r.colors[Math.abs(h) % r.colors.length];
    }
    r.selectColor = e;
    function r(d) {
      let h, _ = null, p, I2;
      function S(...b) {
        if (!S.enabled) return;
        let m = S, w = Number(/* @__PURE__ */ new Date()), R = w - (h || w);
        m.diff = R, m.prev = h, m.curr = w, h = w, b[0] = r.coerce(b[0]), typeof b[0] != "string" && b.unshift("%O");
        let A = 0;
        b[0] = b[0].replace(/%([a-zA-Z%])/g, (O, v) => {
          if (O === "%%") return "%";
          A++;
          let B = r.formatters[v];
          if (typeof B == "function") {
            let D = b[A];
            O = B.call(m, D), b.splice(A, 1), A--;
          }
          return O;
        }), r.formatArgs.call(m, b), (m.log || r.log).apply(m, b);
      }
      return S.namespace = d, S.useColors = r.useColors(), S.color = r.selectColor(d), S.extend = n, S.destroy = r.destroy, Object.defineProperty(S, "enabled", { enumerable: true, configurable: false, get: () => _ !== null ? _ : (p !== r.namespaces && (p = r.namespaces, I2 = r.enabled(d)), I2), set: (b) => {
        _ = b;
      } }), typeof r.init == "function" && r.init(S), S;
    }
    function n(d, h) {
      let _ = r(this.namespace + (typeof h > "u" ? ":" : h) + d);
      return _.log = this.log, _;
    }
    function i(d) {
      r.save(d), r.namespaces = d, r.names = [], r.skips = [];
      let h = (typeof d == "string" ? d : "").trim().replace(/\s+/g, ",").split(",").filter(Boolean);
      for (let _ of h) _[0] === "-" ? r.skips.push(_.slice(1)) : r.names.push(_);
    }
    function s(d, h) {
      let _ = 0, p = 0, I2 = -1, S = 0;
      for (; _ < d.length; ) if (p < h.length && (h[p] === d[_] || h[p] === "*")) h[p] === "*" ? (I2 = p, S = _, p++) : (_++, p++);
      else if (I2 !== -1) p = I2 + 1, S++, _ = S;
      else return false;
      for (; p < h.length && h[p] === "*"; ) p++;
      return p === h.length;
    }
    function o() {
      let d = [...r.names, ...r.skips.map((h) => "-" + h)].join(",");
      return r.enable(""), d;
    }
    function u(d) {
      for (let h of r.skips) if (s(d, h)) return false;
      for (let h of r.names) if (s(d, h)) return true;
      return false;
    }
    function c(d) {
      return d instanceof Error ? d.stack || d.message : d;
    }
    function f() {
      console.warn("Instance method `debug.destroy()` is deprecated and no longer does anything. It will be removed in the next major version of `debug`.");
    }
    return r.enable(r.load()), r;
  }
  Nh.exports = b0;
});
var Yt = H((ze, zi) => {
  x();
  T();
  P2();
  ze.formatArgs = _0;
  ze.save = w0;
  ze.load = v0;
  ze.useColors = m0;
  ze.storage = S0();
  ze.destroy = /* @__PURE__ */ (() => {
    let t = false;
    return () => {
      t || (t = true, console.warn("Instance method `debug.destroy()` is deprecated and no longer does anything. It will be removed in the next major version of `debug`."));
    };
  })();
  ze.colors = ["#0000CC", "#0000FF", "#0033CC", "#0033FF", "#0066CC", "#0066FF", "#0099CC", "#0099FF", "#00CC00", "#00CC33", "#00CC66", "#00CC99", "#00CCCC", "#00CCFF", "#3300CC", "#3300FF", "#3333CC", "#3333FF", "#3366CC", "#3366FF", "#3399CC", "#3399FF", "#33CC00", "#33CC33", "#33CC66", "#33CC99", "#33CCCC", "#33CCFF", "#6600CC", "#6600FF", "#6633CC", "#6633FF", "#66CC00", "#66CC33", "#9900CC", "#9900FF", "#9933CC", "#9933FF", "#99CC00", "#99CC33", "#CC0000", "#CC0033", "#CC0066", "#CC0099", "#CC00CC", "#CC00FF", "#CC3300", "#CC3333", "#CC3366", "#CC3399", "#CC33CC", "#CC33FF", "#CC6600", "#CC6633", "#CC9900", "#CC9933", "#CCCC00", "#CCCC33", "#FF0000", "#FF0033", "#FF0066", "#FF0099", "#FF00CC", "#FF00FF", "#FF3300", "#FF3333", "#FF3366", "#FF3399", "#FF33CC", "#FF33FF", "#FF6600", "#FF6633", "#FF9900", "#FF9933", "#FFCC00", "#FFCC33"];
  function m0() {
    if (typeof window < "u" && window.process && (window.process.type === "renderer" || window.process.__nwjs)) return true;
    if (typeof navigator < "u" && navigator.userAgent && navigator.userAgent.toLowerCase().match(/(edge|trident)\/(\d+)/)) return false;
    let t;
    return typeof document < "u" && document.documentElement && document.documentElement.style && document.documentElement.style.WebkitAppearance || typeof window < "u" && window.console && (window.console.firebug || window.console.exception && window.console.table) || typeof navigator < "u" && navigator.userAgent && (t = navigator.userAgent.toLowerCase().match(/firefox\/(\d+)/)) && parseInt(t[1], 10) >= 31 || typeof navigator < "u" && navigator.userAgent && navigator.userAgent.toLowerCase().match(/applewebkit\/(\d+)/);
  }
  function _0(t) {
    if (t[0] = (this.useColors ? "%c" : "") + this.namespace + (this.useColors ? " %c" : " ") + t[0] + (this.useColors ? "%c " : " ") + "+" + zi.exports.humanize(this.diff), !this.useColors) return;
    let e = "color: " + this.color;
    t.splice(1, 0, e, "color: inherit");
    let r = 0, n = 0;
    t[0].replace(/%[a-zA-Z%]/g, (i) => {
      i !== "%%" && (r++, i === "%c" && (n = r));
    }), t.splice(n, 0, e);
  }
  ze.log = console.debug || console.log || (() => {
  });
  function w0(t) {
    try {
      t ? ze.storage.setItem("debug", t) : ze.storage.removeItem("debug");
    } catch {
    }
  }
  function v0() {
    let t;
    try {
      t = ze.storage.getItem("debug") || ze.storage.getItem("DEBUG");
    } catch {
    }
    return !t && typeof L2 < "u" && "env" in L2 && (t = L2.env.DEBUG), t;
  }
  function S0() {
    try {
      return localStorage;
    } catch {
    }
  }
  zi.exports = Lh()(ze);
  var { formatters: E0 } = zi.exports;
  E0.j = function(t) {
    try {
      return JSON.stringify(t);
    } catch (e) {
      return "[UnexpectedJSONParseError]: " + e.message;
    }
  };
});
var Uh = H((AM, Dh) => {
  x();
  T();
  P2();
  var A0 = Oh(), { EventEmitter: I0 } = (Vt(), ge(Wt)), qh = kh(), pe = Ys(), ae = Yt()("mqtt-packet:parser"), Js = class t extends I0 {
    constructor() {
      super(), this.parser = this.constructor.parser;
    }
    static parser(e) {
      return this instanceof t ? (this.settings = e || {}, this._states = ["_parseHeader", "_parseLength", "_parsePayload", "_newPacket"], this._resetState(), this) : new t().parser(e);
    }
    _resetState() {
      ae("_resetState: resetting packet, error, _list, and _stateCounter"), this.packet = new qh(), this.error = null, this._list = A0(), this._stateCounter = 0;
    }
    parse(e) {
      for (this.error && this._resetState(), this._list.append(e), ae("parse: current state: %s", this._states[this._stateCounter]); (this.packet.length !== -1 || this._list.length > 0) && this[this._states[this._stateCounter]]() && !this.error; ) this._stateCounter++, ae("parse: state complete. _stateCounter is now: %d", this._stateCounter), ae("parse: packet.length: %d, buffer list length: %d", this.packet.length, this._list.length), this._stateCounter >= this._states.length && (this._stateCounter = 0);
      return ae("parse: exited while loop. packet: %d, buffer list length: %d", this.packet.length, this._list.length), this._list.length;
    }
    _parseHeader() {
      let e = this._list.readUInt8(0), r = e >> pe.CMD_SHIFT;
      this.packet.cmd = pe.types[r];
      let n = e & 15, i = pe.requiredHeaderFlags[r];
      return i != null && n !== i ? this._emitError(new Error(pe.requiredHeaderFlagsErrors[r])) : (this.packet.retain = (e & pe.RETAIN_MASK) !== 0, this.packet.qos = e >> pe.QOS_SHIFT & pe.QOS_MASK, this.packet.qos > 2 ? this._emitError(new Error("Packet must not have both QoS bits set to 1")) : (this.packet.dup = (e & pe.DUP_MASK) !== 0, ae("_parseHeader: packet: %o", this.packet), this._list.consume(1), true));
    }
    _parseLength() {
      let e = this._parseVarByteNum(true);
      return e && (this.packet.length = e.value, this._list.consume(e.bytes)), ae("_parseLength %d", e.value), !!e;
    }
    _parsePayload() {
      ae("_parsePayload: payload %O", this._list);
      let e = false;
      if (this.packet.length === 0 || this._list.length >= this.packet.length) {
        switch (this._pos = 0, this.packet.cmd) {
          case "connect":
            this._parseConnect();
            break;
          case "connack":
            this._parseConnack();
            break;
          case "publish":
            this._parsePublish();
            break;
          case "puback":
          case "pubrec":
          case "pubrel":
          case "pubcomp":
            this._parseConfirmation();
            break;
          case "subscribe":
            this._parseSubscribe();
            break;
          case "suback":
            this._parseSuback();
            break;
          case "unsubscribe":
            this._parseUnsubscribe();
            break;
          case "unsuback":
            this._parseUnsuback();
            break;
          case "pingreq":
          case "pingresp":
            break;
          case "disconnect":
            this._parseDisconnect();
            break;
          case "auth":
            this._parseAuth();
            break;
          default:
            this._emitError(new Error("Not supported"));
        }
        e = true;
      }
      return ae("_parsePayload complete result: %s", e), e;
    }
    _parseConnect() {
      ae("_parseConnect");
      let e, r, n, i, s = {}, o = this.packet, u = this._parseString();
      if (u === null) return this._emitError(new Error("Cannot parse protocolId"));
      if (u !== "MQTT" && u !== "MQIsdp") return this._emitError(new Error("Invalid protocolId"));
      if (o.protocolId = u, this._pos >= this._list.length) return this._emitError(new Error("Packet too short"));
      if (o.protocolVersion = this._list.readUInt8(this._pos), o.protocolVersion >= 128 && (o.bridgeMode = true, o.protocolVersion = o.protocolVersion - 128), o.protocolVersion !== 3 && o.protocolVersion !== 4 && o.protocolVersion !== 5) return this._emitError(new Error("Invalid protocol version"));
      if (this._pos++, this._pos >= this._list.length) return this._emitError(new Error("Packet too short"));
      if (this._list.readUInt8(this._pos) & 1) return this._emitError(new Error("Connect flag bit 0 must be 0, but got 1"));
      s.username = this._list.readUInt8(this._pos) & pe.USERNAME_MASK, s.password = this._list.readUInt8(this._pos) & pe.PASSWORD_MASK, s.will = this._list.readUInt8(this._pos) & pe.WILL_FLAG_MASK;
      let c = !!(this._list.readUInt8(this._pos) & pe.WILL_RETAIN_MASK), f = (this._list.readUInt8(this._pos) & pe.WILL_QOS_MASK) >> pe.WILL_QOS_SHIFT;
      if (s.will) o.will = {}, o.will.retain = c, o.will.qos = f;
      else {
        if (c) return this._emitError(new Error("Will Retain Flag must be set to zero when Will Flag is set to 0"));
        if (f) return this._emitError(new Error("Will QoS must be set to zero when Will Flag is set to 0"));
      }
      if (o.clean = (this._list.readUInt8(this._pos) & pe.CLEAN_SESSION_MASK) !== 0, this._pos++, o.keepalive = this._parseNum(), o.keepalive === -1) return this._emitError(new Error("Packet too short"));
      if (o.protocolVersion === 5) {
        let h = this._parseProperties();
        Object.getOwnPropertyNames(h).length && (o.properties = h);
      }
      let d = this._parseString();
      if (d === null) return this._emitError(new Error("Packet too short"));
      if (o.clientId = d, ae("_parseConnect: packet.clientId: %s", o.clientId), s.will) {
        if (o.protocolVersion === 5) {
          let h = this._parseProperties();
          Object.getOwnPropertyNames(h).length && (o.will.properties = h);
        }
        if (e = this._parseString(), e === null) return this._emitError(new Error("Cannot parse will topic"));
        if (o.will.topic = e, ae("_parseConnect: packet.will.topic: %s", o.will.topic), r = this._parseBuffer(), r === null) return this._emitError(new Error("Cannot parse will payload"));
        o.will.payload = r, ae("_parseConnect: packet.will.paylaod: %s", o.will.payload);
      }
      if (s.username) {
        if (i = this._parseString(), i === null) return this._emitError(new Error("Cannot parse username"));
        o.username = i, ae("_parseConnect: packet.username: %s", o.username);
      }
      if (s.password) {
        if (n = this._parseBuffer(), n === null) return this._emitError(new Error("Cannot parse password"));
        o.password = n;
      }
      return this.settings = o, ae("_parseConnect: complete"), o;
    }
    _parseConnack() {
      ae("_parseConnack");
      let e = this.packet;
      if (this._list.length < 1) return null;
      let r = this._list.readUInt8(this._pos++);
      if (r > 1) return this._emitError(new Error("Invalid connack flags, bits 7-1 must be set to 0"));
      if (e.sessionPresent = !!(r & pe.SESSIONPRESENT_MASK), this.settings.protocolVersion === 5) this._list.length >= 2 ? e.reasonCode = this._list.readUInt8(this._pos++) : e.reasonCode = 0;
      else {
        if (this._list.length < 2) return null;
        e.returnCode = this._list.readUInt8(this._pos++);
      }
      if (e.returnCode === -1 || e.reasonCode === -1) return this._emitError(new Error("Cannot parse return code"));
      if (this.settings.protocolVersion === 5) {
        let n = this._parseProperties();
        Object.getOwnPropertyNames(n).length && (e.properties = n);
      }
      ae("_parseConnack: complete");
    }
    _parsePublish() {
      ae("_parsePublish");
      let e = this.packet;
      if (e.topic = this._parseString(), e.topic === null) return this._emitError(new Error("Cannot parse topic"));
      if (!(e.qos > 0 && !this._parseMessageId())) {
        if (this.settings.protocolVersion === 5) {
          let r = this._parseProperties();
          Object.getOwnPropertyNames(r).length && (e.properties = r);
        }
        e.payload = this._list.slice(this._pos, e.length), ae("_parsePublish: payload from buffer list: %o", e.payload);
      }
    }
    _parseSubscribe() {
      ae("_parseSubscribe");
      let e = this.packet, r, n, i, s, o, u, c;
      if (e.subscriptions = [], !!this._parseMessageId()) {
        if (this.settings.protocolVersion === 5) {
          let f = this._parseProperties();
          Object.getOwnPropertyNames(f).length && (e.properties = f);
        }
        if (e.length <= 0) return this._emitError(new Error("Malformed subscribe, no payload specified"));
        for (; this._pos < e.length; ) {
          if (r = this._parseString(), r === null) return this._emitError(new Error("Cannot parse topic"));
          if (this._pos >= e.length) return this._emitError(new Error("Malformed Subscribe Payload"));
          if (n = this._parseByte(), this.settings.protocolVersion === 5) {
            if (n & 192) return this._emitError(new Error("Invalid subscribe topic flag bits, bits 7-6 must be 0"));
          } else if (n & 252) return this._emitError(new Error("Invalid subscribe topic flag bits, bits 7-2 must be 0"));
          if (i = n & pe.SUBSCRIBE_OPTIONS_QOS_MASK, i > 2) return this._emitError(new Error("Invalid subscribe QoS, must be <= 2"));
          if (u = (n >> pe.SUBSCRIBE_OPTIONS_NL_SHIFT & pe.SUBSCRIBE_OPTIONS_NL_MASK) !== 0, o = (n >> pe.SUBSCRIBE_OPTIONS_RAP_SHIFT & pe.SUBSCRIBE_OPTIONS_RAP_MASK) !== 0, s = n >> pe.SUBSCRIBE_OPTIONS_RH_SHIFT & pe.SUBSCRIBE_OPTIONS_RH_MASK, s > 2) return this._emitError(new Error("Invalid retain handling, must be <= 2"));
          c = { topic: r, qos: i }, this.settings.protocolVersion === 5 ? (c.nl = u, c.rap = o, c.rh = s) : this.settings.bridgeMode && (c.rh = 0, c.rap = true, c.nl = true), ae("_parseSubscribe: push subscription `%s` to subscription", c), e.subscriptions.push(c);
        }
      }
    }
    _parseSuback() {
      ae("_parseSuback");
      let e = this.packet;
      if (this.packet.granted = [], !!this._parseMessageId()) {
        if (this.settings.protocolVersion === 5) {
          let r = this._parseProperties();
          Object.getOwnPropertyNames(r).length && (e.properties = r);
        }
        if (e.length <= 0) return this._emitError(new Error("Malformed suback, no payload specified"));
        for (; this._pos < this.packet.length; ) {
          let r = this._list.readUInt8(this._pos++);
          if (this.settings.protocolVersion === 5) {
            if (!pe.MQTT5_SUBACK_CODES[r]) return this._emitError(new Error("Invalid suback code"));
          } else if (r > 2 && r !== 128) return this._emitError(new Error("Invalid suback QoS, must be 0, 1, 2 or 128"));
          this.packet.granted.push(r);
        }
      }
    }
    _parseUnsubscribe() {
      ae("_parseUnsubscribe");
      let e = this.packet;
      if (e.unsubscriptions = [], !!this._parseMessageId()) {
        if (this.settings.protocolVersion === 5) {
          let r = this._parseProperties();
          Object.getOwnPropertyNames(r).length && (e.properties = r);
        }
        if (e.length <= 0) return this._emitError(new Error("Malformed unsubscribe, no payload specified"));
        for (; this._pos < e.length; ) {
          let r = this._parseString();
          if (r === null) return this._emitError(new Error("Cannot parse topic"));
          ae("_parseUnsubscribe: push topic `%s` to unsubscriptions", r), e.unsubscriptions.push(r);
        }
      }
    }
    _parseUnsuback() {
      ae("_parseUnsuback");
      let e = this.packet;
      if (!this._parseMessageId()) return this._emitError(new Error("Cannot parse messageId"));
      if ((this.settings.protocolVersion === 3 || this.settings.protocolVersion === 4) && e.length !== 2) return this._emitError(new Error("Malformed unsuback, payload length must be 2"));
      if (e.length <= 0) return this._emitError(new Error("Malformed unsuback, no payload specified"));
      if (this.settings.protocolVersion === 5) {
        let r = this._parseProperties();
        for (Object.getOwnPropertyNames(r).length && (e.properties = r), e.granted = []; this._pos < this.packet.length; ) {
          let n = this._list.readUInt8(this._pos++);
          if (!pe.MQTT5_UNSUBACK_CODES[n]) return this._emitError(new Error("Invalid unsuback code"));
          this.packet.granted.push(n);
        }
      }
    }
    _parseConfirmation() {
      ae("_parseConfirmation: packet.cmd: `%s`", this.packet.cmd);
      let e = this.packet;
      if (this._parseMessageId(), this.settings.protocolVersion === 5) {
        if (e.length > 2) {
          switch (e.reasonCode = this._parseByte(), this.packet.cmd) {
            case "puback":
            case "pubrec":
              if (!pe.MQTT5_PUBACK_PUBREC_CODES[e.reasonCode]) return this._emitError(new Error("Invalid " + this.packet.cmd + " reason code"));
              break;
            case "pubrel":
            case "pubcomp":
              if (!pe.MQTT5_PUBREL_PUBCOMP_CODES[e.reasonCode]) return this._emitError(new Error("Invalid " + this.packet.cmd + " reason code"));
              break;
          }
          ae("_parseConfirmation: packet.reasonCode `%d`", e.reasonCode);
        } else e.reasonCode = 0;
        if (e.length > 3) {
          let r = this._parseProperties();
          Object.getOwnPropertyNames(r).length && (e.properties = r);
        }
      }
      return true;
    }
    _parseDisconnect() {
      let e = this.packet;
      if (ae("_parseDisconnect"), this.settings.protocolVersion === 5) {
        this._list.length > 0 ? (e.reasonCode = this._parseByte(), pe.MQTT5_DISCONNECT_CODES[e.reasonCode] || this._emitError(new Error("Invalid disconnect reason code"))) : e.reasonCode = 0;
        let r = this._parseProperties();
        Object.getOwnPropertyNames(r).length && (e.properties = r);
      }
      return ae("_parseDisconnect result: true"), true;
    }
    _parseAuth() {
      ae("_parseAuth");
      let e = this.packet;
      if (this.settings.protocolVersion !== 5) return this._emitError(new Error("Not supported auth packet for this version MQTT"));
      if (e.reasonCode = this._parseByte(), !pe.MQTT5_AUTH_CODES[e.reasonCode]) return this._emitError(new Error("Invalid auth reason code"));
      let r = this._parseProperties();
      return Object.getOwnPropertyNames(r).length && (e.properties = r), ae("_parseAuth: result: true"), true;
    }
    _parseMessageId() {
      let e = this.packet;
      return e.messageId = this._parseNum(), e.messageId === null ? (this._emitError(new Error("Cannot parse messageId")), false) : (ae("_parseMessageId: packet.messageId %d", e.messageId), true);
    }
    _parseString(e) {
      let r = this._parseNum(), n = r + this._pos;
      if (r === -1 || n > this._list.length || n > this.packet.length) return null;
      let i = this._list.toString("utf8", this._pos, n);
      return this._pos += r, ae("_parseString: result: %s", i), i;
    }
    _parseStringPair() {
      return ae("_parseStringPair"), { name: this._parseString(), value: this._parseString() };
    }
    _parseBuffer() {
      let e = this._parseNum(), r = e + this._pos;
      if (e === -1 || r > this._list.length || r > this.packet.length) return null;
      let n = this._list.slice(this._pos, r);
      return this._pos += e, ae("_parseBuffer: result: %o", n), n;
    }
    _parseNum() {
      if (this._list.length - this._pos < 2) return -1;
      let e = this._list.readUInt16BE(this._pos);
      return this._pos += 2, ae("_parseNum: result: %s", e), e;
    }
    _parse4ByteNum() {
      if (this._list.length - this._pos < 4) return -1;
      let e = this._list.readUInt32BE(this._pos);
      return this._pos += 4, ae("_parse4ByteNum: result: %s", e), e;
    }
    _parseVarByteNum(e) {
      ae("_parseVarByteNum");
      let r = 4, n = 0, i = 1, s = 0, o = false, u, c = this._pos ? this._pos : 0;
      for (; n < r && c + n < this._list.length; ) {
        if (u = this._list.readUInt8(c + n++), s += i * (u & pe.VARBYTEINT_MASK), i *= 128, (u & pe.VARBYTEINT_FIN_MASK) === 0) {
          o = true;
          break;
        }
        if (this._list.length <= n) break;
      }
      return !o && n === r && this._list.length >= n && this._emitError(new Error("Invalid variable byte integer")), c && (this._pos += n), o ? e ? o = { bytes: n, value: s } : o = s : o = false, ae("_parseVarByteNum: result: %o", o), o;
    }
    _parseByte() {
      let e;
      return this._pos < this._list.length && (e = this._list.readUInt8(this._pos), this._pos++), ae("_parseByte: result: %o", e), e;
    }
    _parseByType(e) {
      switch (ae("_parseByType: type: %s", e), e) {
        case "byte":
          return this._parseByte() !== 0;
        case "int8":
          return this._parseByte();
        case "int16":
          return this._parseNum();
        case "int32":
          return this._parse4ByteNum();
        case "var":
          return this._parseVarByteNum();
        case "string":
          return this._parseString();
        case "pair":
          return this._parseStringPair();
        case "binary":
          return this._parseBuffer();
      }
    }
    _parseProperties() {
      ae("_parseProperties");
      let e = this._parseVarByteNum(), n = this._pos + e, i = {};
      for (; this._pos < n; ) {
        let s = this._parseByte();
        if (!s) return this._emitError(new Error("Cannot parse property code type")), false;
        let o = pe.propertiesCodes[s];
        if (!o) return this._emitError(new Error("Unknown property")), false;
        if (o === "userProperties") {
          i[o] || (i[o] = /* @__PURE__ */ Object.create(null));
          let u = this._parseByType(pe.propertiesTypes[o]);
          if (i[o][u.name]) if (Array.isArray(i[o][u.name])) i[o][u.name].push(u.value);
          else {
            let c = i[o][u.name];
            i[o][u.name] = [c], i[o][u.name].push(u.value);
          }
          else i[o][u.name] = u.value;
          continue;
        }
        i[o] ? Array.isArray(i[o]) ? i[o].push(this._parseByType(pe.propertiesTypes[o])) : (i[o] = [i[o]], i[o].push(this._parseByType(pe.propertiesTypes[o]))) : i[o] = this._parseByType(pe.propertiesTypes[o]);
      }
      return i;
    }
    _newPacket() {
      return ae("_newPacket"), this.packet && (this._list.consume(this.packet.length), ae("_newPacket: parser emit packet: packet.cmd: %s, packet.payload: %s, packet.length: %d", this.packet.cmd, this.packet.payload, this.packet.length), this.emit("packet", this.packet)), ae("_newPacket: new packet"), this.packet = new qh(), this._pos = 0, true;
    }
    _emitError(e) {
      ae("_emitError", e), this.error = e, this.emit("error", e);
    }
  };
  Dh.exports = Js;
});
var Wh = H((BM, $h) => {
  x();
  T();
  P2();
  var { Buffer: An } = (Re(), ge(Be)), x0 = 65536, Fh = {}, P0 = An.isBuffer(An.from([1, 2]).subarray(0, 1));
  function jh(t) {
    let e = An.allocUnsafe(2);
    return e.writeUInt8(t >> 8, 0), e.writeUInt8(t & 255, 1), e;
  }
  function T0() {
    for (let t = 0; t < x0; t++) Fh[t] = jh(t);
  }
  function O0(t) {
    let r = 0, n = 0, i = An.allocUnsafe(4);
    do
      r = t % 128 | 0, t = t / 128 | 0, t > 0 && (r = r | 128), i.writeUInt8(r, n++);
    while (t > 0 && n < 4);
    return t > 0 && (n = 0), P0 ? i.subarray(0, n) : i.slice(0, n);
  }
  function R0(t) {
    let e = An.allocUnsafe(4);
    return e.writeUInt32BE(t, 0), e;
  }
  $h.exports = { cache: Fh, generateCache: T0, generateNumber: jh, genBufVariableByteInt: O0, generate4ByteBuffer: R0 };
});
var Vh = H((VM, Xs) => {
  "use strict";
  x();
  T();
  P2();
  typeof L2 > "u" || !L2.version || L2.version.indexOf("v0.") === 0 || L2.version.indexOf("v1.") === 0 && L2.version.indexOf("v1.8.") !== 0 ? Xs.exports = { nextTick: k0 } : Xs.exports = L2;
  function k0(t, e, r, n) {
    if (typeof t != "function") throw new TypeError('"callback" argument must be a function');
    var i = arguments.length, s, o;
    switch (i) {
      case 0:
      case 1:
        return L2.nextTick(t);
      case 2:
        return L2.nextTick(function() {
          t.call(null, e);
        });
      case 3:
        return L2.nextTick(function() {
          t.call(null, e, r);
        });
      case 4:
        return L2.nextTick(function() {
          t.call(null, e, r, n);
        });
      default:
        for (s = new Array(i - 1), o = 0; o < s.length; ) s[o++] = arguments[o];
        return L2.nextTick(function() {
          t.apply(null, s);
        });
    }
  }
});
var ta = H((e2, Xh) => {
  x();
  T();
  P2();
  var ue = Ys(), { Buffer: se } = (Re(), ge(Be)), C0 = se.allocUnsafe(0), M0 = se.from([0]), In = Wh(), B0 = Vh().nextTick, Ze = Yt()("mqtt-packet:writeToStream"), Gi = In.cache, N0 = In.generateNumber, L0 = In.generateCache, Zs = In.genBufVariableByteInt, q0 = In.generate4ByteBuffer, We = ea, Qi = true;
  function Yh(t, e, r) {
    switch (Ze("generate called"), e.cork && (e.cork(), B0(D0, e)), Qi && (Qi = false, L0()), Ze("generate: packet.cmd: %s", t.cmd), t.cmd) {
      case "connect":
        return U0(t, e, r);
      case "connack":
        return F0(t, e, r);
      case "publish":
        return j0(t, e, r);
      case "puback":
      case "pubrec":
      case "pubrel":
      case "pubcomp":
        return $0(t, e, r);
      case "subscribe":
        return W0(t, e, r);
      case "suback":
        return V0(t, e, r);
      case "unsubscribe":
        return H0(t, e, r);
      case "unsuback":
        return z0(t, e, r);
      case "pingreq":
      case "pingresp":
        return G0(t, e, r);
      case "disconnect":
        return Q0(t, e, r);
      case "auth":
        return K0(t, e, r);
      default:
        return e.destroy(new Error("Unknown command")), false;
    }
  }
  Object.defineProperty(Yh, "cacheNumbers", { get() {
    return We === ea;
  }, set(t) {
    t ? ((!Gi || Object.keys(Gi).length === 0) && (Qi = true), We = ea) : (Qi = false, We = Y0);
  } });
  function D0(t) {
    t.uncork();
  }
  function U0(t, e, r) {
    let n = t || {}, i = n.protocolId || "MQTT", s = n.protocolVersion || 4, o = n.will, u = n.clean, c = n.keepalive || 0, f = n.clientId || "", d = n.username, h = n.password, _ = n.properties;
    u === void 0 && (u = true);
    let p = 0;
    if (!i || typeof i != "string" && !se.isBuffer(i)) return e.destroy(new Error("Invalid protocolId")), false;
    if (p += i.length + 2, s !== 3 && s !== 4 && s !== 5) return e.destroy(new Error("Invalid protocol version")), false;
    if (p += 1, (typeof f == "string" || se.isBuffer(f)) && (f || s >= 4) && (f || u)) p += se.byteLength(f) + 2;
    else {
      if (s < 4) return e.destroy(new Error("clientId must be supplied before 3.1.1")), false;
      if (u * 1 === 0) return e.destroy(new Error("clientId must be given if cleanSession set to 0")), false;
    }
    if (typeof c != "number" || c < 0 || c > 65535 || c % 1 !== 0) return e.destroy(new Error("Invalid keepalive")), false;
    p += 2, p += 1;
    let I2, S;
    if (s === 5) {
      if (I2 = Jt(e, _), !I2) return false;
      p += I2.length;
    }
    if (o) {
      if (typeof o != "object") return e.destroy(new Error("Invalid will")), false;
      if (!o.topic || typeof o.topic != "string") return e.destroy(new Error("Invalid will topic")), false;
      if (p += se.byteLength(o.topic) + 2, p += 2, o.payload) if (o.payload.length >= 0) typeof o.payload == "string" ? p += se.byteLength(o.payload) : p += o.payload.length;
      else return e.destroy(new Error("Invalid will payload")), false;
      if (S = {}, s === 5) {
        if (S = Jt(e, o.properties), !S) return false;
        p += S.length;
      }
    }
    let b = false;
    if (d != null) if (Kh(d)) b = true, p += se.byteLength(d) + 2;
    else return e.destroy(new Error("Invalid username")), false;
    if (h != null) {
      if (!b) return e.destroy(new Error("Username is required to use password")), false;
      if (Kh(h)) p += Jh(h) + 2;
      else return e.destroy(new Error("Invalid password")), false;
    }
    e.write(ue.CONNECT_HEADER), et(e, p), Gr(e, i), n.bridgeMode && (s += 128), e.write(s === 131 ? ue.VERSION131 : s === 132 ? ue.VERSION132 : s === 4 ? ue.VERSION4 : s === 5 ? ue.VERSION5 : ue.VERSION3);
    let m = 0;
    return m |= d != null ? ue.USERNAME_MASK : 0, m |= h != null ? ue.PASSWORD_MASK : 0, m |= o && o.retain ? ue.WILL_RETAIN_MASK : 0, m |= o && o.qos ? o.qos << ue.WILL_QOS_SHIFT : 0, m |= o ? ue.WILL_FLAG_MASK : 0, m |= u ? ue.CLEAN_SESSION_MASK : 0, e.write(se.from([m])), We(e, c), s === 5 && I2.write(), Gr(e, f), o && (s === 5 && S.write(), wr(e, o.topic), Gr(e, o.payload)), d != null && Gr(e, d), h != null && Gr(e, h), true;
  }
  function F0(t, e, r) {
    let n = r ? r.protocolVersion : 4, i = t || {}, s = n === 5 ? i.reasonCode : i.returnCode, o = i.properties, u = 2;
    if (typeof s != "number") return e.destroy(new Error("Invalid return code")), false;
    let c = null;
    if (n === 5) {
      if (c = Jt(e, o), !c) return false;
      u += c.length;
    }
    return e.write(ue.CONNACK_HEADER), et(e, u), e.write(i.sessionPresent ? ue.SESSIONPRESENT_HEADER : M0), e.write(se.from([s])), c?.write(), true;
  }
  function j0(t, e, r) {
    Ze("publish: packet: %o", t);
    let n = r ? r.protocolVersion : 4, i = t || {}, s = i.qos || 0, o = i.retain ? ue.RETAIN_MASK : 0, u = i.topic, c = i.payload || C0, f = i.messageId, d = i.properties, h = 0;
    if (typeof u == "string") h += se.byteLength(u) + 2;
    else if (se.isBuffer(u)) h += u.length + 2;
    else return e.destroy(new Error("Invalid topic")), false;
    if (se.isBuffer(c) ? h += c.length : h += se.byteLength(c), s && typeof f != "number") return e.destroy(new Error("Invalid messageId")), false;
    s && (h += 2);
    let _ = null;
    if (n === 5) {
      if (_ = Jt(e, d), !_) return false;
      h += _.length;
    }
    return e.write(ue.PUBLISH_HEADER[s][i.dup ? 1 : 0][o ? 1 : 0]), et(e, h), We(e, Jh(u)), e.write(u), s > 0 && We(e, f), _?.write(), Ze("publish: payload: %o", c), e.write(c);
  }
  function $0(t, e, r) {
    let n = r ? r.protocolVersion : 4, i = t || {}, s = i.cmd || "puback", o = i.messageId, u = i.dup && s === "pubrel" ? ue.DUP_MASK : 0, c = 0, f = i.reasonCode, d = i.properties, h = n === 5 ? 3 : 2;
    if (s === "pubrel" && (c = 1), typeof o != "number") return e.destroy(new Error("Invalid messageId")), false;
    let _ = null;
    if (n === 5 && typeof d == "object") {
      if (_ = xn(e, d, r, h), !_) return false;
      h += _.length;
    }
    return e.write(ue.ACKS[s][c][u][0]), h === 3 && (h += f !== 0 ? 1 : -1), et(e, h), We(e, o), n === 5 && h !== 2 && e.write(se.from([f])), _ !== null ? _.write() : h === 4 && e.write(se.from([0])), true;
  }
  function W0(t, e, r) {
    Ze("subscribe: packet: ");
    let n = r ? r.protocolVersion : 4, i = t || {}, s = i.dup ? ue.DUP_MASK : 0, o = i.messageId, u = i.subscriptions, c = i.properties, f = 0;
    if (typeof o != "number") return e.destroy(new Error("Invalid messageId")), false;
    f += 2;
    let d = null;
    if (n === 5) {
      if (d = Jt(e, c), !d) return false;
      f += d.length;
    }
    if (typeof u == "object" && u.length) for (let _ = 0; _ < u.length; _ += 1) {
      let p = u[_].topic, I2 = u[_].qos;
      if (typeof p != "string") return e.destroy(new Error("Invalid subscriptions - invalid topic")), false;
      if (typeof I2 != "number") return e.destroy(new Error("Invalid subscriptions - invalid qos")), false;
      if (n === 5) {
        if (typeof (u[_].nl || false) != "boolean") return e.destroy(new Error("Invalid subscriptions - invalid No Local")), false;
        if (typeof (u[_].rap || false) != "boolean") return e.destroy(new Error("Invalid subscriptions - invalid Retain as Published")), false;
        let m = u[_].rh || 0;
        if (typeof m != "number" || m > 2) return e.destroy(new Error("Invalid subscriptions - invalid Retain Handling")), false;
      }
      f += se.byteLength(p) + 2 + 1;
    }
    else return e.destroy(new Error("Invalid subscriptions")), false;
    Ze("subscribe: writing to stream: %o", ue.SUBSCRIBE_HEADER), e.write(ue.SUBSCRIBE_HEADER[1][s ? 1 : 0][0]), et(e, f), We(e, o), d !== null && d.write();
    let h = true;
    for (let _ of u) {
      let p = _.topic, I2 = _.qos, S = +_.nl, b = +_.rap, m = _.rh, w;
      wr(e, p), w = ue.SUBSCRIBE_OPTIONS_QOS[I2], n === 5 && (w |= S ? ue.SUBSCRIBE_OPTIONS_NL : 0, w |= b ? ue.SUBSCRIBE_OPTIONS_RAP : 0, w |= m ? ue.SUBSCRIBE_OPTIONS_RH[m] : 0), h = e.write(se.from([w]));
    }
    return h;
  }
  function V0(t, e, r) {
    let n = r ? r.protocolVersion : 4, i = t || {}, s = i.messageId, o = i.granted, u = i.properties, c = 0;
    if (typeof s != "number") return e.destroy(new Error("Invalid messageId")), false;
    if (c += 2, typeof o == "object" && o.length) for (let d = 0; d < o.length; d += 1) {
      if (typeof o[d] != "number") return e.destroy(new Error("Invalid qos vector")), false;
      c += 1;
    }
    else return e.destroy(new Error("Invalid qos vector")), false;
    let f = null;
    if (n === 5) {
      if (f = xn(e, u, r, c), !f) return false;
      c += f.length;
    }
    return e.write(ue.SUBACK_HEADER), et(e, c), We(e, s), f !== null && f.write(), e.write(se.from(o));
  }
  function H0(t, e, r) {
    let n = r ? r.protocolVersion : 4, i = t || {}, s = i.messageId, o = i.dup ? ue.DUP_MASK : 0, u = i.unsubscriptions, c = i.properties, f = 0;
    if (typeof s != "number") return e.destroy(new Error("Invalid messageId")), false;
    if (f += 2, typeof u == "object" && u.length) for (let _ = 0; _ < u.length; _ += 1) {
      if (typeof u[_] != "string") return e.destroy(new Error("Invalid unsubscriptions")), false;
      f += se.byteLength(u[_]) + 2;
    }
    else return e.destroy(new Error("Invalid unsubscriptions")), false;
    let d = null;
    if (n === 5) {
      if (d = Jt(e, c), !d) return false;
      f += d.length;
    }
    e.write(ue.UNSUBSCRIBE_HEADER[1][o ? 1 : 0][0]), et(e, f), We(e, s), d !== null && d.write();
    let h = true;
    for (let _ = 0; _ < u.length; _++) h = wr(e, u[_]);
    return h;
  }
  function z0(t, e, r) {
    let n = r ? r.protocolVersion : 4, i = t || {}, s = i.messageId, o = i.dup ? ue.DUP_MASK : 0, u = i.granted, c = i.properties, f = i.cmd, d = 0, h = 2;
    if (typeof s != "number") return e.destroy(new Error("Invalid messageId")), false;
    if (n === 5) if (typeof u == "object" && u.length) for (let p = 0; p < u.length; p += 1) {
      if (typeof u[p] != "number") return e.destroy(new Error("Invalid qos vector")), false;
      h += 1;
    }
    else return e.destroy(new Error("Invalid qos vector")), false;
    let _ = null;
    if (n === 5) {
      if (_ = xn(e, c, r, h), !_) return false;
      h += _.length;
    }
    return e.write(ue.ACKS[f][d][o][0]), et(e, h), We(e, s), _ !== null && _.write(), n === 5 && e.write(se.from(u)), true;
  }
  function G0(t, e, r) {
    return e.write(ue.EMPTY[t.cmd]);
  }
  function Q0(t, e, r) {
    let n = r ? r.protocolVersion : 4, i = t || {}, s = i.reasonCode, o = i.properties, u = n === 5 ? 1 : 0, c = null;
    if (n === 5) {
      if (c = xn(e, o, r, u), !c) return false;
      u += c.length;
    }
    return e.write(se.from([ue.codes.disconnect << 4])), et(e, u), n === 5 && e.write(se.from([s])), c !== null && c.write(), true;
  }
  function K0(t, e, r) {
    let n = r ? r.protocolVersion : 4, i = t || {}, s = i.reasonCode, o = i.properties, u = n === 5 ? 1 : 0;
    n !== 5 && e.destroy(new Error("Invalid mqtt version for auth packet"));
    let c = xn(e, o, r, u);
    return c ? (u += c.length, e.write(se.from([ue.codes.auth << 4])), et(e, u), e.write(se.from([s])), c !== null && c.write(), true) : false;
  }
  var Hh = {};
  function et(t, e) {
    if (e > ue.VARBYTEINT_MAX) return t.destroy(new Error(`Invalid variable byte integer: ${e}`)), false;
    let r = Hh[e];
    return r || (r = Zs(e), e < 16384 && (Hh[e] = r)), Ze("writeVarByteInt: writing to stream: %o", r), t.write(r);
  }
  function wr(t, e) {
    let r = se.byteLength(e);
    return We(t, r), Ze("writeString: %s", e), t.write(e, "utf8");
  }
  function zh(t, e, r) {
    wr(t, e), wr(t, r);
  }
  function ea(t, e) {
    return Ze("writeNumberCached: number: %d", e), Ze("writeNumberCached: %o", Gi[e]), t.write(Gi[e]);
  }
  function Y0(t, e) {
    let r = N0(e);
    return Ze("writeNumberGenerated: %o", r), t.write(r);
  }
  function J0(t, e) {
    let r = q0(e);
    return Ze("write4ByteNumber: %o", r), t.write(r);
  }
  function Gr(t, e) {
    typeof e == "string" ? wr(t, e) : e ? (We(t, e.length), t.write(e)) : We(t, 0);
  }
  function Jt(t, e) {
    if (typeof e != "object" || e.length != null) return { length: 1, write() {
      Qh(t, {}, 0);
    } };
    let r = 0;
    function n(s, o) {
      let u = ue.propertiesTypes[s], c = 0;
      switch (u) {
        case "byte": {
          if (typeof o != "boolean") return t.destroy(new Error(`Invalid ${s}: ${o}`)), false;
          c += 2;
          break;
        }
        case "int8": {
          if (typeof o != "number" || o < 0 || o > 255) return t.destroy(new Error(`Invalid ${s}: ${o}`)), false;
          c += 2;
          break;
        }
        case "binary": {
          if (o && o === null) return t.destroy(new Error(`Invalid ${s}: ${o}`)), false;
          c += 1 + se.byteLength(o) + 2;
          break;
        }
        case "int16": {
          if (typeof o != "number" || o < 0 || o > 65535) return t.destroy(new Error(`Invalid ${s}: ${o}`)), false;
          c += 3;
          break;
        }
        case "int32": {
          if (typeof o != "number" || o < 0 || o > 4294967295) return t.destroy(new Error(`Invalid ${s}: ${o}`)), false;
          c += 5;
          break;
        }
        case "var": {
          if (typeof o != "number" || o < 0 || o > 268435455) return t.destroy(new Error(`Invalid ${s}: ${o}`)), false;
          c += 1 + se.byteLength(Zs(o));
          break;
        }
        case "string": {
          if (typeof o != "string") return t.destroy(new Error(`Invalid ${s}: ${o}`)), false;
          c += 3 + se.byteLength(o.toString());
          break;
        }
        case "pair": {
          if (typeof o != "object") return t.destroy(new Error(`Invalid ${s}: ${o}`)), false;
          c += Object.getOwnPropertyNames(o).reduce((f, d) => {
            let h = o[d];
            return Array.isArray(h) ? f += h.reduce((_, p) => (_ += 3 + se.byteLength(d.toString()) + 2 + se.byteLength(p.toString()), _), 0) : f += 3 + se.byteLength(d.toString()) + 2 + se.byteLength(o[d].toString()), f;
          }, 0);
          break;
        }
        default:
          return t.destroy(new Error(`Invalid property ${s}: ${o}`)), false;
      }
      return c;
    }
    if (e) for (let s in e) {
      let o = 0, u = 0, c = e[s];
      if (c !== void 0) {
        if (Array.isArray(c)) for (let f = 0; f < c.length; f++) {
          if (u = n(s, c[f]), !u) return false;
          o += u;
        }
        else {
          if (u = n(s, c), !u) return false;
          o = u;
        }
        if (!o) return false;
        r += o;
      }
    }
    return { length: se.byteLength(Zs(r)) + r, write() {
      Qh(t, e, r);
    } };
  }
  function xn(t, e, r, n) {
    let i = ["reasonString", "userProperties"], s = r && r.properties && r.properties.maximumPacketSize ? r.properties.maximumPacketSize : 0, o = Jt(t, e);
    if (s) for (; n + o.length > s; ) {
      let u = i.shift();
      if (u && e[u]) delete e[u], o = Jt(t, e);
      else return false;
    }
    return o;
  }
  function Gh(t, e, r) {
    switch (ue.propertiesTypes[e]) {
      case "byte": {
        t.write(se.from([ue.properties[e]])), t.write(se.from([+r]));
        break;
      }
      case "int8": {
        t.write(se.from([ue.properties[e]])), t.write(se.from([r]));
        break;
      }
      case "binary": {
        t.write(se.from([ue.properties[e]])), Gr(t, r);
        break;
      }
      case "int16": {
        t.write(se.from([ue.properties[e]])), We(t, r);
        break;
      }
      case "int32": {
        t.write(se.from([ue.properties[e]])), J0(t, r);
        break;
      }
      case "var": {
        t.write(se.from([ue.properties[e]])), et(t, r);
        break;
      }
      case "string": {
        t.write(se.from([ue.properties[e]])), wr(t, r);
        break;
      }
      case "pair": {
        Object.getOwnPropertyNames(r).forEach((i) => {
          let s = r[i];
          Array.isArray(s) ? s.forEach((o) => {
            t.write(se.from([ue.properties[e]])), zh(t, i.toString(), o.toString());
          }) : (t.write(se.from([ue.properties[e]])), zh(t, i.toString(), s.toString()));
        });
        break;
      }
      default:
        return t.destroy(new Error(`Invalid property ${e} value: ${r}`)), false;
    }
  }
  function Qh(t, e, r) {
    et(t, r);
    for (let n in e) if (Object.prototype.hasOwnProperty.call(e, n) && e[n] != null) {
      let i = e[n];
      if (Array.isArray(i)) for (let s = 0; s < i.length; s++) Gh(t, n, i[s]);
      else Gh(t, n, i);
    }
  }
  function Jh(t) {
    return t ? t instanceof se ? t.length : se.byteLength(t) : 0;
  }
  function Kh(t) {
    return typeof t == "string" || t instanceof se;
  }
  Xh.exports = Yh;
});
var tp = H((c2, ep) => {
  x();
  T();
  P2();
  var X0 = ta(), { EventEmitter: Z0 } = (Vt(), ge(Wt)), { Buffer: Zh } = (Re(), ge(Be));
  function eS(t, e) {
    let r = new ra();
    return X0(t, r, e), r.concat();
  }
  var ra = class extends Z0 {
    constructor() {
      super(), this._array = new Array(20), this._i = 0;
    }
    write(e) {
      return this._array[this._i++] = e, true;
    }
    concat() {
      let e = 0, r = new Array(this._array.length), n = this._array, i = 0, s;
      for (s = 0; s < n.length && n[s] !== void 0; s++) typeof n[s] != "string" ? r[s] = n[s].length : r[s] = Zh.byteLength(n[s]), e += r[s];
      let o = Zh.allocUnsafe(e);
      for (s = 0; s < n.length && n[s] !== void 0; s++) typeof n[s] != "string" ? (n[s].copy(o, i), i += r[s]) : (o.write(n[s], i), i += r[s]);
      return o;
    }
    destroy(e) {
      e && this.emit("error", e);
    }
  };
  ep.exports = eS;
});
var rp = H((Ki) => {
  x();
  T();
  P2();
  Ki.parser = Uh().parser;
  Ki.generate = tp();
  Ki.writeToStream = ta();
});
var ip = H((R2, np) => {
  "use strict";
  x();
  T();
  P2();
  np.exports = tS;
  function Qr(t) {
    return t instanceof $ ? $.from(t) : new t.constructor(t.buffer.slice(), t.byteOffset, t.length);
  }
  function tS(t) {
    if (t = t || {}, t.circles) return rS(t);
    let e = /* @__PURE__ */ new Map();
    if (e.set(Date, (o) => new Date(o)), e.set(Map, (o, u) => new Map(n(Array.from(o), u))), e.set(Set, (o, u) => new Set(n(Array.from(o), u))), t.constructorHandlers) for (let o of t.constructorHandlers) e.set(o[0], o[1]);
    let r = null;
    return t.proto ? s : i;
    function n(o, u) {
      let c = Object.keys(o), f = new Array(c.length);
      for (let d = 0; d < c.length; d++) {
        let h = c[d], _ = o[h];
        typeof _ != "object" || _ === null ? f[h] = _ : _.constructor !== Object && (r = e.get(_.constructor)) ? f[h] = r(_, u) : ArrayBuffer.isView(_) ? f[h] = Qr(_) : f[h] = u(_);
      }
      return f;
    }
    function i(o) {
      if (typeof o != "object" || o === null) return o;
      if (Array.isArray(o)) return n(o, i);
      if (o.constructor !== Object && (r = e.get(o.constructor))) return r(o, i);
      let u = {};
      for (let c in o) {
        if (Object.hasOwnProperty.call(o, c) === false) continue;
        let f = o[c];
        typeof f != "object" || f === null ? u[c] = f : f.constructor !== Object && (r = e.get(f.constructor)) ? u[c] = r(f, i) : ArrayBuffer.isView(f) ? u[c] = Qr(f) : u[c] = i(f);
      }
      return u;
    }
    function s(o) {
      if (typeof o != "object" || o === null) return o;
      if (Array.isArray(o)) return n(o, s);
      if (o.constructor !== Object && (r = e.get(o.constructor))) return r(o, s);
      let u = {};
      for (let c in o) {
        let f = o[c];
        typeof f != "object" || f === null ? u[c] = f : f.constructor !== Object && (r = e.get(f.constructor)) ? u[c] = r(f, s) : ArrayBuffer.isView(f) ? u[c] = Qr(f) : u[c] = s(f);
      }
      return u;
    }
  }
  function rS(t) {
    let e = [], r = [], n = /* @__PURE__ */ new Map();
    if (n.set(Date, (c) => new Date(c)), n.set(Map, (c, f) => new Map(s(Array.from(c), f))), n.set(Set, (c, f) => new Set(s(Array.from(c), f))), t.constructorHandlers) for (let c of t.constructorHandlers) n.set(c[0], c[1]);
    let i = null;
    return t.proto ? u : o;
    function s(c, f) {
      let d = Object.keys(c), h = new Array(d.length);
      for (let _ = 0; _ < d.length; _++) {
        let p = d[_], I2 = c[p];
        if (typeof I2 != "object" || I2 === null) h[p] = I2;
        else if (I2.constructor !== Object && (i = n.get(I2.constructor))) h[p] = i(I2, f);
        else if (ArrayBuffer.isView(I2)) h[p] = Qr(I2);
        else {
          let S = e.indexOf(I2);
          S !== -1 ? h[p] = r[S] : h[p] = f(I2);
        }
      }
      return h;
    }
    function o(c) {
      if (typeof c != "object" || c === null) return c;
      if (Array.isArray(c)) return s(c, o);
      if (c.constructor !== Object && (i = n.get(c.constructor))) return i(c, o);
      let f = {};
      e.push(c), r.push(f);
      for (let d in c) {
        if (Object.hasOwnProperty.call(c, d) === false) continue;
        let h = c[d];
        if (typeof h != "object" || h === null) f[d] = h;
        else if (h.constructor !== Object && (i = n.get(h.constructor))) f[d] = i(h, o);
        else if (ArrayBuffer.isView(h)) f[d] = Qr(h);
        else {
          let _ = e.indexOf(h);
          _ !== -1 ? f[d] = r[_] : f[d] = o(h);
        }
      }
      return e.pop(), r.pop(), f;
    }
    function u(c) {
      if (typeof c != "object" || c === null) return c;
      if (Array.isArray(c)) return s(c, u);
      if (c.constructor !== Object && (i = n.get(c.constructor))) return i(c, u);
      let f = {};
      e.push(c), r.push(f);
      for (let d in c) {
        let h = c[d];
        if (typeof h != "object" || h === null) f[d] = h;
        else if (h.constructor !== Object && (i = n.get(h.constructor))) f[d] = i(h, u);
        else if (ArrayBuffer.isView(h)) f[d] = Qr(h);
        else {
          let _ = e.indexOf(h);
          _ !== -1 ? f[d] = r[_] : f[d] = u(h);
        }
      }
      return e.pop(), r.pop(), f;
    }
  }
});
var sp = H((F2, op) => {
  "use strict";
  x();
  T();
  P2();
  op.exports = ip()();
});
var na = H((Yi) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(Yi, "__esModule", { value: true });
  Yi.validateTopic = ap;
  Yi.validateTopics = nS;
  function ap(t) {
    let e = t.split("/");
    for (let r = 0; r < e.length; r++) if (e[r] !== "+") {
      if (e[r] === "#") return r === e.length - 1;
      if (e[r].indexOf("+") !== -1 || e[r].indexOf("#") !== -1) return false;
    }
    return true;
  }
  function nS(t) {
    if (t.length === 0) return "empty_topic_list";
    for (let e = 0; e < t.length; e++) if (!ap(t[e])) return t[e];
    return null;
  }
});
var sa = H((oa) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(oa, "__esModule", { value: true });
  var iS = Qt(), oS = { objectMode: true }, sS = { clean: true }, ia = class {
    options;
    _inflights;
    constructor(e) {
      this.options = e || {}, this.options = { ...sS, ...e }, this._inflights = /* @__PURE__ */ new Map();
    }
    put(e, r) {
      return this._inflights.set(e.messageId, e), r && r(), this;
    }
    createStream() {
      let e = new iS.Readable(oS), r = [], n = false, i = 0;
      return this._inflights.forEach((s, o) => {
        r.push(s);
      }), e._read = () => {
        !n && i < r.length ? e.push(r[i++]) : e.push(null);
      }, e.destroy = (s) => {
        if (!n) return n = true, setTimeout(() => {
          e.emit("close");
        }, 0), e;
      }, e;
    }
    del(e, r) {
      let n = this._inflights.get(e.messageId);
      return n ? (this._inflights.delete(e.messageId), r(null, n)) : r && r(new Error("missing packet")), this;
    }
    get(e, r) {
      let n = this._inflights.get(e.messageId);
      return n ? r(null, n) : r && r(new Error("missing packet")), this;
    }
    close(e) {
      this.options.clean && (this._inflights = null), e && e();
    }
  };
  oa.default = ia;
});
var up = H((yB, aS) => {
  aS.exports = { version: "5.18.1" };
});
var Ot = H((ut) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(ut, "__esModule", { value: true });
  ut.MQTTJS_VERSION = ut.nextTick = ut.ErrorWithSubackPacket = ut.ErrorWithReasonCode = void 0;
  ut.applyMixin = uS;
  var aa = class t extends Error {
    code;
    constructor(e, r) {
      super(e), this.code = r, Object.setPrototypeOf(this, t.prototype), Object.getPrototypeOf(this).name = "ErrorWithReasonCode";
    }
  };
  ut.ErrorWithReasonCode = aa;
  var ua = class t extends Error {
    packet;
    constructor(e, r) {
      super(e), this.packet = r, Object.setPrototypeOf(this, t.prototype), Object.getPrototypeOf(this).name = "ErrorWithSubackPacket";
    }
  };
  ut.ErrorWithSubackPacket = ua;
  function uS(t, e, r = false) {
    let n = [e];
    for (; ; ) {
      let i = n[0], s = Object.getPrototypeOf(i);
      if (s?.prototype) n.unshift(s);
      else break;
    }
    for (let i of n) for (let s of Object.getOwnPropertyNames(i.prototype)) (r || s !== "constructor") && Object.defineProperty(t.prototype, s, Object.getOwnPropertyDescriptor(i.prototype, s) ?? /* @__PURE__ */ Object.create(null));
  }
  ut.nextTick = typeof L2?.nextTick == "function" ? L2.nextTick : (t) => {
    setTimeout(t, 0);
  };
  ut.MQTTJS_VERSION = up().version;
});
var cp = H((la) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(la, "__esModule", { value: true });
  var lS = Ot(), lp = [0, 16, 128, 131, 135, 144, 145, 151, 153], cS = 148, fS = 130, Ji = (t, e, r, n, i = cS) => {
    n?.discardParsedPackets(), (!n || n.isCurrent()) && t._cleanUp(true), r(), t.emit("error", new lS.ErrorWithReasonCode(e, i));
  }, Xi = (t, e, r) => {
    r(), t.emit("error", e);
  }, dS = (t, e, r, n) => {
    t.log("handlePublish: packet %o", e), r = typeof r < "u" ? r : t.noop;
    let i = e.topic.toString(), s = e.payload, { qos: o } = e, { messageId: u } = e, { options: c } = t;
    if (t.options.protocolVersion === 5) {
      let f;
      if (e.properties && (f = e.properties.topicAlias), typeof f < "u") {
        let d = t.topicAliasRecv;
        if (!d) {
          t.log("handlePublish :: received unexpected topic alias. alias: %d", f), Ji(t, "Received a PUBLISH Topic Alias but no Topic Alias Maximum was advertised", r, n);
          return;
        }
        if (i.length === 0) if (f > 0 && f <= 65535) {
          let h = d.getTopicByAlias(f);
          if (h) i = h, e.topic = i, t.log("handlePublish :: topic complemented by alias. topic: %s - alias: %d", i, f);
          else {
            t.log("handlePublish :: unregistered topic alias. alias: %d", f), Ji(t, "Received unregistered Topic Alias", r, n, fS);
            return;
          }
        } else {
          t.log("handlePublish :: topic alias out of range. alias: %d", f), Ji(t, `Received Topic Alias ${f} is outside the valid range 1-65535`, r, n);
          return;
        }
        else if (d.put(i, f)) t.log("handlePublish :: registered topic: %s - alias: %d", i, f);
        else {
          t.log("handlePublish :: topic alias outside the advertised maximum. alias: %d - max: %d", f, d.max), Ji(t, `Received Topic Alias ${f} is outside the advertised Topic Alias Maximum range 1-${d.max}`, r, n);
          return;
        }
      }
    }
    switch (t.log("handlePublish: qos %d", o), o) {
      case 2: {
        c.customHandleAcks(i, s, e, (f, d) => {
          if (typeof f == "number" && (d = f, f = null), f) return Xi(t, f, r);
          if (lp.indexOf(d) === -1) return Xi(t, new Error("Wrong reason code for pubrec"), r);
          if (d) t._sendPacket({ cmd: "pubrec", messageId: u, reasonCode: d }, r);
          else {
            if (!t._trackIncomingQoS2Publish(u, r, n)) return;
            t.incomingStore.put(e, () => {
              t._sendPacket({ cmd: "pubrec", messageId: u }, r);
            });
          }
        });
        break;
      }
      case 1: {
        c.customHandleAcks(i, s, e, (f, d) => {
          if (typeof f == "number" && (d = f, f = null), f) return Xi(t, f, r);
          if (lp.indexOf(d) === -1) return Xi(t, new Error("Wrong reason code for puback"), r);
          if (d) {
            t._sendPacket({ cmd: "puback", messageId: u, reasonCode: d }, r);
            return;
          }
          t.emit("message", i, s, e), t.handleMessage(e, (h) => {
            if (h) return r && r(h);
            t._sendPacket({ cmd: "puback", messageId: u, reasonCode: d }, r);
          });
        });
        break;
      }
      case 0:
        t.emit("message", i, s, e), t.handleMessage(e, r);
        break;
      default:
        t.log("handlePublish: unknown QoS. Doing nothing.");
        break;
    }
  };
  la.default = dS;
});
var fp = H((ca) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(ca, "__esModule", { value: true });
  var Pn = Ot(), Tn = 130, Kr = (t, e, r) => {
    t.log("handleAuth :: %s", e.message), r?.discardParsedPackets(), (!r || r.isCurrent()) && t._cleanUp(true), t.emit("error", e);
  }, hS = (t, e, r) => {
    let { options: n } = t, i = n.protocolVersion, s = i === 5 ? e.reasonCode : e.returnCode;
    if (i !== 5) {
      Kr(t, new Pn.ErrorWithReasonCode(`Protocol error: Auth packets are only supported in MQTT 5. Your version:${i}`, Tn), r);
      return;
    }
    let o = t._authenticationMethod;
    if (!o) {
      Kr(t, new Pn.ErrorWithReasonCode("Protocol error: Auth packet received but enhanced authentication was not requested", Tn), r);
      return;
    }
    if (e.properties?.authenticationMethod !== o) {
      Kr(t, new Pn.ErrorWithReasonCode(`Protocol error: Auth packet Authentication Method does not match the "${o}" sent in CONNECT`, Tn), r);
      return;
    }
    t.handleAuth(e, (u, c) => {
      if (u) {
        Kr(t, u, r);
        return;
      }
      if (s === 0) {
        t.log("handleAuth :: authentication exchange completed successfully");
        return;
      }
      if (s === 24) {
        if (!c) {
          Kr(t, new Pn.ErrorWithReasonCode("Protocol error: No auth packet to continue the authentication exchange", Tn), r);
          return;
        }
        t.reconnecting = false, t._sendPacket(c);
        return;
      }
      Kr(t, new Pn.ErrorWithReasonCode(`Protocol error: Auth packet reason code ${s} is not one a broker may send`, Tn), r);
    });
  };
  ca.default = hS;
});
var On = H((Rt) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(Rt, "__esModule", { value: true });
  Rt.ReasonCodes = void 0;
  var fa = Ot();
  Rt.ReasonCodes = { 0: "", 1: "Unacceptable protocol version", 2: "Identifier rejected", 3: "Server unavailable", 4: "Bad username or password", 5: "Not authorized", 16: "No matching subscribers", 17: "No subscription existed", 128: "Unspecified error", 129: "Malformed Packet", 130: "Protocol Error", 131: "Implementation specific error", 132: "Unsupported Protocol Version", 133: "Client Identifier not valid", 134: "Bad User Name or Password", 135: "Not authorized", 136: "Server unavailable", 137: "Server busy", 138: "Banned", 139: "Server shutting down", 140: "Bad authentication method", 141: "Keep Alive timeout", 142: "Session taken over", 143: "Topic Filter invalid", 144: "Topic Name invalid", 145: "Packet identifier in use", 146: "Packet Identifier not found", 147: "Receive Maximum exceeded", 148: "Topic Alias invalid", 149: "Packet too large", 150: "Message rate too high", 151: "Quota exceeded", 152: "Administrative action", 153: "Payload format invalid", 154: "Retain not supported", 155: "QoS not supported", 156: "Use another server", 157: "Server moved", 158: "Shared Subscriptions not supported", 159: "Connection rate exceeded", 160: "Maximum connect time", 161: "Subscription Identifiers not supported", 162: "Wildcard Subscriptions not supported" };
  var pS = { publish: ["puback", "pubrec", "pubcomp"], pubrel: ["pubcomp"], subscribe: ["suback"], unsubscribe: ["unsuback"] }, gS = (t, e) => {
    let { messageId: r } = e, n = e.cmd, i = null, s = t.outgoing[r], o = s ? s.cb : null, u = null;
    if (!o) {
      t.log("_handleAck :: Server sent an ack in error. Ignoring.");
      return;
    }
    if (!pS[s.cmd]?.includes(n)) {
      t.log("_handleAck :: %s does not answer the pending %s on message id %d. Ignoring.", n, s.cmd, r), t.emit("error", new Error(`Protocol error: ${n} does not answer the ${s.cmd} pending on message id ${r}`));
      return;
    }
    switch (t.log("_handleAck :: packet type", n), n) {
      case "pubcomp":
      case "puback": {
        let c = e.reasonCode;
        c && c > 0 && c !== 16 ? (u = new fa.ErrorWithReasonCode(`Publish error: ${Rt.ReasonCodes[c]}`, c), t._removeOutgoingAndStoreMessage(r, () => {
          o(u, e);
        })) : t._removeOutgoingAndStoreMessage(r, o);
        break;
      }
      case "pubrec": {
        i = { cmd: "pubrel", qos: 2, messageId: r };
        let c = e.reasonCode;
        c && c > 0 && c !== 16 ? (u = new fa.ErrorWithReasonCode(`Publish error: ${Rt.ReasonCodes[c]}`, c), t._removeOutgoingAndStoreMessage(r, () => {
          o(u, e);
        })) : t._sendPacket(i);
        break;
      }
      case "suback": {
        delete t.outgoing[r], t.messageIdProvider.deallocate(r);
        let c = e.granted, f = t.messageIdToTopic[r];
        for (let d = 0; d < c.length; d++) {
          let h = c[d];
          if ((h & 128) !== 0) {
            u = new Error(`Subscribe error: ${Rt.ReasonCodes[h]}`), u.code = h;
            let _ = f?.[d];
            _ !== void 0 && delete t._resubscribeTopics[_];
          }
        }
        delete t.messageIdToTopic[r], t._invokeStoreProcessingQueue(), o(u, e);
        break;
      }
      case "unsuback": {
        delete t.outgoing[r], t.messageIdProvider.deallocate(r), t._invokeStoreProcessingQueue();
        let c = (e.granted ?? []).find((f) => (f & 128) !== 0);
        c !== void 0 && (u = new fa.ErrorWithReasonCode(`Unsubscribe error: ${Rt.ReasonCodes[c]}`, c)), o(u, e);
        break;
      }
      default:
        t.emit("error", new Error("unrecognized packet type"));
    }
    t.disconnecting && Object.keys(t.outgoing).length === 0 && t.emit("outgoingEmpty");
  };
  Rt.default = gS;
});
var yp = H((eo) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(eo, "__esModule", { value: true });
  eo.LRUCache = void 0;
  var Yr = typeof performance == "object" && performance && typeof performance.now == "function" ? performance : Date, hp = /* @__PURE__ */ new Set(), da = typeof L2 == "object" && L2 ? L2 : {}, pp = (t, e, r, n) => {
    typeof da.emitWarning == "function" ? da.emitWarning(t, e, r, n) : console.error(`[${r}] ${e}: ${t}`);
  }, Zi = globalThis.AbortController, dp = globalThis.AbortSignal;
  if (typeof Zi > "u") {
    dp = class {
      onabort;
      _onabort = [];
      reason;
      aborted = false;
      addEventListener(n, i) {
        this._onabort.push(i);
      }
    }, Zi = class {
      constructor() {
        e();
      }
      signal = new dp();
      abort(n) {
        if (!this.signal.aborted) {
          this.signal.reason = n, this.signal.aborted = true;
          for (let i of this.signal._onabort) i(n);
          this.signal.onabort?.(n);
        }
      }
    };
    let t = da.env?.LRU_CACHE_IGNORE_AC_WARNING !== "1", e = () => {
      t && (t = false, pp("AbortController is not defined. If using lru-cache in node 14, load an AbortController polyfill from the `node-abort-controller` package. A minimal polyfill is provided for use by LRUCache.fetch(), but it should not be relied upon in other contexts (eg, passing it to other APIs that use AbortController/AbortSignal might have undesirable effects). You may disable this with LRU_CACHE_IGNORE_AC_WARNING=1 in the env.", "NO_ABORT_CONTROLLER", "ENOTSUP", e));
    };
  }
  var yS = (t) => !hp.has(t), oN = /* @__PURE__ */ Symbol("type"), Xt = (t) => t && t === Math.floor(t) && t > 0 && isFinite(t), gp = (t) => Xt(t) ? t <= Math.pow(2, 8) ? Uint8Array : t <= Math.pow(2, 16) ? Uint16Array : t <= Math.pow(2, 32) ? Uint32Array : t <= Number.MAX_SAFE_INTEGER ? Jr : null : null, Jr = class extends Array {
    constructor(e) {
      super(e), this.fill(0);
    }
  }, ha = class t {
    heap;
    length;
    static #u = false;
    static create(e) {
      let r = gp(e);
      if (!r) return [];
      t.#u = true;
      let n = new t(e, r);
      return t.#u = false, n;
    }
    constructor(e, r) {
      if (!t.#u) throw new TypeError("instantiate Stack using Stack.create(n)");
      this.heap = new r(e), this.length = 0;
    }
    push(e) {
      this.heap[this.length++] = e;
    }
    pop() {
      return this.heap[--this.length];
    }
  }, pa = class t {
    #u;
    #f;
    #g;
    #y;
    #R;
    #k;
    ttl;
    ttlResolution;
    ttlAutopurge;
    updateAgeOnGet;
    updateAgeOnHas;
    allowStale;
    noDisposeOnSet;
    noUpdateTTL;
    maxEntrySize;
    sizeCalculation;
    noDeleteOnFetchRejection;
    noDeleteOnStaleGet;
    allowStaleOnFetchAbort;
    allowStaleOnFetchRejection;
    ignoreFetchAbort;
    #i;
    #b;
    #n;
    #r;
    #e;
    #l;
    #d;
    #a;
    #o;
    #m;
    #s;
    #_;
    #w;
    #h;
    #v;
    #x;
    #c;
    static unsafeExposeInternals(e) {
      return { starts: e.#w, ttls: e.#h, sizes: e.#_, keyMap: e.#n, keyList: e.#r, valList: e.#e, next: e.#l, prev: e.#d, get head() {
        return e.#a;
      }, get tail() {
        return e.#o;
      }, free: e.#m, isBackgroundFetch: (r) => e.#t(r), backgroundFetch: (r, n, i, s) => e.#B(r, n, i, s), moveToTail: (r) => e.#O(r), indexes: (r) => e.#S(r), rindexes: (r) => e.#E(r), isStale: (r) => e.#p(r) };
    }
    get max() {
      return this.#u;
    }
    get maxSize() {
      return this.#f;
    }
    get calculatedSize() {
      return this.#b;
    }
    get size() {
      return this.#i;
    }
    get fetchMethod() {
      return this.#R;
    }
    get memoMethod() {
      return this.#k;
    }
    get dispose() {
      return this.#g;
    }
    get disposeAfter() {
      return this.#y;
    }
    constructor(e) {
      let { max: r = 0, ttl: n, ttlResolution: i = 1, ttlAutopurge: s, updateAgeOnGet: o, updateAgeOnHas: u, allowStale: c, dispose: f, disposeAfter: d, noDisposeOnSet: h, noUpdateTTL: _, maxSize: p = 0, maxEntrySize: I2 = 0, sizeCalculation: S, fetchMethod: b, memoMethod: m, noDeleteOnFetchRejection: w, noDeleteOnStaleGet: R, allowStaleOnFetchRejection: A, allowStaleOnFetchAbort: y, ignoreFetchAbort: O } = e;
      if (r !== 0 && !Xt(r)) throw new TypeError("max option must be a nonnegative integer");
      let v = r ? gp(r) : Array;
      if (!v) throw new Error("invalid max value: " + r);
      if (this.#u = r, this.#f = p, this.maxEntrySize = I2 || this.#f, this.sizeCalculation = S, this.sizeCalculation) {
        if (!this.#f && !this.maxEntrySize) throw new TypeError("cannot set sizeCalculation without setting maxSize or maxEntrySize");
        if (typeof this.sizeCalculation != "function") throw new TypeError("sizeCalculation set to non-function");
      }
      if (m !== void 0 && typeof m != "function") throw new TypeError("memoMethod must be a function if defined");
      if (this.#k = m, b !== void 0 && typeof b != "function") throw new TypeError("fetchMethod must be a function if specified");
      if (this.#R = b, this.#x = !!b, this.#n = /* @__PURE__ */ new Map(), this.#r = new Array(r).fill(void 0), this.#e = new Array(r).fill(void 0), this.#l = new v(r), this.#d = new v(r), this.#a = 0, this.#o = 0, this.#m = ha.create(r), this.#i = 0, this.#b = 0, typeof f == "function" && (this.#g = f), typeof d == "function" ? (this.#y = d, this.#s = []) : (this.#y = void 0, this.#s = void 0), this.#v = !!this.#g, this.#c = !!this.#y, this.noDisposeOnSet = !!h, this.noUpdateTTL = !!_, this.noDeleteOnFetchRejection = !!w, this.allowStaleOnFetchRejection = !!A, this.allowStaleOnFetchAbort = !!y, this.ignoreFetchAbort = !!O, this.maxEntrySize !== 0) {
        if (this.#f !== 0 && !Xt(this.#f)) throw new TypeError("maxSize must be a positive integer if specified");
        if (!Xt(this.maxEntrySize)) throw new TypeError("maxEntrySize must be a positive integer if specified");
        this.#j();
      }
      if (this.allowStale = !!c, this.noDeleteOnStaleGet = !!R, this.updateAgeOnGet = !!o, this.updateAgeOnHas = !!u, this.ttlResolution = Xt(i) || i === 0 ? i : 1, this.ttlAutopurge = !!s, this.ttl = n || 0, this.ttl) {
        if (!Xt(this.ttl)) throw new TypeError("ttl must be a positive integer if specified");
        this.#N();
      }
      if (this.#u === 0 && this.ttl === 0 && this.#f === 0) throw new TypeError("At least one of max, maxSize, or ttl is required");
      if (!this.ttlAutopurge && !this.#u && !this.#f) {
        let B = "LRU_CACHE_UNBOUNDED";
        yS(B) && (hp.add(B), pp("TTL caching without ttlAutopurge, max, or maxSize can result in unbounded memory consumption.", "UnboundedCacheWarning", B, t));
      }
    }
    getRemainingTTL(e) {
      return this.#n.has(e) ? 1 / 0 : 0;
    }
    #N() {
      let e = new Jr(this.#u), r = new Jr(this.#u);
      this.#h = e, this.#w = r, this.#L = (s, o, u = Yr.now()) => {
        if (r[s] = o !== 0 ? u : 0, e[s] = o, o !== 0 && this.ttlAutopurge) {
          let c = setTimeout(() => {
            this.#p(s) && this.#A(this.#r[s], "expire");
          }, o + 1);
          c.unref && c.unref();
        }
      }, this.#P = (s) => {
        r[s] = e[s] !== 0 ? Yr.now() : 0;
      }, this.#I = (s, o) => {
        if (e[o]) {
          let u = e[o], c = r[o];
          if (!u || !c) return;
          s.ttl = u, s.start = c, s.now = n || i();
          let f = s.now - c;
          s.remainingTTL = u - f;
        }
      };
      let n = 0, i = () => {
        let s = Yr.now();
        if (this.ttlResolution > 0) {
          n = s;
          let o = setTimeout(() => n = 0, this.ttlResolution);
          o.unref && o.unref();
        }
        return s;
      };
      this.getRemainingTTL = (s) => {
        let o = this.#n.get(s);
        if (o === void 0) return 0;
        let u = e[o], c = r[o];
        if (!u || !c) return 1 / 0;
        let f = (n || i()) - c;
        return u - f;
      }, this.#p = (s) => {
        let o = r[s], u = e[s];
        return !!u && !!o && (n || i()) - o > u;
      };
    }
    #P = () => {
    };
    #I = () => {
    };
    #L = () => {
    };
    #p = () => false;
    #j() {
      let e = new Jr(this.#u);
      this.#b = 0, this.#_ = e, this.#T = (r) => {
        this.#b -= e[r], e[r] = 0;
      }, this.#q = (r, n, i, s) => {
        if (this.#t(n)) return 0;
        if (!Xt(i)) if (s) {
          if (typeof s != "function") throw new TypeError("sizeCalculation must be a function");
          if (i = s(n, r), !Xt(i)) throw new TypeError("sizeCalculation return invalid (expect positive integer)");
        } else throw new TypeError("invalid size value (must be positive integer). When maxSize or maxEntrySize is used, sizeCalculation or size must be set.");
        return i;
      }, this.#C = (r, n, i) => {
        if (e[r] = n, this.#f) {
          let s = this.#f - e[r];
          for (; this.#b > s; ) this.#M(true);
        }
        this.#b += e[r], i && (i.entrySize = n, i.totalCalculatedSize = this.#b);
      };
    }
    #T = (e) => {
    };
    #C = (e, r, n) => {
    };
    #q = (e, r, n, i) => {
      if (n || i) throw new TypeError("cannot set size without setting maxSize or maxEntrySize on cache");
      return 0;
    };
    *#S({ allowStale: e = this.allowStale } = {}) {
      if (this.#i) for (let r = this.#o; !(!this.#D(r) || ((e || !this.#p(r)) && (yield r), r === this.#a)); ) r = this.#d[r];
    }
    *#E({ allowStale: e = this.allowStale } = {}) {
      if (this.#i) for (let r = this.#a; !(!this.#D(r) || ((e || !this.#p(r)) && (yield r), r === this.#o)); ) r = this.#l[r];
    }
    #D(e) {
      return e !== void 0 && this.#n.get(this.#r[e]) === e;
    }
    *entries() {
      for (let e of this.#S()) this.#e[e] !== void 0 && this.#r[e] !== void 0 && !this.#t(this.#e[e]) && (yield [this.#r[e], this.#e[e]]);
    }
    *rentries() {
      for (let e of this.#E()) this.#e[e] !== void 0 && this.#r[e] !== void 0 && !this.#t(this.#e[e]) && (yield [this.#r[e], this.#e[e]]);
    }
    *keys() {
      for (let e of this.#S()) {
        let r = this.#r[e];
        r !== void 0 && !this.#t(this.#e[e]) && (yield r);
      }
    }
    *rkeys() {
      for (let e of this.#E()) {
        let r = this.#r[e];
        r !== void 0 && !this.#t(this.#e[e]) && (yield r);
      }
    }
    *values() {
      for (let e of this.#S()) this.#e[e] !== void 0 && !this.#t(this.#e[e]) && (yield this.#e[e]);
    }
    *rvalues() {
      for (let e of this.#E()) this.#e[e] !== void 0 && !this.#t(this.#e[e]) && (yield this.#e[e]);
    }
    [Symbol.iterator]() {
      return this.entries();
    }
    [Symbol.toStringTag] = "LRUCache";
    find(e, r = {}) {
      for (let n of this.#S()) {
        let i = this.#e[n], s = this.#t(i) ? i.__staleWhileFetching : i;
        if (s !== void 0 && e(s, this.#r[n], this)) return this.get(this.#r[n], r);
      }
    }
    forEach(e, r = this) {
      for (let n of this.#S()) {
        let i = this.#e[n], s = this.#t(i) ? i.__staleWhileFetching : i;
        s !== void 0 && e.call(r, s, this.#r[n], this);
      }
    }
    rforEach(e, r = this) {
      for (let n of this.#E()) {
        let i = this.#e[n], s = this.#t(i) ? i.__staleWhileFetching : i;
        s !== void 0 && e.call(r, s, this.#r[n], this);
      }
    }
    purgeStale() {
      let e = false;
      for (let r of this.#E({ allowStale: true })) this.#p(r) && (this.#A(this.#r[r], "expire"), e = true);
      return e;
    }
    info(e) {
      let r = this.#n.get(e);
      if (r === void 0) return;
      let n = this.#e[r], i = this.#t(n) ? n.__staleWhileFetching : n;
      if (i === void 0) return;
      let s = { value: i };
      if (this.#h && this.#w) {
        let o = this.#h[r], u = this.#w[r];
        if (o && u) {
          let c = o - (Yr.now() - u);
          s.ttl = c, s.start = Date.now();
        }
      }
      return this.#_ && (s.size = this.#_[r]), s;
    }
    dump() {
      let e = [];
      for (let r of this.#S({ allowStale: true })) {
        let n = this.#r[r], i = this.#e[r], s = this.#t(i) ? i.__staleWhileFetching : i;
        if (s === void 0 || n === void 0) continue;
        let o = { value: s };
        if (this.#h && this.#w) {
          o.ttl = this.#h[r];
          let u = Yr.now() - this.#w[r];
          o.start = Math.floor(Date.now() - u);
        }
        this.#_ && (o.size = this.#_[r]), e.unshift([n, o]);
      }
      return e;
    }
    load(e) {
      this.clear();
      for (let [r, n] of e) {
        if (n.start) {
          let i = Date.now() - n.start;
          n.start = Yr.now() - i;
        }
        this.set(r, n.value, n);
      }
    }
    set(e, r, n = {}) {
      if (r === void 0) return this.delete(e), this;
      let { ttl: i = this.ttl, start: s, noDisposeOnSet: o = this.noDisposeOnSet, sizeCalculation: u = this.sizeCalculation, status: c } = n, { noUpdateTTL: f = this.noUpdateTTL } = n, d = this.#q(e, r, n.size || 0, u);
      if (this.maxEntrySize && d > this.maxEntrySize) return c && (c.set = "miss", c.maxEntrySizeExceeded = true), this.#A(e, "set"), this;
      let h = this.#i === 0 ? void 0 : this.#n.get(e);
      if (h === void 0) h = this.#i === 0 ? this.#o : this.#m.length !== 0 ? this.#m.pop() : this.#i === this.#u ? this.#M(false) : this.#i, this.#r[h] = e, this.#e[h] = r, this.#n.set(e, h), this.#l[this.#o] = h, this.#d[h] = this.#o, this.#o = h, this.#i++, this.#C(h, d, c), c && (c.set = "add"), f = false;
      else {
        this.#O(h);
        let _ = this.#e[h];
        if (r !== _) {
          if (this.#x && this.#t(_)) {
            _.__abortController.abort(new Error("replaced"));
            let { __staleWhileFetching: p } = _;
            p !== void 0 && !o && (this.#v && this.#g?.(p, e, "set"), this.#c && this.#s?.push([p, e, "set"]));
          } else o || (this.#v && this.#g?.(_, e, "set"), this.#c && this.#s?.push([_, e, "set"]));
          if (this.#T(h), this.#C(h, d, c), this.#e[h] = r, c) {
            c.set = "replace";
            let p = _ && this.#t(_) ? _.__staleWhileFetching : _;
            p !== void 0 && (c.oldValue = p);
          }
        } else c && (c.set = "update");
      }
      if (i !== 0 && !this.#h && this.#N(), this.#h && (f || this.#L(h, i, s), c && this.#I(c, h)), !o && this.#c && this.#s) {
        let _ = this.#s, p;
        for (; p = _?.shift(); ) this.#y?.(...p);
      }
      return this;
    }
    pop() {
      try {
        for (; this.#i; ) {
          let e = this.#e[this.#a];
          if (this.#M(true), this.#t(e)) {
            if (e.__staleWhileFetching) return e.__staleWhileFetching;
          } else if (e !== void 0) return e;
        }
      } finally {
        if (this.#c && this.#s) {
          let e = this.#s, r;
          for (; r = e?.shift(); ) this.#y?.(...r);
        }
      }
    }
    #M(e) {
      let r = this.#a, n = this.#r[r], i = this.#e[r];
      return this.#x && this.#t(i) ? i.__abortController.abort(new Error("evicted")) : (this.#v || this.#c) && (this.#v && this.#g?.(i, n, "evict"), this.#c && this.#s?.push([i, n, "evict"])), this.#T(r), e && (this.#r[r] = void 0, this.#e[r] = void 0, this.#m.push(r)), this.#i === 1 ? (this.#a = this.#o = 0, this.#m.length = 0) : this.#a = this.#l[r], this.#n.delete(n), this.#i--, r;
    }
    has(e, r = {}) {
      let { updateAgeOnHas: n = this.updateAgeOnHas, status: i } = r, s = this.#n.get(e);
      if (s !== void 0) {
        let o = this.#e[s];
        if (this.#t(o) && o.__staleWhileFetching === void 0) return false;
        if (this.#p(s)) i && (i.has = "stale", this.#I(i, s));
        else return n && this.#P(s), i && (i.has = "hit", this.#I(i, s)), true;
      } else i && (i.has = "miss");
      return false;
    }
    peek(e, r = {}) {
      let { allowStale: n = this.allowStale } = r, i = this.#n.get(e);
      if (i === void 0 || !n && this.#p(i)) return;
      let s = this.#e[i];
      return this.#t(s) ? s.__staleWhileFetching : s;
    }
    #B(e, r, n, i) {
      let s = r === void 0 ? void 0 : this.#e[r];
      if (this.#t(s)) return s;
      let o = new Zi(), { signal: u } = n;
      u?.addEventListener("abort", () => o.abort(u.reason), { signal: o.signal });
      let c = { signal: o.signal, options: n, context: i }, f = (S, b = false) => {
        let { aborted: m } = o.signal, w = n.ignoreFetchAbort && S !== void 0;
        if (n.status && (m && !b ? (n.status.fetchAborted = true, n.status.fetchError = o.signal.reason, w && (n.status.fetchAbortIgnored = true)) : n.status.fetchResolved = true), m && !w && !b) return h(o.signal.reason);
        let R = p;
        return this.#e[r] === p && (S === void 0 ? R.__staleWhileFetching ? this.#e[r] = R.__staleWhileFetching : this.#A(e, "fetch") : (n.status && (n.status.fetchUpdated = true), this.set(e, S, c.options))), S;
      }, d = (S) => (n.status && (n.status.fetchRejected = true, n.status.fetchError = S), h(S)), h = (S) => {
        let { aborted: b } = o.signal, m = b && n.allowStaleOnFetchAbort, w = m || n.allowStaleOnFetchRejection, R = w || n.noDeleteOnFetchRejection, A = p;
        if (this.#e[r] === p && (!R || A.__staleWhileFetching === void 0 ? this.#A(e, "fetch") : m || (this.#e[r] = A.__staleWhileFetching)), w) return n.status && A.__staleWhileFetching !== void 0 && (n.status.returnedStale = true), A.__staleWhileFetching;
        if (A.__returned === A) throw S;
      }, _ = (S, b) => {
        let m = this.#R?.(e, s, c);
        m && m instanceof Promise && m.then((w) => S(w === void 0 ? void 0 : w), b), o.signal.addEventListener("abort", () => {
          (!n.ignoreFetchAbort || n.allowStaleOnFetchAbort) && (S(void 0), n.allowStaleOnFetchAbort && (S = (w) => f(w, true)));
        });
      };
      n.status && (n.status.fetchDispatched = true);
      let p = new Promise(_).then(f, d), I2 = Object.assign(p, { __abortController: o, __staleWhileFetching: s, __returned: void 0 });
      return r === void 0 ? (this.set(e, I2, { ...c.options, status: void 0 }), r = this.#n.get(e)) : this.#e[r] = I2, I2;
    }
    #t(e) {
      if (!this.#x) return false;
      let r = e;
      return !!r && r instanceof Promise && r.hasOwnProperty("__staleWhileFetching") && r.__abortController instanceof Zi;
    }
    async fetch(e, r = {}) {
      let { allowStale: n = this.allowStale, updateAgeOnGet: i = this.updateAgeOnGet, noDeleteOnStaleGet: s = this.noDeleteOnStaleGet, ttl: o = this.ttl, noDisposeOnSet: u = this.noDisposeOnSet, size: c = 0, sizeCalculation: f = this.sizeCalculation, noUpdateTTL: d = this.noUpdateTTL, noDeleteOnFetchRejection: h = this.noDeleteOnFetchRejection, allowStaleOnFetchRejection: _ = this.allowStaleOnFetchRejection, ignoreFetchAbort: p = this.ignoreFetchAbort, allowStaleOnFetchAbort: I2 = this.allowStaleOnFetchAbort, context: S, forceRefresh: b = false, status: m, signal: w } = r;
      if (!this.#x) return m && (m.fetch = "get"), this.get(e, { allowStale: n, updateAgeOnGet: i, noDeleteOnStaleGet: s, status: m });
      let R = { allowStale: n, updateAgeOnGet: i, noDeleteOnStaleGet: s, ttl: o, noDisposeOnSet: u, size: c, sizeCalculation: f, noUpdateTTL: d, noDeleteOnFetchRejection: h, allowStaleOnFetchRejection: _, allowStaleOnFetchAbort: I2, ignoreFetchAbort: p, status: m, signal: w }, A = this.#n.get(e);
      if (A === void 0) {
        m && (m.fetch = "miss");
        let y = this.#B(e, A, R, S);
        return y.__returned = y;
      } else {
        let y = this.#e[A];
        if (this.#t(y)) {
          let q = n && y.__staleWhileFetching !== void 0;
          return m && (m.fetch = "inflight", q && (m.returnedStale = true)), q ? y.__staleWhileFetching : y.__returned = y;
        }
        let O = this.#p(A);
        if (!b && !O) return m && (m.fetch = "hit"), this.#O(A), i && this.#P(A), m && this.#I(m, A), y;
        let v = this.#B(e, A, R, S), D = v.__staleWhileFetching !== void 0 && n;
        return m && (m.fetch = O ? "stale" : "refresh", D && O && (m.returnedStale = true)), D ? v.__staleWhileFetching : v.__returned = v;
      }
    }
    async forceFetch(e, r = {}) {
      let n = await this.fetch(e, r);
      if (n === void 0) throw new Error("fetch() returned undefined");
      return n;
    }
    memo(e, r = {}) {
      let n = this.#k;
      if (!n) throw new Error("no memoMethod provided to constructor");
      let { context: i, forceRefresh: s, ...o } = r, u = this.get(e, o);
      if (!s && u !== void 0) return u;
      let c = n(e, u, { options: o, context: i });
      return this.set(e, c, o), c;
    }
    get(e, r = {}) {
      let { allowStale: n = this.allowStale, updateAgeOnGet: i = this.updateAgeOnGet, noDeleteOnStaleGet: s = this.noDeleteOnStaleGet, status: o } = r, u = this.#n.get(e);
      if (u !== void 0) {
        let c = this.#e[u], f = this.#t(c);
        return o && this.#I(o, u), this.#p(u) ? (o && (o.get = "stale"), f ? (o && n && c.__staleWhileFetching !== void 0 && (o.returnedStale = true), n ? c.__staleWhileFetching : void 0) : (s || this.#A(e, "expire"), o && n && (o.returnedStale = true), n ? c : void 0)) : (o && (o.get = "hit"), f ? c.__staleWhileFetching : (this.#O(u), i && this.#P(u), c));
      } else o && (o.get = "miss");
    }
    #U(e, r) {
      this.#d[r] = e, this.#l[e] = r;
    }
    #O(e) {
      e !== this.#o && (e === this.#a ? this.#a = this.#l[e] : this.#U(this.#d[e], this.#l[e]), this.#U(this.#o, e), this.#o = e);
    }
    delete(e) {
      return this.#A(e, "delete");
    }
    #A(e, r) {
      let n = false;
      if (this.#i !== 0) {
        let i = this.#n.get(e);
        if (i !== void 0) if (n = true, this.#i === 1) this.#F(r);
        else {
          this.#T(i);
          let s = this.#e[i];
          if (this.#t(s) ? s.__abortController.abort(new Error("deleted")) : (this.#v || this.#c) && (this.#v && this.#g?.(s, e, r), this.#c && this.#s?.push([s, e, r])), this.#n.delete(e), this.#r[i] = void 0, this.#e[i] = void 0, i === this.#o) this.#o = this.#d[i];
          else if (i === this.#a) this.#a = this.#l[i];
          else {
            let o = this.#d[i];
            this.#l[o] = this.#l[i];
            let u = this.#l[i];
            this.#d[u] = this.#d[i];
          }
          this.#i--, this.#m.push(i);
        }
      }
      if (this.#c && this.#s?.length) {
        let i = this.#s, s;
        for (; s = i?.shift(); ) this.#y?.(...s);
      }
      return n;
    }
    clear() {
      return this.#F("delete");
    }
    #F(e) {
      for (let r of this.#E({ allowStale: true })) {
        let n = this.#e[r];
        if (this.#t(n)) n.__abortController.abort(new Error("deleted"));
        else {
          let i = this.#r[r];
          this.#v && this.#g?.(n, i, e), this.#c && this.#s?.push([n, i, e]);
        }
      }
      if (this.#n.clear(), this.#e.fill(void 0), this.#r.fill(void 0), this.#h && this.#w && (this.#h.fill(0), this.#w.fill(0)), this.#_ && this.#_.fill(0), this.#a = 0, this.#o = 0, this.#m.length = 0, this.#b = 0, this.#i = 0, this.#c && this.#s) {
        let r = this.#s, n;
        for (; n = r?.shift(); ) this.#y?.(...n);
      }
    }
  };
  eo.LRUCache = pa;
});
var ya = H((to) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(to, "__esModule", { value: true });
  to.NumberAllocator = void 0;
  var ga = class {
    used;
    min;
    max;
    lowWaterMark;
    constructor(e, r) {
      this.min = e, this.max = r, this.used = /* @__PURE__ */ new Set(), this.lowWaterMark = e;
    }
    firstVacant() {
      if (this.used.size === this.max - this.min + 1) return null;
      for (let e = this.lowWaterMark; e <= this.max; e++) if (!this.used.has(e)) return e;
      return null;
    }
    alloc() {
      if (this.used.size === this.max - this.min + 1) return null;
      for (let e = this.lowWaterMark; e <= this.max; e++) if (!this.used.has(e)) return this.used.add(e), this.lowWaterMark = e + 1, e;
      return null;
    }
    use(e) {
      return e < this.min || e > this.max || this.used.has(e) ? false : (this.used.add(e), true);
    }
    free(e) {
      e < this.min || e > this.max || (this.used.delete(e), e < this.lowWaterMark && (this.lowWaterMark = e));
    }
    clear() {
      this.used.clear(), this.lowWaterMark = this.min;
    }
  };
  to.NumberAllocator = ga;
});
var bp = H((ma) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(ma, "__esModule", { value: true });
  var bS = yp(), mS = ya(), ba = class {
    aliasToTopic;
    topicToAlias;
    max;
    numberAllocator;
    length;
    constructor(e) {
      e > 0 && (this.aliasToTopic = new bS.LRUCache({ max: e }), this.topicToAlias = /* @__PURE__ */ Object.create(null), this.numberAllocator = new mS.NumberAllocator(1, e), this.max = e, this.length = 0);
    }
    put(e, r) {
      if (r === 0 || r > this.max) return false;
      let n = this.aliasToTopic.get(r);
      return n && delete this.topicToAlias[n], this.aliasToTopic.set(r, e), this.topicToAlias[e] = r, this.numberAllocator.use(r), this.length = this.aliasToTopic.size, true;
    }
    getTopicByAlias(e) {
      return this.aliasToTopic.get(e);
    }
    getAliasByTopic(e) {
      let r = this.topicToAlias[e];
      return typeof r < "u" && this.aliasToTopic.get(r), r;
    }
    clear() {
      this.aliasToTopic.clear(), this.topicToAlias = /* @__PURE__ */ Object.create(null), this.numberAllocator.clear(), this.length = 0;
    }
    getLruAlias() {
      let e = this.numberAllocator.firstVacant();
      return e || [...this.aliasToTopic.keys()][this.aliasToTopic.size - 1];
    }
  };
  ma.default = ba;
});
var _p = H((Rn) => {
  "use strict";
  x();
  T();
  P2();
  var _S = Rn && Rn.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(Rn, "__esModule", { value: true });
  var wS = On(), vS = _S(bp()), ro = Ot(), SS = 129, mp = 130, ES = (t) => {
    let e = Object.entries(t ?? {}), r = e.find(([i, s]) => i !== "userProperties" && Array.isArray(s))?.[0];
    if (r) return new ro.ErrorWithReasonCode(`Protocol error: CONNACK property ${r} included more than once`, mp);
    let n = e.find(([, i]) => typeof i == "number" && i < 0)?.[0];
    if (n) return new ro.ErrorWithReasonCode(`Malformed Packet: CONNACK property ${n} cut short`, SS);
  }, AS = (t, e, r) => {
    t.log("_handleConnack");
    let { options: n } = t, s = n.protocolVersion === 5 ? e.reasonCode : e.returnCode;
    if (t.connackReceived) {
      let u = new ro.ErrorWithReasonCode("Protocol error: duplicate CONNACK on the same network connection", mp);
      r?.discardParsedPackets(), t._cleanUp(true), t.emit("error", u);
      return;
    }
    t.connackReceived = true, clearTimeout(t.connackTimer), delete t.topicAliasSend;
    let o = ES(e.properties);
    if (o) {
      t.log("_handleConnack :: %s, reason code %d", o.message, s), r?.discardParsedPackets(), s > 0 && !n.reconnectOnConnackError && (t.reconnectSuppressed = true), t._cleanUp(true), t.emit("error", o);
      return;
    }
    if (t._serverProperties = e.properties, e.properties && e.properties.topicAliasMaximum) {
      if (e.properties.topicAliasMaximum > 65535) {
        r?.discardParsedPackets(), t._cleanUp(true), t.emit("error", new Error("topicAliasMaximum from broker is out of range"));
        return;
      }
      e.properties.topicAliasMaximum > 0 && (t.topicAliasSend = new vS.default(e.properties.topicAliasMaximum));
    }
    if (s === 0) t.reconnecting = false, t._onConnect(e);
    else if (s > 0) {
      t.log("_handleConnack :: connection refused with reason code %d", s);
      let u = new ro.ErrorWithReasonCode(`Connection refused: ${wS.ReasonCodes[s]}`, s);
      r?.discardParsedPackets(), t.reconnectSuppressed = true, t._cleanUp(true);
      try {
        t.emit("error", u);
      } finally {
        n.reconnectOnConnackError && (t.reconnectSuppressed = false, t._setupReconnect());
      }
    }
  };
  Rn.default = AS;
});
var wp = H((_a) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(_a, "__esModule", { value: true });
  var IS = (t, e, r) => {
    t.log("handling pubrel packet");
    let n = typeof r < "u" ? r : t.noop, { messageId: i } = e, s = { cmd: "pubcomp", messageId: i };
    t.incomingStore.get(e, (o, u) => {
      o ? t._sendPacket(s, n) : (t.emit("message", u.topic, u.payload, u), t.handleMessage(u, (c) => {
        if (c) return n(c);
        t.incomingStore.del(u, t.noop), t._releaseIncomingQoS2Publish(i), t._sendPacket(s, n);
      }));
    });
  };
  _a.default = IS;
});
var vp = H((kn) => {
  "use strict";
  x();
  T();
  P2();
  var Cn = kn && kn.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(kn, "__esModule", { value: true });
  var xS = Cn(cp()), PS = Cn(fp()), TS = Cn(_p()), OS = Cn(On()), RS = Cn(wp()), kS = Ot(), CS = (t) => t < 128 ? 1 : t < 16384 ? 2 : t < 2097152 ? 3 : 4, MS = (t) => 1 + CS(t) + t, BS = (t, e, r, n) => {
    let { options: i } = t, s = i.properties?.maximumPacketSize, o = MS(e.length);
    if (i.protocolVersion === 5 && s && s < o) return t.log("_handlePacket :: %s packet of %d bytes exceeds the advertised maximumPacketSize %d", e.cmd, o, s), n?.discardParsedPackets(), t._cleanUp(true), r(), t.emit("error", new kS.ErrorWithReasonCode(`exceeding packets size ${e.cmd}: ${o} bytes, maximumPacketSize is ${s}`, 149)), t;
    switch (t.log("_handlePacket :: emitting packetreceive"), t.emit("packetreceive", e), e.cmd) {
      case "publish":
        (0, xS.default)(t, e, r, n);
        break;
      case "puback":
      case "pubrec":
      case "pubcomp":
      case "suback":
      case "unsuback":
        t.reschedulePing();
        try {
          (0, OS.default)(t, e);
        } finally {
          r();
        }
        break;
      case "pubrel":
        t.reschedulePing(), (0, RS.default)(t, e, r);
        break;
      case "connack":
        try {
          (0, TS.default)(t, e, n);
        } finally {
          r();
        }
        break;
      case "auth":
        t.reschedulePing();
        try {
          (0, PS.default)(t, e, n);
        } finally {
          r();
        }
        break;
      case "pingresp":
        t.log("_handlePacket :: received pingresp"), t.reschedulePing(true), r();
        break;
      case "disconnect":
        t.emit("disconnect", e), r();
        break;
      default:
        t.log("_handlePacket :: unknown command"), r();
        break;
    }
  };
  kn.default = BS;
});
var Sa = H((va) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(va, "__esModule", { value: true });
  var wa = class {
    nextId;
    constructor() {
      this.nextId = Math.max(1, Math.floor(Math.random() * 65535));
    }
    allocate() {
      let e = this.nextId++;
      return this.nextId === 65536 && (this.nextId = 1), e;
    }
    getLastAllocated() {
      return this.nextId === 1 ? 65535 : this.nextId - 1;
    }
    register(e) {
      return true;
    }
    deallocate(e) {
    }
    clear() {
    }
  };
  va.default = wa;
});
var Sp = H((Aa) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(Aa, "__esModule", { value: true });
  var Ea = class {
    aliasToTopic;
    max;
    length;
    constructor(e) {
      this.aliasToTopic = {}, this.max = e;
    }
    put(e, r) {
      return r === 0 || r > this.max ? false : (this.aliasToTopic[r] = e, this.length = Object.keys(this.aliasToTopic).length, true);
    }
    getTopicByAlias(e) {
      return this.aliasToTopic[e];
    }
    clear() {
      this.aliasToTopic = {};
    }
  };
  Aa.default = Ea;
});
var Ep = H((Xr) => {
  "use strict";
  x();
  T();
  P2();
  var NS = Xr && Xr.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(Xr, "__esModule", { value: true });
  Xr.TypedEventEmitter = void 0;
  var LS = NS((Vt(), ge(Wt))), qS = Ot(), no = class {
  };
  Xr.TypedEventEmitter = no;
  (0, qS.applyMixin)(no, LS.default);
});
var Ia = H((io, Ap) => {
  x();
  T();
  P2();
  (function(t, e) {
    typeof io == "object" && typeof Ap < "u" ? e(io) : typeof define == "function" && define.amd ? define(["exports"], e) : (t = typeof globalThis < "u" ? globalThis : t || self, e(t.fastUniqueNumbers = {}));
  })(io, (function(t) {
    "use strict";
    var e = function(_) {
      return function(p) {
        var I2 = _(p);
        return p.add(I2), I2;
      };
    }, r = function(_) {
      return function(p, I2) {
        return _.set(p, I2), I2;
      };
    }, n = Number.MAX_SAFE_INTEGER === void 0 ? 9007199254740991 : Number.MAX_SAFE_INTEGER, i = 536870912, s = i * 2, o = function(_, p) {
      return function(I2) {
        var S = p.get(I2), b = S === void 0 ? I2.size : S < s ? S + 1 : 0;
        if (!I2.has(b)) return _(I2, b);
        if (I2.size < i) {
          for (; I2.has(b); ) b = Math.floor(Math.random() * s);
          return _(I2, b);
        }
        if (I2.size > n) throw new Error("Congratulations, you created a collection of unique numbers which uses all available integers!");
        for (; I2.has(b); ) b = Math.floor(Math.random() * n);
        return _(I2, b);
      };
    }, u = /* @__PURE__ */ new WeakMap(), c = r(u), f = o(c, u), d = e(f);
    t.addUniqueNumber = d, t.generateUniqueNumber = f;
  }));
});
var Mn = H((JL, kt) => {
  x();
  T();
  P2();
  function xa(t) {
    "@babel/helpers - typeof";
    return kt.exports = xa = typeof Symbol == "function" && typeof Symbol.iterator == "symbol" ? function(e) {
      return typeof e;
    } : function(e) {
      return e && typeof Symbol == "function" && e.constructor === Symbol && e !== Symbol.prototype ? "symbol" : typeof e;
    }, kt.exports.__esModule = true, kt.exports.default = kt.exports, xa(t);
  }
  kt.exports = xa, kt.exports.__esModule = true, kt.exports.default = kt.exports;
});
var xp = H((aq, Bn) => {
  x();
  T();
  P2();
  var Ip = Mn().default;
  function DS(t, e) {
    if (Ip(t) != "object" || !t) return t;
    var r = t[Symbol.toPrimitive];
    if (r !== void 0) {
      var n = r.call(t, e || "default");
      if (Ip(n) != "object") return n;
      throw new TypeError("@@toPrimitive must return a primitive value.");
    }
    return (e === "string" ? String : Number)(t);
  }
  Bn.exports = DS, Bn.exports.__esModule = true, Bn.exports.default = Bn.exports;
});
var Pp = H((bq, Nn) => {
  x();
  T();
  P2();
  var US = Mn().default, FS = xp();
  function jS(t) {
    var e = FS(t, "string");
    return US(e) == "symbol" ? e : e + "";
  }
  Nn.exports = jS, Nn.exports.__esModule = true, Nn.exports.default = Nn.exports;
});
var Tp = H((Pq, Ln) => {
  x();
  T();
  P2();
  var $S = Pp();
  function WS(t, e, r) {
    return (e = $S(e)) in t ? Object.defineProperty(t, e, { value: r, enumerable: true, configurable: true, writable: true }) : t[e] = r, t;
  }
  Ln.exports = WS, Ln.exports.__esModule = true, Ln.exports.default = Ln.exports;
});
var Op = H((qq, qn) => {
  x();
  T();
  P2();
  function VS(t) {
    if (Array.isArray(t)) return t;
  }
  qn.exports = VS, qn.exports.__esModule = true, qn.exports.default = qn.exports;
});
var Rp = H((Gq, Dn) => {
  x();
  T();
  P2();
  function HS(t, e) {
    var r = t == null ? null : typeof Symbol < "u" && t[Symbol.iterator] || t["@@iterator"];
    if (r != null) {
      var n, i, s, o, u = [], c = true, f = false;
      try {
        if (s = (r = r.call(t)).next, e === 0) {
          if (Object(r) !== r) return;
          c = false;
        } else for (; !(c = (n = s.call(r)).done) && (u.push(n.value), u.length !== e); c = true) ;
      } catch (d) {
        f = true, i = d;
      } finally {
        try {
          if (!c && r.return != null && (o = r.return(), Object(o) !== o)) return;
        } finally {
          if (f) throw i;
        }
      }
      return u;
    }
  }
  Dn.exports = HS, Dn.exports.__esModule = true, Dn.exports.default = Dn.exports;
});
var kp = H((nD, Un) => {
  x();
  T();
  P2();
  function zS(t, e) {
    (e == null || e > t.length) && (e = t.length);
    for (var r = 0, n = Array(e); r < e; r++) n[r] = t[r];
    return n;
  }
  Un.exports = zS, Un.exports.__esModule = true, Un.exports.default = Un.exports;
});
var Mp = H((hD, Fn) => {
  x();
  T();
  P2();
  var Cp = kp();
  function GS(t, e) {
    if (t) {
      if (typeof t == "string") return Cp(t, e);
      var r = {}.toString.call(t).slice(8, -1);
      return r === "Object" && t.constructor && (r = t.constructor.name), r === "Map" || r === "Set" ? Array.from(t) : r === "Arguments" || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(r) ? Cp(t, e) : void 0;
    }
  }
  Fn.exports = GS, Fn.exports.__esModule = true, Fn.exports.default = Fn.exports;
});
var Bp = H((ED, jn) => {
  x();
  T();
  P2();
  function QS() {
    throw new TypeError(`Invalid attempt to destructure non-iterable instance.
In order to be iterable, non-array objects must have a [Symbol.iterator]() method.`);
  }
  jn.exports = QS, jn.exports.__esModule = true, jn.exports.default = jn.exports;
});
var Np = H((MD, $n) => {
  x();
  T();
  P2();
  var KS = Op(), YS = Rp(), JS = Mp(), XS = Bp();
  function ZS(t, e) {
    return KS(t) || YS(t, e) || JS(t, e) || XS();
  }
  $n.exports = ZS, $n.exports.__esModule = true, $n.exports.default = $n.exports;
});
var qp = H((WD, Wn) => {
  x();
  T();
  P2();
  function Lp(t, e, r, n, i, s, o) {
    try {
      var u = t[s](o), c = u.value;
    } catch (f) {
      return void r(f);
    }
    u.done ? e(c) : Promise.resolve(c).then(n, i);
  }
  function eE(t) {
    return function() {
      var e = this, r = arguments;
      return new Promise(function(n, i) {
        var s = t.apply(e, r);
        function o(c) {
          Lp(s, n, i, o, u, "next", c);
        }
        function u(c) {
          Lp(s, n, i, o, u, "throw", c);
        }
        o(void 0);
      });
    };
  }
  Wn.exports = eE, Wn.exports.__esModule = true, Wn.exports.default = Wn.exports;
});
var Pa = H((ZD, Vn) => {
  x();
  T();
  P2();
  function tE(t, e) {
    this.v = t, this.k = e;
  }
  Vn.exports = tE, Vn.exports.__esModule = true, Vn.exports.default = Vn.exports;
});
var Ta = H((lU, Ct) => {
  x();
  T();
  P2();
  function oo(t, e, r, n) {
    var i = Object.defineProperty;
    try {
      i({}, "", {});
    } catch {
      i = 0;
    }
    Ct.exports = oo = function(o, u, c, f) {
      function d(h, _) {
        oo(o, h, function(p) {
          return this._invoke(h, _, p);
        });
      }
      u ? i ? i(o, u, { value: c, enumerable: !f, configurable: !f, writable: !f }) : o[u] = c : (d("next", 0), d("throw", 1), d("return", 2));
    }, Ct.exports.__esModule = true, Ct.exports.default = Ct.exports, oo(t, e, r, n);
  }
  Ct.exports = oo, Ct.exports.__esModule = true, Ct.exports.default = Ct.exports;
});
var Oa = H((_U, Mt) => {
  x();
  T();
  P2();
  var bt = Ta();
  function Dp() {
    var t, e, r = typeof Symbol == "function" ? Symbol : {}, n = r.iterator || "@@iterator", i = r.toStringTag || "@@toStringTag";
    function s(p, I2, S, b) {
      var m = I2 && I2.prototype instanceof u ? I2 : u, w = Object.create(m.prototype);
      return bt(w, "_invoke", (function(R, A, y) {
        var O, v, B, D = 0, q = y || [], K = false, U = { p: 0, n: 0, v: t, a: W, f: W.bind(t, 4), d: function(J, ee) {
          return O = J, v = 0, B = t, U.n = ee, o;
        } };
        function W(G2, J) {
          for (v = G2, B = J, e = 0; !K && D && !ee && e < q.length; e++) {
            var ee, z = q[e], V = U.p, te = z[2];
            G2 > 3 ? (ee = te === J) && (B = z[(v = z[4]) ? 5 : (v = 3, 3)], z[4] = z[5] = t) : z[0] <= V && ((ee = G2 < 2 && V < z[1]) ? (v = 0, U.v = J, U.n = z[1]) : V < te && (ee = G2 < 3 || z[0] > J || J > te) && (z[4] = G2, z[5] = J, U.n = te, v = 0));
          }
          if (ee || G2 > 1) return o;
          throw K = true, J;
        }
        return function(G2, J, ee) {
          if (D > 1) throw TypeError("Generator is already running");
          for (K && J === 1 && W(J, ee), v = J, B = ee; (e = v < 2 ? t : B) || !K; ) {
            O || (v ? v < 3 ? (v > 1 && (U.n = -1), W(v, B)) : U.n = B : U.v = B);
            try {
              if (D = 2, O) {
                if (v || (G2 = "next"), e = O[G2]) {
                  if (!(e = e.call(O, B))) throw TypeError("iterator result is not an object");
                  if (!e.done) return e;
                  B = e.value, v < 2 && (v = 0);
                } else v === 1 && (e = O.return) && e.call(O), v < 2 && (B = TypeError("The iterator does not provide a '" + G2 + "' method"), v = 1);
                O = t;
              } else if ((e = (K = U.n < 0) ? B : R.call(A, U)) !== o) break;
            } catch (z) {
              O = t, v = 1, B = z;
            } finally {
              D = 1;
            }
          }
          return { value: e, done: K };
        };
      })(p, S, b), true), w;
    }
    var o = {};
    function u() {
    }
    function c() {
    }
    function f() {
    }
    e = Object.getPrototypeOf;
    var d = [][n] ? e(e([][n]())) : (bt(e = {}, n, function() {
      return this;
    }), e), h = f.prototype = u.prototype = Object.create(d);
    function _(p) {
      return Object.setPrototypeOf ? Object.setPrototypeOf(p, f) : (p.__proto__ = f, bt(p, i, "GeneratorFunction")), p.prototype = Object.create(h), p;
    }
    return c.prototype = f, bt(h, "constructor", f), bt(f, "constructor", c), c.displayName = "GeneratorFunction", bt(f, i, "GeneratorFunction"), bt(h), bt(h, i, "Generator"), bt(h, n, function() {
      return this;
    }), bt(h, "toString", function() {
      return "[object Generator]";
    }), (Mt.exports = Dp = function() {
      return { w: s, m: _ };
    }, Mt.exports.__esModule = true, Mt.exports.default = Mt.exports)();
  }
  Mt.exports = Dp, Mt.exports.__esModule = true, Mt.exports.default = Mt.exports;
});
var Ca = H((OU, Hn) => {
  x();
  T();
  P2();
  var rE = Pa(), Ra = Ta();
  function ka(t, e) {
    function r(i, s, o, u) {
      try {
        var c = t[i](s), f = c.value;
        return f instanceof rE ? e.resolve(f.v).then(function(d) {
          r("next", d, o, u);
        }, function(d) {
          r("throw", d, o, u);
        }) : e.resolve(f).then(function(d) {
          c.value = d, o(c);
        }, function(d) {
          return r("throw", d, o, u);
        });
      } catch (d) {
        u(d);
      }
    }
    var n;
    this.next || (Ra(ka.prototype), Ra(ka.prototype, typeof Symbol == "function" && Symbol.asyncIterator || "@asyncIterator", function() {
      return this;
    })), Ra(this, "_invoke", function(i, s, o) {
      function u() {
        return new e(function(c, f) {
          r(i, o, c, f);
        });
      }
      return n = n ? n.then(u, u) : u();
    }, true);
  }
  Hn.exports = ka, Hn.exports.__esModule = true, Hn.exports.default = Hn.exports;
});
var Ma = H((UU, zn) => {
  x();
  T();
  P2();
  var nE = Oa(), iE = Ca();
  function oE(t, e, r, n, i) {
    return new iE(nE().w(t, e, r, n), i || Promise);
  }
  zn.exports = oE, zn.exports.__esModule = true, zn.exports.default = zn.exports;
});
var Up = H((KU, Gn) => {
  x();
  T();
  P2();
  var sE = Ma();
  function aE(t, e, r, n, i) {
    var s = sE(t, e, r, n, i);
    return s.next().then(function(o) {
      return o.done ? o.value : s.next();
    });
  }
  Gn.exports = aE, Gn.exports.__esModule = true, Gn.exports.default = Gn.exports;
});
var Fp = H((o3, Qn) => {
  x();
  T();
  P2();
  function uE(t) {
    var e = Object(t), r = [];
    for (var n in e) r.unshift(n);
    return function i() {
      for (; r.length; ) if ((n = r.pop()) in e) return i.value = n, i.done = false, i;
      return i.done = true, i;
    };
  }
  Qn.exports = uE, Qn.exports.__esModule = true, Qn.exports.default = Qn.exports;
});
var jp = H((g3, Kn) => {
  x();
  T();
  P2();
  var lE = Mn().default;
  function cE(t) {
    if (t != null) {
      var e = t[typeof Symbol == "function" && Symbol.iterator || "@@iterator"], r = 0;
      if (e) return e.call(t);
      if (typeof t.next == "function") return t;
      if (!isNaN(t.length)) return { next: function() {
        return t && r >= t.length && (t = void 0), { value: t && t[r++], done: !t };
      } };
    }
    throw new TypeError(lE(t) + " is not iterable");
  }
  Kn.exports = cE, Kn.exports.__esModule = true, Kn.exports.default = Kn.exports;
});
var Wp = H((I3, Bt) => {
  x();
  T();
  P2();
  var fE = Pa(), dE = Oa(), hE = Up(), pE = Ma(), gE = Ca(), yE = Fp(), $p = jp();
  function Ba() {
    "use strict";
    var t = dE(), e = t.m(Ba), r = (Object.getPrototypeOf ? Object.getPrototypeOf(e) : e.__proto__).constructor;
    function n(o) {
      var u = typeof o == "function" && o.constructor;
      return !!u && (u === r || (u.displayName || u.name) === "GeneratorFunction");
    }
    var i = { throw: 1, return: 2, break: 3, continue: 3 };
    function s(o) {
      var u, c;
      return function(f) {
        u || (u = { stop: function() {
          return c(f.a, 2);
        }, catch: function() {
          return f.v;
        }, abrupt: function(h, _) {
          return c(f.a, i[h], _);
        }, delegateYield: function(h, _, p) {
          return u.resultName = _, c(f.d, $p(h), p);
        }, finish: function(h) {
          return c(f.f, h);
        } }, c = function(h, _, p) {
          f.p = u.prev, f.n = u.next;
          try {
            return h(_, p);
          } finally {
            u.next = f.n;
          }
        }), u.resultName && (u[u.resultName] = f.v, u.resultName = void 0), u.sent = f.v, u.next = f.n;
        try {
          return o.call(this, u);
        } finally {
          f.p = u.prev, f.n = u.next;
        }
      };
    }
    return (Bt.exports = Ba = function() {
      return { wrap: function(c, f, d, h) {
        return t.w(s(c), f, d, h && h.reverse());
      }, isGeneratorFunction: n, mark: t.m, awrap: function(c, f) {
        return new fE(c, f);
      }, AsyncIterator: gE, async: function(c, f, d, h, _) {
        return (n(f) ? pE : hE)(s(c), f, d, h, _);
      }, keys: yE, values: $p };
    }, Bt.exports.__esModule = true, Bt.exports.default = Bt.exports)();
  }
  Bt.exports = Ba, Bt.exports.__esModule = true, Bt.exports.default = Bt.exports;
});
var Hp = H((N3, Vp) => {
  x();
  T();
  P2();
  var so = Wp()();
  Vp.exports = so;
  try {
    regeneratorRuntime = so;
  } catch {
    typeof globalThis == "object" ? globalThis.regeneratorRuntime = so : Function("r", "regeneratorRuntime = r")(so);
  }
});
var Gp = H((ao, zp) => {
  x();
  T();
  P2();
  (function(t, e) {
    typeof ao == "object" && typeof zp < "u" ? e(ao, Ia(), Tp(), Np(), qp(), Hp()) : typeof define == "function" && define.amd ? define(["exports", "fast-unique-numbers", "@babel/runtime/helpers/defineProperty", "@babel/runtime/helpers/slicedToArray", "@babel/runtime/helpers/asyncToGenerator", "@babel/runtime/regenerator"], e) : (t = typeof globalThis < "u" ? globalThis : t || self, e(t.brokerFactory = {}, t.fastUniqueNumbers, t._defineProperty, t._slicedToArray, t._asyncToGenerator, t._regeneratorRuntime));
  })(ao, (function(t, e, r, n, i, s) {
    "use strict";
    function o(S, b) {
      var m = Object.keys(S);
      if (Object.getOwnPropertySymbols) {
        var w = Object.getOwnPropertySymbols(S);
        b && (w = w.filter(function(R) {
          return Object.getOwnPropertyDescriptor(S, R).enumerable;
        })), m.push.apply(m, w);
      }
      return m;
    }
    function u(S) {
      for (var b = 1; b < arguments.length; b++) {
        var m = arguments[b] != null ? arguments[b] : {};
        b % 2 ? o(Object(m), true).forEach(function(w) {
          r(S, w, m[w]);
        }) : Object.getOwnPropertyDescriptors ? Object.defineProperties(S, Object.getOwnPropertyDescriptors(m)) : o(Object(m)).forEach(function(w) {
          Object.defineProperty(S, w, Object.getOwnPropertyDescriptor(m, w));
        });
      }
      return S;
    }
    var c = function(b, m, w, R) {
      return function(A) {
        var y = m(A);
        return function(O) {
          var v = b(O);
          O.addEventListener("message", function(ee) {
            var z = ee.data, V = z.id;
            if (V !== null && v.has(V)) {
              var te = v.get(V), Y = te.reject, X = te.resolve;
              v.delete(V), z.error === void 0 ? X(z.result) : Y(new Error(z.error.message));
            }
          }), R(O) && O.start();
          for (var B = function(z) {
            var V = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : null, te = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : [];
            return new Promise(function(Y, X) {
              var ce = w(v);
              v.set(ce, { reject: X, resolve: Y }), V === null ? O.postMessage({ id: ce, method: z }, te) : O.postMessage({ id: ce, method: z, params: V }, te);
            });
          }, D = function(z, V) {
            var te = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : [];
            O.postMessage({ id: null, method: z, params: V }, te);
          }, q = {}, K = 0, U = Object.entries(y); K < U.length; K++) {
            var W = n(U[K], 2), G2 = W[0], J = W[1];
            q = u(u({}, q), {}, r({}, G2, J({ call: B, notify: D })));
          }
          return u({}, q);
        };
      };
    }, f = function(b) {
      return function(m) {
        if (b.has(m)) return b.get(m);
        var w = /* @__PURE__ */ new Map();
        return b.set(m, w), w;
      };
    };
    function d(S, b) {
      var m = Object.keys(S);
      if (Object.getOwnPropertySymbols) {
        var w = Object.getOwnPropertySymbols(S);
        b && (w = w.filter(function(R) {
          return Object.getOwnPropertyDescriptor(S, R).enumerable;
        })), m.push.apply(m, w);
      }
      return m;
    }
    function h(S) {
      for (var b = 1; b < arguments.length; b++) {
        var m = arguments[b] != null ? arguments[b] : {};
        b % 2 ? d(Object(m), true).forEach(function(w) {
          r(S, w, m[w]);
        }) : Object.getOwnPropertyDescriptors ? Object.defineProperties(S, Object.getOwnPropertyDescriptors(m)) : d(Object(m)).forEach(function(w) {
          Object.defineProperty(S, w, Object.getOwnPropertyDescriptor(m, w));
        });
      }
      return S;
    }
    var _ = function(b) {
      return function(m) {
        return h(h({}, m), {}, { connect: function(R) {
          var A = R.call;
          return i(s.mark(function y() {
            var O, v, B, D;
            return s.wrap(function(q) {
              for (; ; ) switch (q.prev = q.next) {
                case 0:
                  return O = new MessageChannel(), v = O.port1, B = O.port2, q.next = 1, A("connect", { port: v }, [v]);
                case 1:
                  return D = q.sent, b.set(B, D), q.abrupt("return", B);
                case 2:
                case "end":
                  return q.stop();
              }
            }, y);
          }));
        }, disconnect: function(R) {
          var A = R.call;
          return (function() {
            var y = i(s.mark(function O(v) {
              var B;
              return s.wrap(function(D) {
                for (; ; ) switch (D.prev = D.next) {
                  case 0:
                    if (B = b.get(v), B !== void 0) {
                      D.next = 1;
                      break;
                    }
                    throw new Error("The given port is not connected.");
                  case 1:
                    return D.next = 2, A("disconnect", { portId: B });
                  case 2:
                  case "end":
                    return D.stop();
                }
              }, O);
            }));
            return function(O) {
              return y.apply(this, arguments);
            };
          })();
        }, isSupported: function(R) {
          var A = R.call;
          return function() {
            return A("isSupported");
          };
        } });
      };
    }, p = function(b) {
      return typeof b.start == "function";
    }, I2 = c(f(/* @__PURE__ */ new WeakMap()), _(/* @__PURE__ */ new WeakMap()), e.generateUniqueNumber, p);
    t.createBroker = I2;
  }));
});
var Kp = H((uo, Qp) => {
  x();
  T();
  P2();
  (function(t, e) {
    typeof uo == "object" && typeof Qp < "u" ? e(uo, Gp(), Ia(), Mn()) : typeof define == "function" && define.amd ? define(["exports", "broker-factory", "fast-unique-numbers", "@babel/runtime/helpers/typeof"], e) : (t = typeof globalThis < "u" ? globalThis : t || self, e(t.workerTimersBroker = {}, t.brokerFactory, t.fastUniqueNumbers, t._typeof));
  })(uo, (function(t, e, r, n) {
    "use strict";
    var i = function(m) {
      return function(w) {
        return function(R) {
          n(m.get(R)) === "symbol" && (m.set(R, null), w(R).then(function() {
            m.delete(R);
          }));
        };
      };
    }, s = function(m) {
      return function(w) {
        return function(R) {
          n(m.get(R)) === "symbol" && (m.set(R, null), w(R).then(function() {
            m.delete(R);
          }));
        };
      };
    }, o = function(m, w) {
      return function(R) {
        return function(A) {
          for (var y = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : 0, O = arguments.length, v = new Array(O > 2 ? O - 2 : 0), B = 2; B < O; B++) v[B - 2] = arguments[B];
          var D = /* @__PURE__ */ Symbol(), q = m(w);
          w.set(q, D);
          var K = function() {
            return R(y, q).then(function() {
              var W = w.get(q);
              if (W === void 0) throw new Error("The timer is in an undefined state.");
              W === D && (A.apply(void 0, v), w.get(q) === D && K());
            });
          };
          return K(), q;
        };
      };
    }, u = function(m, w) {
      return function(R) {
        return function(A) {
          for (var y = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : 0, O = arguments.length, v = new Array(O > 2 ? O - 2 : 0), B = 2; B < O; B++) v[B - 2] = arguments[B];
          var D = /* @__PURE__ */ Symbol(), q = m(w);
          return w.set(q, D), R(y, q).then(function() {
            var K = w.get(q);
            if (K === void 0) throw new Error("The timer is in an undefined state.");
            K === D && (w.delete(q), A.apply(void 0, v));
          }), q;
        };
      };
    }, c = /* @__PURE__ */ new Map([[0, null]]), f = /* @__PURE__ */ new Map([[0, null]]), d = i(c), h = s(f), _ = o(r.generateUniqueNumber, c), p = u(r.generateUniqueNumber, f), I2 = e.createBroker({ clearInterval: function(m) {
      var w = m.call;
      return d(function(R) {
        return w("clear", { timerId: R, timerType: "interval" });
      });
    }, clearTimeout: function(m) {
      var w = m.call;
      return h(function(R) {
        return w("clear", { timerId: R, timerType: "timeout" });
      });
    }, setInterval: function(m) {
      var w = m.call;
      return _(function(R, A) {
        return w("set", { delay: R, now: performance.timeOrigin + performance.now(), timerId: A, timerType: "interval" });
      });
    }, setTimeout: function(m) {
      var w = m.call;
      return p(function(R, A) {
        return w("set", { delay: R, now: performance.timeOrigin + performance.now(), timerId: A, timerType: "timeout" });
      });
    } }), S = function(m) {
      var w = new Worker(m);
      return I2(w);
    };
    t.load = S, t.wrap = I2;
  }));
});
var Jp = H((lo, Yp) => {
  x();
  T();
  P2();
  (function(t, e) {
    typeof lo == "object" && typeof Yp < "u" ? e(lo, Kp()) : typeof define == "function" && define.amd ? define(["exports", "worker-timers-broker"], e) : (t = typeof globalThis < "u" ? globalThis : t || self, e(t.workerTimers = {}, t.workerTimersBroker));
  })(lo, (function(t, e) {
    "use strict";
    var r = function(d, h) {
      var _ = null;
      return function() {
        if (_ !== null) return _;
        var p = new Blob([h], { type: "application/javascript; charset=utf-8" }), I2 = URL.createObjectURL(p);
        return _ = d(I2), setTimeout(function() {
          return URL.revokeObjectURL(I2);
        }), _;
      };
    }, n = `(()=>{var e={389(e,t){!function(e){"use strict";var t=function(e){return function(t){var r=e(t);return t.add(r),r}},r=function(e){return function(t,r){return e.set(t,r),r}},n=void 0===Number.MAX_SAFE_INTEGER?9007199254740991:Number.MAX_SAFE_INTEGER,o=536870912,u=2*o,a=function(e,t){return function(r){var a=t.get(r),i=void 0===a?r.size:a<u?a+1:0;if(!r.has(i))return e(r,i);if(r.size<o){for(;r.has(i);)i=Math.floor(Math.random()*u);return e(r,i)}if(r.size>n)throw new Error("Congratulations, you created a collection of unique numbers which uses all available integers!");for(;r.has(i);)i=Math.floor(Math.random()*n);return e(r,i)}},i=new WeakMap,s=r(i),c=a(s,i),f=t(c);e.addUniqueNumber=f,e.generateUniqueNumber=c}(t)},623(e,t,r){!function(e,t,r,n,o){"use strict";var u={INTERNAL_ERROR:-32603,INVALID_PARAMS:-32602,METHOD_NOT_FOUND:-32601},a=function(e,t){return Object.assign(new Error(e),{status:t})},i=function(e){return a('The requested method called "'.concat(e,'" is not supported.'),u.METHOD_NOT_FOUND)},s=function(e){return a('The handler of the method called "'.concat(e,'" returned no required result.'),u.INTERNAL_ERROR)},c=function(e){return a('The handler of the method called "'.concat(e,'" returned an unexpected result.'),u.INTERNAL_ERROR)},f=function(e){return a('The specified parameter called "portId" with the given value "'.concat(e,'" does not identify a port connected to this worker.'),u.INVALID_PARAMS)},l=function(e,n){return function(){var o=t(r.mark(function t(o){var u,a,f,l,p,d,v,x,y,b,h,m,_,g,w;return r.wrap(function(t){for(;;)switch(t.prev=t.next){case 0:if(u=o.data,a=u.id,f=u.method,l=u.params,p=n[f],t.prev=1,void 0!==p){t.next=2;break}throw i(f);case 2:if(void 0!==(d=void 0===l?p():p(l))){t.next=3;break}throw s(f);case 3:if(!(d instanceof Promise)){t.next=5;break}return t.next=4,d;case 4:g=t.sent,t.next=6;break;case 5:g=d;case 6:if(v=g,null!==a){t.next=8;break}if(void 0===v.result){t.next=7;break}throw c(f);case 7:t.next=10;break;case 8:if(void 0!==v.result){t.next=9;break}throw c(f);case 9:x=v.result,y=v.transferables,b=void 0===y?[]:y,e.postMessage({id:a,result:x},b);case 10:t.next=12;break;case 11:t.prev=11,w=t.catch(1),h=w.message,m=w.status,_=void 0===m?-32603:m,e.postMessage({error:{code:_,message:h},id:a});case 12:case"end":return t.stop()}},t,null,[[1,11]])}));return function(e){return o.apply(this,arguments)}}()},p=function(){return new Promise(function(e){var t=new ArrayBuffer(0),r=new MessageChannel,n=r.port1,o=r.port2;n.onmessage=function(t){var r=t.data;return e(null!==r)},o.postMessage(t,[t])})};function d(e,t){var r=Object.keys(e);if(Object.getOwnPropertySymbols){var n=Object.getOwnPropertySymbols(e);t&&(n=n.filter(function(t){return Object.getOwnPropertyDescriptor(e,t).enumerable})),r.push.apply(r,n)}return r}function v(e){for(var t=1;t<arguments.length;t++){var r=null!=arguments[t]?arguments[t]:{};t%2?d(Object(r),!0).forEach(function(t){n(e,t,r[t])}):Object.getOwnPropertyDescriptors?Object.defineProperties(e,Object.getOwnPropertyDescriptors(r)):d(Object(r)).forEach(function(t){Object.defineProperty(e,t,Object.getOwnPropertyDescriptor(r,t))})}return e}var x=new Map,y=function(e,n,u){return v(v({},n),{},{connect:function(t){var r=t.port;r.start();var u=e(r,n),a=o.generateUniqueNumber(x);return x.set(a,function(){u(),r.close(),x.delete(a)}),{result:a}},disconnect:function(e){var t=e.portId,r=x.get(t);if(void 0===r)throw f(t);return r(),{result:null}},isSupported:function(){var e=t(r.mark(function e(){var t,n,o;return r.wrap(function(e){for(;;)switch(e.prev=e.next){case 0:return e.next=1,p();case 1:if(!e.sent){e.next=5;break}if(!((t=u())instanceof Promise)){e.next=3;break}return e.next=2,t;case 2:o=e.sent,e.next=4;break;case 3:o=t;case 4:return n=o,e.abrupt("return",{result:n});case 5:return e.abrupt("return",{result:!1});case 6:case"end":return e.stop()}},e)}));function n(){return e.apply(this,arguments)}return n}()})},b=function(e,t){var r=y(b,t,arguments.length>2&&void 0!==arguments[2]?arguments[2]:function(){return!0}),n=l(e,r);return e.addEventListener("message",n),function(){return e.removeEventListener("message",n)}};e.createWorker=b,e.isSupported=p}(t,r(293),r(756),r(693),r(389))},472(e,t,r){!function(e,t,r,n){"use strict";var o=function(e,t){return function(r){var o=t.get(r);if(void 0===o)return Promise.resolve(!1);var u=n(o,2),a=u[0],i=u[1];return e(a),t.delete(r),i(!1),Promise.resolve(!0)}},u=function(e,t){var r=function(n,o,u,a){var i=n-e.now();i>0?o.set(a,[t(r,i,n,o,u,a),u]):(o.delete(a),u(!0))};return r},a=function(e,t,r,n){return function(o,u,a){var i=o+u-t.timeOrigin,s=i-t.now();return new Promise(function(t){e.set(a,[r(n,s,i,e,t,a),t])})}},i=new Map,s=o(globalThis.clearTimeout,i),c=new Map,f=o(globalThis.clearTimeout,c),l=u(performance,globalThis.setTimeout),p=a(i,performance,globalThis.setTimeout,l),d=a(c,performance,globalThis.setTimeout,l);r.createWorker(self,{clear:function(){var r=e(t.mark(function e(r){var n,o,u;return t.wrap(function(e){for(;;)switch(e.prev=e.next){case 0:return n=r.timerId,o=r.timerType,e.next=1,"interval"===o?s(n):f(n);case 1:return u=e.sent,e.abrupt("return",{result:u});case 2:case"end":return e.stop()}},e)}));function n(e){return r.apply(this,arguments)}return n}(),set:function(){var r=e(t.mark(function e(r){var n,o,u,a,i;return t.wrap(function(e){for(;;)switch(e.prev=e.next){case 0:return n=r.delay,o=r.now,u=r.timerId,a=r.timerType,e.next=1,("interval"===a?p:d)(n,o,u);case 1:return i=e.sent,e.abrupt("return",{result:i});case 2:case"end":return e.stop()}},e)}));function n(e){return r.apply(this,arguments)}return n}()})}(r(293),r(756),r(623),r(715))},172(e){e.exports=function(e,t){this.v=e,this.k=t},e.exports.__esModule=!0,e.exports.default=e.exports},79(e){e.exports=function(e,t){(null==t||t>e.length)&&(t=e.length);for(var r=0,n=Array(t);r<t;r++)n[r]=e[r];return n},e.exports.__esModule=!0,e.exports.default=e.exports},987(e){e.exports=function(e){if(Array.isArray(e))return e},e.exports.__esModule=!0,e.exports.default=e.exports},293(e){function t(e,t,r,n,o,u,a){try{var i=e[u](a),s=i.value}catch(e){return void r(e)}i.done?t(s):Promise.resolve(s).then(n,o)}e.exports=function(e){return function(){var r=this,n=arguments;return new Promise(function(o,u){var a=e.apply(r,n);function i(e){t(a,o,u,i,s,"next",e)}function s(e){t(a,o,u,i,s,"throw",e)}i(void 0)})}},e.exports.__esModule=!0,e.exports.default=e.exports},693(e,t,r){var n=r(736);e.exports=function(e,t,r){return(t=n(t))in e?Object.defineProperty(e,t,{value:r,enumerable:!0,configurable:!0,writable:!0}):e[t]=r,e},e.exports.__esModule=!0,e.exports.default=e.exports},156(e){e.exports=function(e,t){var r=null==e?null:"undefined"!=typeof Symbol&&e[Symbol.iterator]||e["@@iterator"];if(null!=r){var n,o,u,a,i=[],s=!0,c=!1;try{if(u=(r=r.call(e)).next,0===t){if(Object(r)!==r)return;s=!1}else for(;!(s=(n=u.call(r)).done)&&(i.push(n.value),i.length!==t);s=!0);}catch(e){c=!0,o=e}finally{try{if(!s&&null!=r.return&&(a=r.return(),Object(a)!==a))return}finally{if(c)throw o}}return i}},e.exports.__esModule=!0,e.exports.default=e.exports},752(e){e.exports=function(){throw new TypeError("Invalid attempt to destructure non-iterable instance.\\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method.")},e.exports.__esModule=!0,e.exports.default=e.exports},993(e,t,r){var n=r(546);function o(){var t,r,u="function"==typeof Symbol?Symbol:{},a=u.iterator||"@@iterator",i=u.toStringTag||"@@toStringTag";function s(e,o,u,a){var i=o&&o.prototype instanceof f?o:f,s=Object.create(i.prototype);return n(s,"_invoke",function(e,n,o){var u,a,i,s=0,f=o||[],l=!1,p={p:0,n:0,v:t,a:d,f:d.bind(t,4),d:function(e,r){return u=e,a=0,i=t,p.n=r,c}};function d(e,n){for(a=e,i=n,r=0;!l&&s&&!o&&r<f.length;r++){var o,u=f[r],d=p.p,v=u[2];e>3?(o=v===n)&&(i=u[(a=u[4])?5:(a=3,3)],u[4]=u[5]=t):u[0]<=d&&((o=e<2&&d<u[1])?(a=0,p.v=n,p.n=u[1]):d<v&&(o=e<3||u[0]>n||n>v)&&(u[4]=e,u[5]=n,p.n=v,a=0))}if(o||e>1)return c;throw l=!0,n}return function(o,f,v){if(s>1)throw TypeError("Generator is already running");for(l&&1===f&&d(f,v),a=f,i=v;(r=a<2?t:i)||!l;){u||(a?a<3?(a>1&&(p.n=-1),d(a,i)):p.n=i:p.v=i);try{if(s=2,u){if(a||(o="next"),r=u[o]){if(!(r=r.call(u,i)))throw TypeError("iterator result is not an object");if(!r.done)return r;i=r.value,a<2&&(a=0)}else 1===a&&(r=u.return)&&r.call(u),a<2&&(i=TypeError("The iterator does not provide a '"+o+"' method"),a=1);u=t}else if((r=(l=p.n<0)?i:e.call(n,p))!==c)break}catch(e){u=t,a=1,i=e}finally{s=1}}return{value:r,done:l}}}(e,u,a),!0),s}var c={};function f(){}function l(){}function p(){}r=Object.getPrototypeOf;var d=[][a]?r(r([][a]())):(n(r={},a,function(){return this}),r),v=p.prototype=f.prototype=Object.create(d);function x(e){return Object.setPrototypeOf?Object.setPrototypeOf(e,p):(e.__proto__=p,n(e,i,"GeneratorFunction")),e.prototype=Object.create(v),e}return l.prototype=p,n(v,"constructor",p),n(p,"constructor",l),l.displayName="GeneratorFunction",n(p,i,"GeneratorFunction"),n(v),n(v,i,"Generator"),n(v,a,function(){return this}),n(v,"toString",function(){return"[object Generator]"}),(e.exports=o=function(){return{w:s,m:x}},e.exports.__esModule=!0,e.exports.default=e.exports)()}e.exports=o,e.exports.__esModule=!0,e.exports.default=e.exports},869(e,t,r){var n=r(887);e.exports=function(e,t,r,o,u){var a=n(e,t,r,o,u);return a.next().then(function(e){return e.done?e.value:a.next()})},e.exports.__esModule=!0,e.exports.default=e.exports},887(e,t,r){var n=r(993),o=r(791);e.exports=function(e,t,r,u,a){return new o(n().w(e,t,r,u),a||Promise)},e.exports.__esModule=!0,e.exports.default=e.exports},791(e,t,r){var n=r(172),o=r(546);e.exports=function e(t,r){function u(e,o,a,i){try{var s=t[e](o),c=s.value;return c instanceof n?r.resolve(c.v).then(function(e){u("next",e,a,i)},function(e){u("throw",e,a,i)}):r.resolve(c).then(function(e){s.value=e,a(s)},function(e){return u("throw",e,a,i)})}catch(e){i(e)}}var a;this.next||(o(e.prototype),o(e.prototype,"function"==typeof Symbol&&Symbol.asyncIterator||"@asyncIterator",function(){return this})),o(this,"_invoke",function(e,t,n){function o(){return new r(function(t,r){u(e,n,t,r)})}return a=a?a.then(o,o):o()},!0)},e.exports.__esModule=!0,e.exports.default=e.exports},546(e){function t(r,n,o,u){var a=Object.defineProperty;try{a({},"",{})}catch(r){a=0}e.exports=t=function(e,r,n,o){function u(r,n){t(e,r,function(e){return this._invoke(r,n,e)})}r?a?a(e,r,{value:n,enumerable:!o,configurable:!o,writable:!o}):e[r]=n:(u("next",0),u("throw",1),u("return",2))},e.exports.__esModule=!0,e.exports.default=e.exports,t(r,n,o,u)}e.exports=t,e.exports.__esModule=!0,e.exports.default=e.exports},373(e){e.exports=function(e){var t=Object(e),r=[];for(var n in t)r.unshift(n);return function e(){for(;r.length;)if((n=r.pop())in t)return e.value=n,e.done=!1,e;return e.done=!0,e}},e.exports.__esModule=!0,e.exports.default=e.exports},633(e,t,r){var n=r(172),o=r(993),u=r(869),a=r(887),i=r(791),s=r(373),c=r(579);function f(){"use strict";var t=o(),r=t.m(f),l=(Object.getPrototypeOf?Object.getPrototypeOf(r):r.__proto__).constructor;function p(e){var t="function"==typeof e&&e.constructor;return!!t&&(t===l||"GeneratorFunction"===(t.displayName||t.name))}var d={throw:1,return:2,break:3,continue:3};function v(e){var t,r;return function(n){t||(t={stop:function(){return r(n.a,2)},catch:function(){return n.v},abrupt:function(e,t){return r(n.a,d[e],t)},delegateYield:function(e,o,u){return t.resultName=o,r(n.d,c(e),u)},finish:function(e){return r(n.f,e)}},r=function(e,r,o){n.p=t.prev,n.n=t.next;try{return e(r,o)}finally{t.next=n.n}}),t.resultName&&(t[t.resultName]=n.v,t.resultName=void 0),t.sent=n.v,t.next=n.n;try{return e.call(this,t)}finally{n.p=t.prev,n.n=t.next}}}return(e.exports=f=function(){return{wrap:function(e,r,n,o){return t.w(v(e),r,n,o&&o.reverse())},isGeneratorFunction:p,mark:t.m,awrap:function(e,t){return new n(e,t)},AsyncIterator:i,async:function(e,t,r,n,o){return(p(t)?a:u)(v(e),t,r,n,o)},keys:s,values:c}},e.exports.__esModule=!0,e.exports.default=e.exports)()}e.exports=f,e.exports.__esModule=!0,e.exports.default=e.exports},579(e,t,r){var n=r(738).default;e.exports=function(e){if(null!=e){var t=e["function"==typeof Symbol&&Symbol.iterator||"@@iterator"],r=0;if(t)return t.call(e);if("function"==typeof e.next)return e;if(!isNaN(e.length))return{next:function(){return e&&r>=e.length&&(e=void 0),{value:e&&e[r++],done:!e}}}}throw new TypeError(n(e)+" is not iterable")},e.exports.__esModule=!0,e.exports.default=e.exports},715(e,t,r){var n=r(987),o=r(156),u=r(122),a=r(752);e.exports=function(e,t){return n(e)||o(e,t)||u(e,t)||a()},e.exports.__esModule=!0,e.exports.default=e.exports},45(e,t,r){var n=r(738).default;e.exports=function(e,t){if("object"!=n(e)||!e)return e;var r=e[Symbol.toPrimitive];if(void 0!==r){var o=r.call(e,t||"default");if("object"!=n(o))return o;throw new TypeError("@@toPrimitive must return a primitive value.")}return("string"===t?String:Number)(e)},e.exports.__esModule=!0,e.exports.default=e.exports},736(e,t,r){var n=r(738).default,o=r(45);e.exports=function(e){var t=o(e,"string");return"symbol"==n(t)?t:t+""},e.exports.__esModule=!0,e.exports.default=e.exports},738(e){function t(r){return e.exports=t="function"==typeof Symbol&&"symbol"==typeof Symbol.iterator?function(e){return typeof e}:function(e){return e&&"function"==typeof Symbol&&e.constructor===Symbol&&e!==Symbol.prototype?"symbol":typeof e},e.exports.__esModule=!0,e.exports.default=e.exports,t(r)}e.exports=t,e.exports.__esModule=!0,e.exports.default=e.exports},122(e,t,r){var n=r(79);e.exports=function(e,t){if(e){if("string"==typeof e)return n(e,t);var r={}.toString.call(e).slice(8,-1);return"Object"===r&&e.constructor&&(r=e.constructor.name),"Map"===r||"Set"===r?Array.from(e):"Arguments"===r||/^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(r)?n(e,t):void 0}},e.exports.__esModule=!0,e.exports.default=e.exports},756(e,t,r){var n=r(633)();e.exports=n;try{regeneratorRuntime=n}catch(e){"object"==typeof globalThis?globalThis.regeneratorRuntime=n:Function("r","regeneratorRuntime = r")(n)}}},t={};function r(n){var o=t[n];if(void 0!==o)return o.exports;var u=t[n]={exports:{}};return e[n].call(u.exports,u,u.exports,r),u.exports}r.n=e=>{var t=e&&e.__esModule?()=>e.default:()=>e;return r.d(t,{a:t}),t},r.d=(e,t)=>{for(var n in t)r.o(t,n)&&!r.o(e,n)&&Object.defineProperty(e,n,{enumerable:!0,get:t[n]})},r.o=(e,t)=>Object.prototype.hasOwnProperty.call(e,t),(()=>{"use strict";r(472)})()})();`, i = r(e.load, n), s = function(d) {
      return i().clearInterval(d);
    }, o = function(d) {
      return i().clearTimeout(d);
    }, u = function() {
      var d;
      return (d = i()).setInterval.apply(d, arguments);
    }, c = function() {
      var d;
      return (d = i()).setTimeout.apply(d, arguments);
    };
    t.clearInterval = s, t.clearTimeout = o, t.setInterval = u, t.setTimeout = c;
  }));
});
var Yn = H((vr) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(vr, "__esModule", { value: true });
  vr.isReactNativeBrowser = vr.isWebWorker = void 0;
  var bE = () => typeof window < "u" ? typeof navigator < "u" && navigator.userAgent?.toLowerCase().indexOf(" electron/") > -1 && L2?.versions ? !Object.prototype.hasOwnProperty.call(L2.versions, "electron") : typeof window.document < "u" : false, Xp = () => !!(typeof self == "object" && self?.constructor?.name?.includes("WorkerGlobalScope") && typeof Deno > "u"), Zp = () => typeof navigator < "u" && navigator.product === "ReactNative", mE = bE() || Xp() || Zp();
  vr.isWebWorker = Xp();
  vr.isReactNativeBrowser = Zp();
  vr.default = mE;
});
var ng = H((Nt) => {
  "use strict";
  x();
  T();
  P2();
  var _E = Nt && Nt.__createBinding || (Object.create ? (function(t, e, r, n) {
    n === void 0 && (n = r);
    var i = Object.getOwnPropertyDescriptor(e, r);
    (!i || ("get" in i ? !e.__esModule : i.writable || i.configurable)) && (i = { enumerable: true, get: function() {
      return e[r];
    } }), Object.defineProperty(t, n, i);
  }) : (function(t, e, r, n) {
    n === void 0 && (n = r), t[n] = e[r];
  })), wE = Nt && Nt.__setModuleDefault || (Object.create ? (function(t, e) {
    Object.defineProperty(t, "default", { enumerable: true, value: e });
  }) : function(t, e) {
    t.default = e;
  }), vE = Nt && Nt.__importStar || /* @__PURE__ */ (function() {
    var t = function(e) {
      return t = Object.getOwnPropertyNames || function(r) {
        var n = [];
        for (var i in r) Object.prototype.hasOwnProperty.call(r, i) && (n[n.length] = i);
        return n;
      }, t(e);
    };
    return function(e) {
      if (e && e.__esModule) return e;
      var r = {};
      if (e != null) for (var n = t(e), i = 0; i < n.length; i++) n[i] !== "default" && _E(r, e, n[i]);
      return wE(r, e), r;
    };
  })();
  Object.defineProperty(Nt, "__esModule", { value: true });
  var eg = Jp(), Na = vE(Yn()), tg = { set: eg.setInterval, clear: eg.clearInterval }, rg = { set: (t, e) => setInterval(t, e), clear: (t) => clearInterval(t) }, SE = (t) => {
    switch (t) {
      case "native":
        return rg;
      case "worker":
        return tg;
      case "auto":
      default:
        return Na.default && !Na.isWebWorker && !Na.isReactNativeBrowser ? tg : rg;
    }
  };
  Nt.default = SE;
});
var qa = H((Jn) => {
  "use strict";
  x();
  T();
  P2();
  var EE = Jn && Jn.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(Jn, "__esModule", { value: true });
  var AE = EE(ng()), La = class {
    _keepalive;
    timerId;
    timer;
    destroyed = false;
    counter;
    client;
    _keepaliveTimeoutTimestamp;
    _intervalEvery;
    get keepaliveTimeoutTimestamp() {
      return this._keepaliveTimeoutTimestamp;
    }
    get intervalEvery() {
      return this._intervalEvery;
    }
    get keepalive() {
      return this._keepalive;
    }
    constructor(e, r) {
      this.client = e, this.timer = typeof r == "object" && "set" in r && "clear" in r ? r : (0, AE.default)(r), this.setKeepalive(e.keepalive);
    }
    clear() {
      this.timerId && (this.timer.clear(this.timerId), this.timerId = null);
    }
    setKeepalive(e) {
      if (e *= 1e3, isNaN(e) || e <= 0 || e > 2147483647) throw new Error(`Keepalive value must be an integer between 0 and 2147483647. Provided value is ${e}`);
      this._keepalive = e, this.reschedule(), this.client.log(`KeepaliveManager: set keepalive to ${e}ms`);
    }
    destroy() {
      this.clear(), this.destroyed = true;
    }
    reschedule() {
      if (this.destroyed) return;
      this.clear(), this.counter = 0;
      let e = Math.ceil(this._keepalive * 1.5);
      this._keepaliveTimeoutTimestamp = Date.now() + e, this._intervalEvery = Math.ceil(this._keepalive / 2), this.timerId = this.timer.set(() => {
        this.destroyed || (this.counter += 1, this.counter === 2 ? this.client.sendPing() : this.counter > 2 && this.client.onKeepaliveTimeout());
      }, this._intervalEvery);
    }
  };
  Jn.default = La;
});
var go = H((lt) => {
  "use strict";
  x();
  T();
  P2();
  var IE = lt && lt.__createBinding || (Object.create ? (function(t, e, r, n) {
    n === void 0 && (n = r);
    var i = Object.getOwnPropertyDescriptor(e, r);
    (!i || ("get" in i ? !e.__esModule : i.writable || i.configurable)) && (i = { enumerable: true, get: function() {
      return e[r];
    } }), Object.defineProperty(t, n, i);
  }) : (function(t, e, r, n) {
    n === void 0 && (n = r), t[n] = e[r];
  })), xE = lt && lt.__setModuleDefault || (Object.create ? (function(t, e) {
    Object.defineProperty(t, "default", { enumerable: true, value: e });
  }) : function(t, e) {
    t.default = e;
  }), fg = lt && lt.__importStar || /* @__PURE__ */ (function() {
    var t = function(e) {
      return t = Object.getOwnPropertyNames || function(r) {
        var n = [];
        for (var i in r) Object.prototype.hasOwnProperty.call(r, i) && (n[n.length] = i);
        return n;
      }, t(e);
    };
    return function(e) {
      if (e && e.__esModule) return e;
      var r = {};
      if (e != null) for (var n = t(e), i = 0; i < n.length; i++) n[i] !== "default" && IE(r, e, n[i]);
      return xE(r, e), r;
    };
  })(), Zt = lt && lt.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(lt, "__esModule", { value: true });
  var ho = Zt(rp()), PE = Qt(), ig = Zt(sp()), TE = Zt(Yt()), og = fg(na()), Zr = Zt(sa()), OE = Zt(vp()), sg = On(), RE = Zt(Sa()), kE = Zt(Sp()), mt = Ot(), CE = Ep(), ME = Zt(qa()), ag = fg(Yn()), Sr = globalThis.setImmediate || ((...t) => {
    let e = t.shift();
    (0, mt.nextTick)(() => {
      e(...t);
    });
  }), co = 65535, ug = 147, Da = 129, BE = (t, e) => {
    let r = 0, n = { write(i) {
      return r += typeof i == "string" ? $.byteLength(i) : i.length, true;
    }, destroy() {
    } };
    return ho.default.writeToStream(t, n, e), r;
  }, Ua = (t) => t == null ? 0 : typeof t == "string" || ArrayBuffer.isView(t) ? $.byteLength(t) : 1 / 0, lg = (t, e) => typeof e == "string" ? 5 + $.byteLength(t) + $.byteLength(e) : 1 / 0, po = 65535, en = (t) => typeof t == "string" ? t.length > po / 3 && $.byteLength(t) > po : ArrayBuffer.isView(t) && t.byteLength > po, Fa = (t) => en(String(t)), ja = (t, e) => {
    for (let r in t) {
      let n = t[r];
      if (r !== "userProperties") {
        if (Array.isArray(n) ? n.some(en) : en(n)) return `${e}.${r}`;
        continue;
      }
      for (let i in n) {
        let s = n[i];
        if (Fa(i) || (Array.isArray(s) ? s.some(Fa) : Fa(s))) return `${e}.userProperties`;
      }
    }
  }, fo = (t, e) => new Error(`${t} refused: ${e} must not exceed ${po} bytes`), NE = (t) => {
    let n = 16 + Ua(t.topic) + Ua(t.payload), i = t.properties;
    if (!i) return n;
    for (let s in i) {
      let o = i[s];
      if (o != null) if (typeof o == "number" || typeof o == "boolean") n += 5;
      else if (s === "userProperties") for (let u in o) {
        let c = o[u];
        if (!Array.isArray(c)) n += lg(u, c);
        else for (let f of c) n += lg(u, f);
      }
      else n += 3 + Ua(o);
    }
    return n;
  }, cg = { keepalive: 60, reschedulePings: true, protocolId: "MQTT", protocolVersion: 4, reconnectPeriod: 1e3, connectTimeout: 30 * 1e3, clean: true, resubscribe: true, subscribeBatchSize: null, writeCache: true, timerVariant: "auto" }, $a = class t extends CE.TypedEventEmitter {
    static VERSION = mt.MQTTJS_VERSION;
    connected;
    disconnecting;
    disconnected;
    reconnecting;
    incomingStore;
    outgoingStore;
    options;
    queueQoSZero;
    _reconnectCount;
    log;
    messageIdProvider;
    outgoing;
    messageIdToTopic;
    noop;
    keepaliveManager;
    stream;
    queue;
    streamBuilder;
    _resubscribeTopics;
    connackTimer;
    reconnectTimer;
    _storeProcessing;
    _packetIdsDuringStoreProcessing;
    _storeProcessingQueue;
    _firstConnection;
    topicAliasRecv;
    topicAliasSend;
    _incomingQoS2Ids;
    _receiveMaximum;
    _deferredReconnect;
    _currentPump;
    connackReceived;
    _closedStreams = /* @__PURE__ */ new WeakSet();
    reconnectSuppressed;
    _authenticationMethod;
    connackPacket;
    _serverProperties;
    static defaultId() {
      return `mqttjs_${Math.random().toString(16).substr(2, 8)}`;
    }
    constructor(e, r) {
      super(), this.options = r || {};
      for (let i in cg) typeof this.options[i] > "u" ? this.options[i] = cg[i] : this.options[i] = r[i];
      this.log = this.options.log || (0, TE.default)("mqttjs:client"), this.noop = this._noop.bind(this), this.log("MqttClient :: version:", t.VERSION), ag.isWebWorker ? this.log("MqttClient :: environment", "webworker") : this.log("MqttClient :: environment", ag.default ? "browser" : "node"), this.log("MqttClient :: options.protocol", r.protocol), this.log("MqttClient :: options.protocolVersion", r.protocolVersion), this.log("MqttClient :: options.username", r.username), this.log("MqttClient :: options.keepalive", r.keepalive), this.log("MqttClient :: options.reconnectPeriod", r.reconnectPeriod), this.log("MqttClient :: options.rejectUnauthorized", r.rejectUnauthorized), this.log("MqttClient :: options.properties.topicAliasMaximum", r.properties ? r.properties.topicAliasMaximum : void 0), this.options.clientId = typeof r.clientId == "string" ? r.clientId : t.defaultId(), this.log("MqttClient :: clientId", this.options.clientId), this.options.customHandleAcks = r.protocolVersion === 5 && r.customHandleAcks ? r.customHandleAcks : (...i) => {
        i[3](null, 0);
      }, this.options.writeCache || (ho.default.writeToStream.cacheNumbers = false), this.streamBuilder = e, this.messageIdProvider = typeof this.options.messageIdProvider > "u" ? new RE.default() : this.options.messageIdProvider, this.outgoingStore = r.outgoingStore || new Zr.default(), this.incomingStore = r.incomingStore || new Zr.default(), this._incomingQoS2Ids = /* @__PURE__ */ new Set(), this._receiveMaximum = co;
      let n = r.properties?.receiveMaximum;
      n !== void 0 && (Number.isInteger(n) && n >= 1 && n <= co ? this._receiveMaximum = n : this.log("MqttClient :: options.properties.receiveMaximum %o is not an integer between 1 and %d, enforcing and advertising %d instead", n, co, co)), this.queueQoSZero = r.queueQoSZero === void 0 ? true : r.queueQoSZero, this._resubscribeTopics = /* @__PURE__ */ Object.create(null), this.messageIdToTopic = {}, this.keepaliveManager = null, this.connected = false, this.disconnecting = false, this.reconnecting = false, this.queue = [], this.connackTimer = null, this.connackReceived = false, this.reconnectSuppressed = false, this.reconnectTimer = null, this._storeProcessing = false, this._packetIdsDuringStoreProcessing = {}, this._storeProcessingQueue = [], this.outgoing = {}, this._firstConnection = true, r.properties && r.properties.topicAliasMaximum > 0 && (r.properties.topicAliasMaximum > 65535 ? this.log("MqttClient :: options.properties.topicAliasMaximum is out of range") : this.topicAliasRecv = new kE.default(r.properties.topicAliasMaximum)), this.on("connect", () => {
        let { queue: i } = this, s = () => {
          let o = i.shift();
          this.log("deliver :: entry %o", o);
          let u = null;
          if (!o) {
            this._resubscribe();
            return;
          }
          u = o.packet, this.log("deliver :: call _sendPacket for %o", u);
          let c = true;
          u.messageId && u.messageId !== 0 && (this.messageIdProvider.register(u.messageId) || (c = false)), c ? this._sendPacket(u, (f) => {
            o.cb && o.cb(f), s();
          }) : (this.log("messageId: %d has already used. The message is skipped and removed.", u.messageId), s());
        };
        this.log("connect :: sending queued packets"), s();
      }), this.on("close", () => {
        this.log("close :: connected set to `false`"), this.connected = false, this.log("close :: clearing connackTimer"), clearTimeout(this.connackTimer), this._destroyKeepaliveManager(), this._serverProperties = void 0, this.topicAliasRecv && this.topicAliasRecv.clear(), this.log("close :: calling _setupReconnect"), this._setupReconnect();
      }), this.options.manualConnect || (this.log("MqttClient :: setting up stream"), this.connect());
    }
    handleAuth(e, r) {
      r();
    }
    handleMessage(e, r) {
      r();
    }
    _nextId() {
      let e = [], r = null;
      for (let n = 0; n < 65535; n++) {
        let i = this.messageIdProvider.allocate();
        if (i === null || !this.outgoing[i]) {
          r = i;
          break;
        }
        e.push(i);
      }
      for (let n of e) this.messageIdProvider.deallocate(n);
      return r;
    }
    getLastMessageId() {
      return this.messageIdProvider.getLastAllocated();
    }
    _trackIncomingQoS2Publish(e, r, n) {
      return this._incomingQoS2Ids.has(e) ? true : this.options.protocolVersion === 5 && this._incomingQoS2Ids.size >= this._receiveMaximum ? (this.log("_trackIncomingQoS2Publish :: inbound QoS 2 messages exceeded receiveMaximum %d", this._receiveMaximum), n?.discardParsedPackets(), (!n || n.isCurrent()) && this._cleanUp(true), r(), this.emit("error", new mt.ErrorWithReasonCode(`${sg.ReasonCodes[ug]}: ${this._incomingQoS2Ids.size + 1} inbound QoS 2 messages in flight, receiveMaximum is ${this._receiveMaximum}`, ug)), false) : (this._incomingQoS2Ids.add(e), true);
    }
    _releaseIncomingQoS2Publish(e) {
      this._incomingQoS2Ids.delete(e);
    }
    _discardIncomingQoS2State() {
      if (this._incomingQoS2Ids.size !== 0) {
        this.log("_discardIncomingQoS2State :: session not resumed, dropping %d inbound QoS 2 message(s)", this._incomingQoS2Ids.size);
        for (let e of this._incomingQoS2Ids) this.incomingStore.del({ messageId: e }, this.noop);
        this._incomingQoS2Ids.clear();
      }
    }
    connect() {
      let e = new PE.Writable(), r = ho.default.parser(this.options), n = null, i = [], s = { discardParsedPackets: () => {
        i.length = 0;
      }, isCurrent: () => this._currentPump === s };
      this._currentPump = s, this.connackReceived = false, this.reconnectSuppressed = false, this.log("connect :: calling method to clear reconnect"), this._clearReconnect(), this._serverProperties = void 0, this.disconnected && !this.reconnecting && (this.incomingStore = this.options.incomingStore || new Zr.default(), this.outgoingStore = this.options.outgoingStore || new Zr.default(), this._incomingQoS2Ids.clear(), this.disconnecting = false, this.disconnected = false), this.log("connect :: using streamBuilder provided to client to create stream"), this.stream = this.streamBuilder(this), r.on("packet", (p) => {
        this.log("parser :: on packet push to packets array."), i.push(p);
      });
      let o = () => {
        this.log("work :: getting next packet in queue"), this._currentPump !== s && (this.log("work :: pump superseded, dropping %d queued packets", i.length), i.length = 0);
        let p = i.shift();
        if (p) this.log("work :: packet pulled from queue"), (0, OE.default)(this, p, u, s);
        else {
          this.log("work :: no packets in queue");
          let I2 = n;
          n = null, this.log("work :: done flag is %s", !!I2), I2 && I2();
        }
      }, u = () => {
        if (i.length) (0, mt.nextTick)(o);
        else {
          let p = n;
          n = null, p && p();
        }
      }, c = false;
      e._write = (p, I2, S) => {
        if (c) {
          this.log("writable stream :: dropping chunk after a parser error"), S();
          return;
        }
        n = S, this.log("writable stream :: parsing buffer"), r.parse(p), o();
      };
      let f = (p) => {
        this.log("streamErrorHandler :: error", p.message), p.code ? (this.log("streamErrorHandler :: emitting error"), this.emit("error", p)) : this.noop(p);
      };
      this.log("connect :: pipe stream to writable stream"), this.stream.pipe(e), this.stream.on("error", f);
      let { stream: d } = this;
      d.on("close", () => {
        this.log("(%s)stream :: on close", this.options.clientId), this._closedStreams.add(d), this._flushVolatile(), this.log("stream: emit close to MqttClient"), this.emit("close");
      }), this.log("connect: sending packet `connect`");
      let h = { cmd: "connect", protocolId: this.options.protocolId, protocolVersion: this.options.protocolVersion, clean: this.options.clean, clientId: this.options.clientId, keepalive: this.options.keepalive, username: this.options.username, password: this.options.password, properties: this.options.properties ? { ...this.options.properties } : void 0 };
      h.properties?.receiveMaximum !== void 0 && (h.properties.receiveMaximum = this._receiveMaximum), this.options.will && (h.will = { ...this.options.will, payload: this.options.will?.payload }), this.topicAliasRecv && (h.properties || (h.properties = {}), this.topicAliasRecv && (h.properties.topicAliasMaximum = this.topicAliasRecv.max)), this._authenticationMethod = h.properties?.authenticationMethod;
      let _ = this._overlongConnectField(h);
      if (_) return this.log("connect :: refused, %s is too long", _), this._cleanUp(true), (0, mt.nextTick)(() => this.emit("error", fo("Connect", _))), this;
      if (this._writePacket(h), r.on("error", (p) => {
        c = true, this._onParserError(p, s);
      }), this.options.properties) {
        if (!this.options.properties.authenticationMethod && this.options.properties.authenticationData) return this.end(() => this.emit("error", new Error("Packet has no Authentication Method"))), this;
        if (this.options.properties.authenticationMethod && this.options.authPacket && typeof this.options.authPacket == "object") {
          let p = { cmd: "auth", reasonCode: 0, ...this.options.authPacket };
          this._writePacket(p);
        }
      }
      return this.stream.setMaxListeners(1e3), clearTimeout(this.connackTimer), this.connackTimer = setTimeout(() => this._onConnackTimeout(), this.options.connectTimeout), this;
    }
    _onParserError(e, r) {
      if (r.discardParsedPackets(), r.isCurrent()) {
        if (this.log("_onParserError :: malformed packet, closing: %s", e.message), this.options.protocolVersion === 5 && !this.disconnecting && this.stream.writable) {
          this._writePacket({ cmd: "disconnect", reasonCode: Da });
          do
            this.stream.uncork();
          while (this.stream.writableCorked > 0);
        }
        this._cleanUp(true);
      } else this.log("_onParserError :: stale connection: %s", e.message);
      this.emit("error", new mt.ErrorWithReasonCode(`${sg.ReasonCodes[Da]}: ${e.message}`, Da));
    }
    _onConnackTimeout() {
      this.log("!!connectTimeout hit!! Calling _cleanUp with force `true`"), this._cleanUp(true), this.emit("error", new Error("connack timeout"));
    }
    publish(e, r, n, i) {
      this.log("publish :: message `%s` to topic `%s`", r, e);
      let { options: s } = this;
      typeof n == "function" && (i = n, n = null), n = n || {}, n = { ...{ qos: 0, retain: false, dup: false }, ...n };
      let { qos: u, retain: c, dup: f, properties: d, cbStorePut: h } = n;
      if (this._checkDisconnecting(i)) return this;
      let _ = () => {
        let p = 0;
        if ((u === 1 || u === 2) && (p = this._nextId(), p === null)) return this.log("No messageId left"), false;
        let I2 = { cmd: "publish", topic: e, payload: r, qos: u, retain: c, messageId: p, dup: u === 1 || u === 2 ? f : false };
        switch (s.protocolVersion === 5 && (I2.properties = d), this.log("publish :: qos", u), u) {
          case 1:
          case 2:
            this.outgoing[I2.messageId] = { volatile: false, cmd: "publish", cb: i || this.noop }, this.log("MqttClient:publish: packet cmd: %s", I2.cmd), this._sendPacket(I2, void 0, h);
            break;
          default:
            this.log("MqttClient:publish: packet cmd: %s", I2.cmd), this._sendPacket(I2, i, h);
            break;
        }
        return true;
      };
      return (this._storeProcessing || this._storeProcessingQueue.length > 0 || !_()) && this._storeProcessingQueue.push({ invoke: _, cbStorePut: n.cbStorePut, callback: i }), this;
    }
    publishAsync(e, r, n) {
      return new Promise((i, s) => {
        this.publish(e, r, n, (o, u) => {
          o ? s(o) : i(u);
        });
      });
    }
    subscribe(e, r, n) {
      return this._subscribe(e, false, r, n);
    }
    _subscribe(e, r, n, i) {
      let s = this.options.protocolVersion;
      typeof n == "function" && (i = n), i = i || this.noop;
      let o = [];
      typeof e == "string" ? (e = [e], o = e) : Array.isArray(e) ? o = e : typeof e == "object" && (o = Object.keys(e));
      let u = og.validateTopics(o);
      if (u !== null) return Sr(i, new Error(`Invalid topic ${u}`)), this;
      if (this._checkDisconnecting(i)) return this.log("subscribe: discconecting true"), this;
      let c = { qos: 0 };
      s === 5 && (c.nl = false, c.rap = false, c.rh = 0), n = { ...c, ...n };
      let { properties: f } = n, d = this._overlongField(o, f);
      if (d) return this.log("subscribe :: refused, %s is too long", d), Sr(i, fo("Subscribe", d)), this;
      let h = [], _ = (b, m) => {
        if (m = m || n, !Object.prototype.hasOwnProperty.call(this._resubscribeTopics, b) || this._resubscribeTopics[b].qos < m.qos || r) {
          let w = { topic: b, qos: m.qos };
          s === 5 && (w.nl = m.nl, w.rap = m.rap, w.rh = m.rh, w.properties = f), this.log("subscribe: pushing topic `%s` and qos `%s` to subs list", w.topic, w.qos), h.push(w);
        }
      };
      if (Array.isArray(e) ? e.forEach((b) => {
        this.log("subscribe: array topic %s", b), _(b);
      }) : Object.keys(e).forEach((b) => {
        this.log("subscribe: object topic %s, %o", b, e[b]), _(b, e[b]);
      }), !h.length) return i(null, []), this;
      let p = h.find((b) => b.qos !== 0 && b.qos !== 1 && b.qos !== 2);
      if (p) return Sr(i, new Error(`Invalid qos for topic ${p.topic}`)), this;
      let I2 = (b, m) => {
        let w = { cmd: "subscribe", subscriptions: b, messageId: m };
        if (f && (w.properties = f), this.options.resubscribe) {
          this.log("subscribe :: resubscribe true");
          let A = [];
          b.forEach((y) => {
            if (this.options.reconnectPeriod > 0) {
              let O = { qos: y.qos };
              s === 5 && (O.nl = y.nl || false, O.rap = y.rap || false, O.rh = y.rh || 0, O.properties = y.properties), this._resubscribeTopics[y.topic] = O, A.push(y.topic);
            }
          }), this.messageIdToTopic[w.messageId] = A;
        }
        let R = new Promise((A, y) => {
          this.outgoing[w.messageId] = { volatile: true, cmd: "subscribe", cb: (O, v) => {
            if (O) {
              y(new mt.ErrorWithSubackPacket(O.message, v));
              return;
            }
            let { granted: B } = v;
            if (B.length !== b.length) {
              y(new mt.ErrorWithSubackPacket(`Protocol error: suback granted ${B.length} reason code(s) for ${b.length} subscription(s)`, v)), this._cleanUp(true);
              return;
            }
            for (let D = 0; D < B.length; D += 1) b[D].qos = B[D];
            A(v);
          } };
        });
        return this.log("subscribe :: call _sendPacket"), this._sendPacket(w), R;
      }, S = () => {
        let b = this.options.subscribeBatchSize ?? h.length, m = [];
        for (let w = 0; w < h.length; w += b) {
          let R = h.slice(w, w + b), A = this._nextId();
          if (A === null) return this.log("No messageId left"), false;
          m.push(I2(R, A));
        }
        return Promise.all(m).then((w) => {
          i(null, h, w.at(-1));
        }).catch((w) => {
          i(w, h, w.packet);
        }), true;
      };
      return (this._storeProcessing || this._storeProcessingQueue.length > 0 || !S()) && this._storeProcessingQueue.push({ invoke: S, callback: i }), this;
    }
    subscribeAsync(e, r) {
      return new Promise((n, i) => {
        this.subscribe(e, r, (s, o) => {
          s ? i(s) : n(o);
        });
      });
    }
    unsubscribe(e, r, n) {
      typeof e == "string" && (e = [e]), typeof r == "function" && (n = r), n = n || this.noop;
      let i = og.validateTopics(e);
      if (i !== null) return Sr(n, new Error(`Invalid topic ${i}`)), this;
      let s = this._overlongField(e, typeof r == "object" ? r.properties : void 0);
      if (s) return this.log("unsubscribe :: refused, %s is too long", s), Sr(n, fo("Unsubscribe", s)), this;
      if (this._checkDisconnecting(n)) return this;
      let o = () => {
        let u = this._nextId();
        if (u === null) return this.log("No messageId left"), false;
        let c = { cmd: "unsubscribe", messageId: u, unsubscriptions: [] };
        return typeof e == "string" ? c.unsubscriptions = [e] : Array.isArray(e) && (c.unsubscriptions = e), this.options.resubscribe && c.unsubscriptions.forEach((f) => {
          delete this._resubscribeTopics[f];
        }), typeof r == "object" && r.properties && (c.properties = r.properties), this.outgoing[c.messageId] = { volatile: true, cmd: "unsubscribe", cb: n }, this.log("unsubscribe: call _sendPacket"), this._sendPacket(c), true;
      };
      return (this._storeProcessing || this._storeProcessingQueue.length > 0 || !o()) && this._storeProcessingQueue.push({ invoke: o, callback: n }), this;
    }
    unsubscribeAsync(e, r) {
      return new Promise((n, i) => {
        this.unsubscribe(e, r, (s, o) => {
          s ? i(s) : n(o);
        });
      });
    }
    end(e, r, n) {
      this.log("end :: (%s)", this.options.clientId), (e == null || typeof e != "boolean") && (n = n || r, r = e, e = false), typeof r != "object" && (n = n || r, r = null), this.log("end :: cb? %s", !!n), (!n || typeof n != "function") && (n = this.noop);
      let i = () => {
        this.log("end :: closeStores: closing incoming and outgoing stores"), this.disconnected = true, this._incomingQoS2Ids.clear(), this.incomingStore.close((o) => {
          this.outgoingStore.close((u) => {
            if (this.log("end :: closeStores: emitting end"), this.emit("end"), n) {
              let c = o || u;
              this.log("end :: closeStores: invoking callback with args"), n(c);
            }
          });
        }), this._deferredReconnect ? this._deferredReconnect() : (this.options.reconnectPeriod === 0 || this.options.manualConnect) && (this.disconnecting = false);
      }, s = () => {
        this.log("end :: (%s) :: finish :: calling _cleanUp with force %s", this.options.clientId, e), this._cleanUp(e, () => {
          this.log("end :: finish :: calling process.nextTick on closeStores"), (0, mt.nextTick)(i);
        }, r);
      };
      return this.disconnecting ? (n(), this) : (this._clearReconnect(), this.disconnecting = true, !e && Object.keys(this.outgoing).length > 0 ? (this.log("end :: (%s) :: calling finish in 10ms once outgoing is empty", this.options.clientId), this.once("outgoingEmpty", setTimeout.bind(null, s, 10))) : (this.log("end :: (%s) :: immediately calling finish", this.options.clientId), s()), this);
    }
    endAsync(e, r) {
      return new Promise((n, i) => {
        this.end(e, r, (s) => {
          s ? i(s) : n();
        });
      });
    }
    removeOutgoingMessage(e) {
      if (this.outgoing[e]) {
        let { cb: r } = this.outgoing[e];
        this._removeOutgoingAndStoreMessage(e, () => {
          r(new Error("Message removed"));
        });
      }
      return this;
    }
    reconnect(e) {
      this.log("client reconnect");
      let r = () => {
        e ? (this.options.incomingStore = e.incomingStore, this.options.outgoingStore = e.outgoingStore) : (this.options.incomingStore = null, this.options.outgoingStore = null), this.incomingStore = this.options.incomingStore || new Zr.default(), this.outgoingStore = this.options.outgoingStore || new Zr.default(), this._incomingQoS2Ids.clear(), this.disconnecting = false, this.disconnected = false, this._deferredReconnect = null, this._reconnect();
      };
      return this.disconnecting && !this.disconnected ? this._deferredReconnect = r : r(), this;
    }
    _flushVolatile() {
      this.outgoing && (this.log("_flushVolatile :: deleting volatile messages from the queue and setting their callbacks as error function"), Object.keys(this.outgoing).forEach((e) => {
        this.outgoing[e].volatile && typeof this.outgoing[e].cb == "function" && (this.outgoing[e].cb(new Error("Connection closed")), delete this.outgoing[e]);
      }));
    }
    _flush() {
      this.outgoing && (this.log("_flush: queue exists? %b", !!this.outgoing), Object.keys(this.outgoing).forEach((e) => {
        typeof this.outgoing[e].cb == "function" && (this.outgoing[e].cb(new Error("Connection closed")), delete this.outgoing[e]);
      }));
    }
    _removeTopicAliasAndRecoverTopicName(e) {
      let r;
      e.properties && (r = e.properties.topicAlias);
      let n = e.topic.toString();
      if (this.log("_removeTopicAliasAndRecoverTopicName :: alias %d, topic %o", r, n), n.length === 0) {
        if (typeof r > "u") return new Error("Unregistered Topic Alias");
        if (n = this.topicAliasSend.getTopicByAlias(r), typeof n > "u") return new Error("Unregistered Topic Alias");
        e.topic = n;
      }
      r && delete e.properties.topicAlias;
    }
    _checkDisconnecting(e) {
      return this.disconnecting && (e && e !== this.noop ? e(new Error("client disconnecting")) : this.emit("error", new Error("client disconnecting"))), this.disconnecting;
    }
    _reconnect() {
      this.log("_reconnect: emitting reconnect to client"), this.emit("reconnect"), this.connected && !this.stream.destroyed ? (this.end(() => {
        this.connect();
      }), this.log("client already connected. disconnecting first.")) : (this.log("_reconnect: calling connect"), this.connect());
    }
    _setupReconnect() {
      !this.disconnecting && !this.reconnectSuppressed && !this.reconnectTimer && this.options.reconnectPeriod > 0 ? (this.reconnecting || (this.log("_setupReconnect :: emit `offline` state"), this.emit("offline"), this.log("_setupReconnect :: set `reconnecting` to `true`"), this.reconnecting = true), this.log("_setupReconnect :: setting reconnectTimer for %d ms", this.options.reconnectPeriod), this.reconnectTimer = setInterval(() => {
        this.log("reconnectTimer :: reconnect triggered!"), this._reconnect();
      }, this.options.reconnectPeriod)) : this.log("_setupReconnect :: doing nothing...");
    }
    _clearReconnect() {
      this.log("_clearReconnect : clearing reconnect timer"), this.reconnectTimer && (clearInterval(this.reconnectTimer), this.reconnectTimer = null);
    }
    _cleanUp(e, r, n = {}) {
      let i = this._closedStreams.has(this.stream);
      if (r && (this.log("_cleanUp :: done callback provided for on stream close"), this.stream.once("close", r)), this.log("_cleanUp :: forced? %s", e), e) this.options.reconnectPeriod === 0 && this.options.clean && this._flush(), this.log("_cleanUp :: (%s) :: destroying stream", this.options.clientId), this.stream.destroy();
      else if (!this.connected) i ? this.log("_cleanUp :: (%s) :: not connected, stream already closed", this.options.clientId) : (this.log("_cleanUp :: (%s) :: not connected, destroying stream", this.options.clientId), this.stream.destroy());
      else {
        let s = { cmd: "disconnect", ...n };
        this.log("_cleanUp :: (%s) :: call _sendPacket with disconnect packet", this.options.clientId), this._sendPacket(s, () => {
          this.log("_cleanUp :: (%s) :: destroying stream", this.options.clientId), Sr(() => {
            this.stream.end(() => {
              this.log("_cleanUp :: (%s) :: stream destroyed", this.options.clientId);
            });
          });
        });
      }
      !this.disconnecting && !this.reconnecting && (this.log("_cleanUp :: client not disconnecting/reconnecting. Clearing and resetting reconnect."), this._clearReconnect(), this._setupReconnect()), this._destroyKeepaliveManager(), r && i && (this.log("_cleanUp :: (%s) :: removing stream `done` callback `close` listener", this.options.clientId), this.stream.removeListener("close", r), r());
    }
    _storeAndSend(e, r, n) {
      this.log("storeAndSend :: store packet with cmd %s to outgoingStore", e.cmd);
      let i = e, s;
      if (i.cmd === "publish" && (i = { ...(0, ig.default)(e), dup: true }, s = this._removeTopicAliasAndRecoverTopicName(i), s)) return r && r(s);
      this.outgoingStore.put(i, (o) => {
        if (o) return r && r(o);
        n(), this._writePacket(e, r);
      });
    }
    _applyTopicAlias(e) {
      if (this.options.protocolVersion === 5 && e.cmd === "publish") {
        let r;
        e.properties && (r = e.properties.topicAlias);
        let n = e.topic.toString();
        if (r === 0) return this.log("applyTopicAlias :: error out of range. topic: %s - alias: %d", n, r), new Error("Sending Topic Alias out of range");
        if (this.topicAliasSend) if (r) {
          if (n.length !== 0 && (this.log("applyTopicAlias :: register topic: %s - alias: %d", n, r), !this.topicAliasSend.put(n, r))) return this.log("applyTopicAlias :: error out of range. topic: %s - alias: %d", n, r), new Error("Sending Topic Alias out of range");
        } else n.length !== 0 && (this.options.autoAssignTopicAlias ? (r = this.topicAliasSend.getAliasByTopic(n), r ? (e.topic = "", e.properties = { ...e.properties, topicAlias: r }, this.log("applyTopicAlias :: auto assign(use) topic: %s - alias: %d", n, r)) : (r = this.topicAliasSend.getLruAlias(), this.topicAliasSend.put(n, r), e.properties = { ...e.properties, topicAlias: r }, this.log("applyTopicAlias :: auto assign topic: %s - alias: %d", n, r))) : this.options.autoUseTopicAlias && (r = this.topicAliasSend.getAliasByTopic(n), r && (e.topic = "", e.properties = { ...e.properties, topicAlias: r }, this.log("applyTopicAlias :: auto use topic: %s - alias: %d", n, r))));
        else if (r) return this.log("applyTopicAlias :: error out of range. topic: %s - alias: %d", n, r), new Error("Sending Topic Alias out of range");
      }
    }
    _overlongConnectField(e) {
      let r = { clientId: e.clientId, username: e.username, password: e.password, "will.topic": e.will?.topic, "will.payload": e.will?.payload }, n = Object.keys(r).find((i) => en(r[i]));
      if (n) return n;
      if (this.options.protocolVersion === 5) return ja(e.properties, "properties") || ja(e.will?.properties, "will.properties");
    }
    _overlongField(e, r) {
      return (Array.isArray(e) ? e.some(en) : en(e)) ? "topic" : this.options.protocolVersion === 5 ? ja(r, "properties") : void 0;
    }
    _checkOutgoingPublish(e) {
      if (e.cmd !== "publish") return;
      let r = this._overlongField(e.topic, e.properties);
      if (r) return fo("Publish", r);
      if (this.options.protocolVersion !== 5) return;
      if (e.properties?.subscriptionIdentifier !== void 0) return new Error("Publish refused: a client must not send a Subscription Identifier");
      let n = this._serverProperties;
      if (!(!n || !this.connected)) {
        if (n.maximumQoS !== void 0 && e.qos > n.maximumQoS) return new Error(`Publish refused: QoS ${e.qos} exceeds the server Maximum QoS ${n.maximumQoS}`);
        if (e.retain && n.retainAvailable === false) return new Error("Publish refused: the server does not support retained messages (Retain Available is 0)");
        if (n.maximumPacketSize && NE(e) > n.maximumPacketSize) {
          let i = BE(this._publishAsSent(e), this.options);
          if (i > n.maximumPacketSize) return new Error(`Publish refused: packet size ${i} exceeds the server Maximum Packet Size ${n.maximumPacketSize}`);
        }
      }
    }
    _publishAsSent(e) {
      let r = e.topic.toString(), { autoAssignTopicAlias: n, autoUseTopicAlias: i } = this.options;
      if (!this.topicAliasSend || r.length === 0 || e.properties?.topicAlias || !(n || i)) return e;
      let s = this.topicAliasSend.getAliasByTopic(r);
      return s ? { ...e, topic: "", properties: { ...e.properties, topicAlias: s } } : n ? { ...e, properties: { ...e.properties, topicAlias: 1 } } : e;
    }
    _failPublish(e, r, n) {
      this.log("_failPublish :: messageId %d, topic %s: %s", e.messageId, e.topic?.slice(0, 64), r.message);
      let { messageId: i } = e, s = e.qos > 0 ? this.outgoing[i] : void 0;
      if (!s) {
        n(r);
        return;
      }
      delete this.outgoing[i], this.outgoingStore.del({ messageId: i }, () => {
        this.messageIdProvider.deallocate(i), Sr(() => {
          s.cb(r), this._invokeStoreProcessingQueue();
        });
      });
    }
    _noop(e) {
      this.log("noop ::", e);
    }
    _writePacket(e, r) {
      this.log("_writePacket :: packet: %O", e), this.log("_writePacket :: emitting `packetsend`"), this.emit("packetsend", e), this.log("_writePacket :: writing to stream");
      let n = ho.default.writeToStream(e, this.stream, this.options);
      this.log("_writePacket :: writeToStream result %s", n), !n && r && r !== this.noop ? (this.log("_writePacket :: handle events on `drain` once through callback."), this.stream.once("drain", r)) : r && (this.log("_writePacket :: invoking cb"), r());
    }
    _sendPacket(e, r, n, i) {
      this.log("_sendPacket :: (%s) ::  start", this.options.clientId), n = n || this.noop, r = r || this.noop;
      let s = this._checkOutgoingPublish(e) || this._applyTopicAlias(e);
      if (s) {
        this._failPublish(e, s, r);
        return;
      }
      if (!this.connected) {
        if (e.cmd === "auth") {
          this._writePacket(e, r);
          return;
        }
        this.log("_sendPacket :: client not connected. Storing packet offline."), this._storePacket(e, r, n);
        return;
      }
      if (i) {
        this._writePacket(e, r);
        return;
      }
      switch (e.cmd) {
        case "publish":
          break;
        case "pubrel":
          this._storeAndSend(e, r, n);
          return;
        default:
          this._writePacket(e, r);
          return;
      }
      switch (e.qos) {
        case 2:
        case 1:
          this._storeAndSend(e, r, n);
          break;
        case 0:
        default:
          this._writePacket(e, r);
          break;
      }
      this.log("_sendPacket :: (%s) ::  end", this.options.clientId);
    }
    _storePacket(e, r, n) {
      this.log("_storePacket :: packet: %o", e), this.log("_storePacket :: cb? %s", !!r), n = n || this.noop;
      let i = e;
      if (i.cmd === "publish") {
        i = (0, ig.default)(e);
        let o = this._removeTopicAliasAndRecoverTopicName(i);
        if (o) return r && r(o);
      }
      let s = i.qos || 0;
      s === 0 && this.queueQoSZero || i.cmd !== "publish" ? this.queue.push({ packet: i, cb: r }) : s > 0 ? (r = this.outgoing[i.messageId] ? this.outgoing[i.messageId].cb : null, this.outgoingStore.put(i, (o) => {
        if (o) return r && r(o);
        n();
      })) : r && r(new Error("No connection to broker"));
    }
    get serverProperties() {
      return this._serverProperties;
    }
    get keepalive() {
      let e = this.connected ? this._serverProperties?.serverKeepAlive : void 0;
      return e && this.options.keepalive ? e : this.options.keepalive;
    }
    _setupKeepaliveManager() {
      this.log("_setupKeepaliveManager :: keepalive %d (seconds)", this.keepalive), !this.keepaliveManager && this.keepalive && (this.keepaliveManager = new ME.default(this, this.options.timerVariant));
    }
    _destroyKeepaliveManager() {
      this.keepaliveManager && (this.log("_destroyKeepaliveManager :: destroying keepalive manager"), this.keepaliveManager.destroy(), this.keepaliveManager = null);
    }
    reschedulePing(e = false) {
      this.keepaliveManager && this.keepalive && (e || this.options.reschedulePings) && this._reschedulePing();
    }
    _reschedulePing() {
      this.log("_reschedulePing :: rescheduling ping"), this.keepaliveManager.reschedule();
    }
    sendPing() {
      this.log("_sendPing :: sending pingreq"), this._sendPacket({ cmd: "pingreq" });
    }
    onKeepaliveTimeout() {
      this.log("onKeepaliveTimeout :: calling _cleanUp with force true"), this._cleanUp(true), this.emit("error", new Error("Keepalive timeout"));
    }
    _resubscribe() {
      this.log("_resubscribe");
      let e = Object.keys(this._resubscribeTopics);
      if (!this._firstConnection && (this.options.clean || this.options.protocolVersion >= 4 && !this.connackPacket.sessionPresent) && e.length > 0) if (this.options.resubscribe) if (this.options.protocolVersion === 5) {
        this.log("_resubscribe: protocolVersion 5");
        for (let r = 0; r < e.length; r++) {
          let n = /* @__PURE__ */ Object.create(null);
          n[e[r]] = this._resubscribeTopics[e[r]], this._subscribe(n, true, { properties: n[e[r]].properties });
        }
      } else this._subscribe(this._resubscribeTopics, true);
      else this._resubscribeTopics = /* @__PURE__ */ Object.create(null);
      this._firstConnection = false;
    }
    _onConnect(e) {
      if (this.disconnected) {
        this.emit("connect", e);
        return;
      }
      this.connackPacket = e;
      let r = !this.options.clean && (this.options.protocolVersion < 4 || e.sessionPresent === true);
      r || this._discardIncomingQoS2State();
      let n = this.options.protocolVersion === 5 && !this.options.clean && !r;
      n && this.log("_onConnect :: session not resumed, dropping sent messages from the outgoing store"), this.messageIdProvider.clear(), this.connected = true, this._setupKeepaliveManager();
      let i = () => {
        let s = this.outgoingStore.createStream(), o = () => {
          s.destroy(), s = null, this._flushStoreProcessingQueue(), u();
        }, u = () => {
          this._storeProcessing = false, this._packetIdsDuringStoreProcessing = {};
        };
        this.once("close", o), s.on("error", (f) => {
          u(), this._flushStoreProcessingQueue(), this.removeListener("close", o), this.emit("error", f);
        });
        let c = () => {
          if (!s) return;
          let f = s.read(1), d;
          if (!f) {
            s.once("readable", c);
            return;
          }
          if (this._storeProcessing = true, this._packetIdsDuringStoreProcessing[f.messageId]) {
            c();
            return;
          }
          let h = f.cmd === "publish" && !f.dup;
          if (n && !h) {
            this._discardOutgoingSessionPacket(f, c);
            return;
          }
          !this.disconnecting && !this.reconnectTimer ? (d = this.outgoing[f.messageId] ? this.outgoing[f.messageId].cb : null, this.outgoing[f.messageId] = { volatile: false, cmd: f.cmd, cb(_, p) {
            d && d(_, p), c();
          } }, this._packetIdsDuringStoreProcessing[f.messageId] = true, this.messageIdProvider.register(f.messageId) ? h ? this._sendNeverSentPacket(f) : this._sendPacket(f, void 0, void 0, true) : this.log("messageId: %d has already used.", f.messageId)) : s.destroy && s.destroy();
        };
        s.on("end", () => {
          let f = true;
          for (let d in this._packetIdsDuringStoreProcessing) if (!this._packetIdsDuringStoreProcessing[d]) {
            f = false;
            break;
          }
          this.removeListener("close", o), f ? (u(), this._invokeAllStoreProcessingQueue(), this.emit("connect", e)) : i();
        }), c();
      };
      i();
    }
    _invokeStoreProcessingQueue() {
      if (!this._storeProcessing && this._storeProcessingQueue.length > 0) {
        let e = this._storeProcessingQueue[0];
        if (e && e.invoke()) return this._storeProcessingQueue.shift(), true;
      }
      return false;
    }
    _invokeAllStoreProcessingQueue() {
      for (; this._invokeStoreProcessingQueue(); ) ;
    }
    _flushStoreProcessingQueue() {
      for (let e of this._storeProcessingQueue) e.cbStorePut && e.cbStorePut(new Error("Connection closed")), e.callback && e.callback(new Error("Connection closed"));
      this._storeProcessingQueue.splice(0);
    }
    _sendNeverSentPacket(e) {
      this.outgoingStore.put({ ...e, dup: true }, (r) => {
        r && this.log("_sendNeverSentPacket :: put error for messageId %d, sending anyway: %o", e.messageId, r), this._sendPacket(e, void 0, void 0, true);
      });
    }
    _discardOutgoingSessionPacket(e, r) {
      let { messageId: n } = e, i = this.outgoing[n];
      delete this.outgoing[n], this._packetIdsDuringStoreProcessing[n] = true, this.log("_discardOutgoingSessionPacket :: session not resumed, dropping %s %d (topic %s, %s)", e.cmd, n, e.topic, i ? "callback failed" : "no pending callback"), this.outgoingStore.del({ messageId: n }, (s) => {
        s && this.log("_discardOutgoingSessionPacket :: del error for messageId %d: %o", n, s), i && i.cb(new Error(e.cmd === "pubrel" ? "Session lost (Session Present 0) before PUBCOMP: the delivery outcome of the QoS 2 message is unknown" : "Session lost (Session Present 0): the message was sent but not acknowledged, and is not sent again")), (0, mt.nextTick)(r);
      });
    }
    _removeOutgoingAndStoreMessage(e, r) {
      delete this.outgoing[e], this.outgoingStore.del({ messageId: e }, (n, i) => {
        r(n, i), this.messageIdProvider.deallocate(e), this._invokeStoreProcessingQueue();
      });
    }
  };
  lt.default = $a;
});
var dg = H((Va) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(Va, "__esModule", { value: true });
  var LE = ya(), Wa = class {
    numberAllocator;
    lastId;
    constructor() {
      this.numberAllocator = new LE.NumberAllocator(1, 65535);
    }
    allocate() {
      return this.lastId = this.numberAllocator.alloc(), this.lastId;
    }
    getLastAllocated() {
      return this.lastId;
    }
    register(e) {
      return this.numberAllocator.use(e);
    }
    deallocate(e) {
      this.numberAllocator.free(e);
    }
    clear() {
      this.numberAllocator.clear();
    }
  };
  Va.default = Wa;
});
function qE() {
  if (hg) return Ha;
  hg = true;
  let t = 2147483647, e = 36, r = 1, n = 26, i = 38, s = 700, o = 72, u = 128, c = "-", f = /^xn--/, d = /[^\0-\x7F]/, h = /[\x2E\u3002\uFF0E\uFF61]/g, _ = { overflow: "Overflow: input needs wider integers to process", "not-basic": "Illegal input >= 0x80 (not a basic code point)", "invalid-input": "Invalid input" }, p = e - r, I2 = Math.floor, S = String.fromCharCode;
  function b(W) {
    throw new RangeError(_[W]);
  }
  function m(W, G2) {
    let J = [], ee = W.length;
    for (; ee--; ) J[ee] = G2(W[ee]);
    return J;
  }
  function w(W, G2) {
    let J = W.split("@"), ee = "";
    J.length > 1 && (ee = J[0] + "@", W = J[1]), W = W.replace(h, ".");
    let z = W.split("."), V = m(z, G2).join(".");
    return ee + V;
  }
  function R(W) {
    let G2 = [], J = 0, ee = W.length;
    for (; J < ee; ) {
      let z = W.charCodeAt(J++);
      if (z >= 55296 && z <= 56319 && J < ee) {
        let V = W.charCodeAt(J++);
        (V & 64512) == 56320 ? G2.push(((z & 1023) << 10) + (V & 1023) + 65536) : (G2.push(z), J--);
      } else G2.push(z);
    }
    return G2;
  }
  let A = (W) => String.fromCodePoint(...W), y = function(W) {
    return W >= 48 && W < 58 ? 26 + (W - 48) : W >= 65 && W < 91 ? W - 65 : W >= 97 && W < 123 ? W - 97 : e;
  }, O = function(W, G2) {
    return W + 22 + 75 * (W < 26) - ((G2 != 0) << 5);
  }, v = function(W, G2, J) {
    let ee = 0;
    for (W = J ? I2(W / s) : W >> 1, W += I2(W / G2); W > p * n >> 1; ee += e) W = I2(W / p);
    return I2(ee + (p + 1) * W / (W + i));
  }, B = function(W) {
    let G2 = [], J = W.length, ee = 0, z = u, V = o, te = W.lastIndexOf(c);
    te < 0 && (te = 0);
    for (let Y = 0; Y < te; ++Y) W.charCodeAt(Y) >= 128 && b("not-basic"), G2.push(W.charCodeAt(Y));
    for (let Y = te > 0 ? te + 1 : 0; Y < J; ) {
      let X = ee;
      for (let Z = 1, ne = e; ; ne += e) {
        Y >= J && b("invalid-input");
        let de = y(W.charCodeAt(Y++));
        de >= e && b("invalid-input"), de > I2((t - ee) / Z) && b("overflow"), ee += de * Z;
        let me = ne <= V ? r : ne >= V + n ? n : ne - V;
        if (de < me) break;
        let ye = e - me;
        Z > I2(t / ye) && b("overflow"), Z *= ye;
      }
      let ce = G2.length + 1;
      V = v(ee - X, ce, X == 0), I2(ee / ce) > t - z && b("overflow"), z += I2(ee / ce), ee %= ce, G2.splice(ee++, 0, z);
    }
    return String.fromCodePoint(...G2);
  }, D = function(W) {
    let G2 = [];
    W = R(W);
    let J = W.length, ee = u, z = 0, V = o;
    for (let X of W) X < 128 && G2.push(S(X));
    let te = G2.length, Y = te;
    for (te && G2.push(c); Y < J; ) {
      let X = t;
      for (let Z of W) Z >= ee && Z < X && (X = Z);
      let ce = Y + 1;
      X - ee > I2((t - z) / ce) && b("overflow"), z += (X - ee) * ce, ee = X;
      for (let Z of W) if (Z < ee && ++z > t && b("overflow"), Z === ee) {
        let ne = z;
        for (let de = e; ; de += e) {
          let me = de <= V ? r : de >= V + n ? n : de - V;
          if (ne < me) break;
          let ye = ne - me, Ae = e - me;
          G2.push(S(O(me + ye % Ae, 0))), ne = I2(ye / Ae);
        }
        G2.push(S(O(ne, 0))), V = v(z, ce, Y === te), z = 0, ++Y;
      }
      ++z, ++ee;
    }
    return G2.join("");
  };
  return Ha = { version: "2.3.1", ucs2: { decode: R, encode: A }, decode: B, encode: D, toASCII: function(W) {
    return w(W, function(G2) {
      return d.test(G2) ? "xn--" + D(G2) : G2;
    });
  }, toUnicode: function(W) {
    return w(W, function(G2) {
      return f.test(G2) ? B(G2.slice(4).toLowerCase()) : G2;
    });
  } }, Ha;
}
var Ha;
var hg;
var er;
var p8;
var g8;
var y8;
var b8;
var m8;
var _8;
var pg = je(() => {
  x();
  T();
  P2();
  Ha = {}, hg = false;
  er = qE(), p8 = er.decode, g8 = er.encode, y8 = er.toASCII, b8 = er.toUnicode, m8 = er.ucs2, _8 = er.version;
});
function DE() {
  return gg || (gg = true, za = function() {
    if (typeof Symbol != "function" || typeof Object.getOwnPropertySymbols != "function") return false;
    if (typeof Symbol.iterator == "symbol") return true;
    var e = {}, r = /* @__PURE__ */ Symbol("test"), n = Object(r);
    if (typeof r == "string" || Object.prototype.toString.call(r) !== "[object Symbol]" || Object.prototype.toString.call(n) !== "[object Symbol]") return false;
    var i = 42;
    e[r] = i;
    for (r in e) return false;
    if (typeof Object.keys == "function" && Object.keys(e).length !== 0 || typeof Object.getOwnPropertyNames == "function" && Object.getOwnPropertyNames(e).length !== 0) return false;
    var s = Object.getOwnPropertySymbols(e);
    if (s.length !== 1 || s[0] !== r || !Object.prototype.propertyIsEnumerable.call(e, r)) return false;
    if (typeof Object.getOwnPropertyDescriptor == "function") {
      var o = Object.getOwnPropertyDescriptor(e, r);
      if (o.value !== i || o.enumerable !== true) return false;
    }
    return true;
  }), za;
}
function UE() {
  return yg || (yg = true, Ga = Error), Ga;
}
function FE() {
  return bg || (bg = true, Qa = EvalError), Qa;
}
function jE() {
  return mg || (mg = true, Ka = RangeError), Ka;
}
function $E() {
  return _g || (_g = true, Ya = ReferenceError), Ya;
}
function Lg() {
  return wg || (wg = true, Ja = SyntaxError), Ja;
}
function tn() {
  return vg || (vg = true, Xa = TypeError), Xa;
}
function WE() {
  return Sg || (Sg = true, Za = URIError), Za;
}
function VE() {
  if (Eg) return eu;
  Eg = true;
  var t = typeof Symbol < "u" && Symbol, e = DE();
  return eu = function() {
    return typeof t != "function" || typeof Symbol != "function" || typeof t("foo") != "symbol" || typeof /* @__PURE__ */ Symbol("bar") != "symbol" ? false : e();
  }, eu;
}
function HE() {
  if (Ag) return tu;
  Ag = true;
  var t = { __proto__: null, foo: {} }, e = Object;
  return tu = function() {
    return { __proto__: t }.foo === t.foo && !(t instanceof e);
  }, tu;
}
function zE() {
  if (Ig) return ru;
  Ig = true;
  var t = "Function.prototype.bind called on incompatible ", e = Object.prototype.toString, r = Math.max, n = "[object Function]", i = function(c, f) {
    for (var d = [], h = 0; h < c.length; h += 1) d[h] = c[h];
    for (var _ = 0; _ < f.length; _ += 1) d[_ + c.length] = f[_];
    return d;
  }, s = function(c, f) {
    for (var d = [], h = f, _ = 0; h < c.length; h += 1, _ += 1) d[_] = c[h];
    return d;
  }, o = function(u, c) {
    for (var f = "", d = 0; d < u.length; d += 1) f += u[d], d + 1 < u.length && (f += c);
    return f;
  };
  return ru = function(c) {
    var f = this;
    if (typeof f != "function" || e.apply(f) !== n) throw new TypeError(t + f);
    for (var d = s(arguments, 1), h, _ = function() {
      if (this instanceof h) {
        var m = f.apply(this, i(d, arguments));
        return Object(m) === m ? m : this;
      }
      return f.apply(c, i(d, arguments));
    }, p = r(0, f.length - d.length), I2 = [], S = 0; S < p; S++) I2[S] = "$" + S;
    if (h = Function("binder", "return function (" + o(I2, ",") + "){ return binder.apply(this,arguments); }")(_), f.prototype) {
      var b = function() {
      };
      b.prototype = f.prototype, h.prototype = new b(), b.prototype = null;
    }
    return h;
  }, ru;
}
function du() {
  if (xg) return nu;
  xg = true;
  var t = zE();
  return nu = Function.prototype.bind || t, nu;
}
function GE() {
  if (Pg) return iu;
  Pg = true;
  var t = Function.prototype.call, e = Object.prototype.hasOwnProperty, r = du();
  return iu = r.call(t, e), iu;
}
function Er() {
  if (Tg) return ou;
  Tg = true;
  var t, e = UE(), r = FE(), n = jE(), i = $E(), s = Lg(), o = tn(), u = WE(), c = Function, f = function(z) {
    try {
      return c('"use strict"; return (' + z + ").constructor;")();
    } catch {
    }
  }, d = Object.getOwnPropertyDescriptor;
  if (d) try {
    d({}, "");
  } catch {
    d = null;
  }
  var h = function() {
    throw new o();
  }, _ = d ? (function() {
    try {
      return arguments.callee, h;
    } catch {
      try {
        return d(arguments, "callee").get;
      } catch {
        return h;
      }
    }
  })() : h, p = VE()(), I2 = HE()(), S = Object.getPrototypeOf || (I2 ? function(z) {
    return z.__proto__;
  } : null), b = {}, m = typeof Uint8Array > "u" || !S ? t : S(Uint8Array), w = { __proto__: null, "%AggregateError%": typeof AggregateError > "u" ? t : AggregateError, "%Array%": Array, "%ArrayBuffer%": typeof ArrayBuffer > "u" ? t : ArrayBuffer, "%ArrayIteratorPrototype%": p && S ? S([][Symbol.iterator]()) : t, "%AsyncFromSyncIteratorPrototype%": t, "%AsyncFunction%": b, "%AsyncGenerator%": b, "%AsyncGeneratorFunction%": b, "%AsyncIteratorPrototype%": b, "%Atomics%": typeof Atomics > "u" ? t : Atomics, "%BigInt%": typeof BigInt > "u" ? t : BigInt, "%BigInt64Array%": typeof BigInt64Array > "u" ? t : BigInt64Array, "%BigUint64Array%": typeof BigUint64Array > "u" ? t : BigUint64Array, "%Boolean%": Boolean, "%DataView%": typeof DataView > "u" ? t : DataView, "%Date%": Date, "%decodeURI%": decodeURI, "%decodeURIComponent%": decodeURIComponent, "%encodeURI%": encodeURI, "%encodeURIComponent%": encodeURIComponent, "%Error%": e, "%eval%": eval, "%EvalError%": r, "%Float32Array%": typeof Float32Array > "u" ? t : Float32Array, "%Float64Array%": typeof Float64Array > "u" ? t : Float64Array, "%FinalizationRegistry%": typeof FinalizationRegistry > "u" ? t : FinalizationRegistry, "%Function%": c, "%GeneratorFunction%": b, "%Int8Array%": typeof Int8Array > "u" ? t : Int8Array, "%Int16Array%": typeof Int16Array > "u" ? t : Int16Array, "%Int32Array%": typeof Int32Array > "u" ? t : Int32Array, "%isFinite%": isFinite, "%isNaN%": isNaN, "%IteratorPrototype%": p && S ? S(S([][Symbol.iterator]())) : t, "%JSON%": typeof JSON == "object" ? JSON : t, "%Map%": typeof Map > "u" ? t : Map, "%MapIteratorPrototype%": typeof Map > "u" || !p || !S ? t : S((/* @__PURE__ */ new Map())[Symbol.iterator]()), "%Math%": Math, "%Number%": Number, "%Object%": Object, "%parseFloat%": parseFloat, "%parseInt%": parseInt, "%Promise%": typeof Promise > "u" ? t : Promise, "%Proxy%": typeof Proxy > "u" ? t : Proxy, "%RangeError%": n, "%ReferenceError%": i, "%Reflect%": typeof Reflect > "u" ? t : Reflect, "%RegExp%": RegExp, "%Set%": typeof Set > "u" ? t : Set, "%SetIteratorPrototype%": typeof Set > "u" || !p || !S ? t : S((/* @__PURE__ */ new Set())[Symbol.iterator]()), "%SharedArrayBuffer%": typeof SharedArrayBuffer > "u" ? t : SharedArrayBuffer, "%String%": String, "%StringIteratorPrototype%": p && S ? S(""[Symbol.iterator]()) : t, "%Symbol%": p ? Symbol : t, "%SyntaxError%": s, "%ThrowTypeError%": _, "%TypedArray%": m, "%TypeError%": o, "%Uint8Array%": typeof Uint8Array > "u" ? t : Uint8Array, "%Uint8ClampedArray%": typeof Uint8ClampedArray > "u" ? t : Uint8ClampedArray, "%Uint16Array%": typeof Uint16Array > "u" ? t : Uint16Array, "%Uint32Array%": typeof Uint32Array > "u" ? t : Uint32Array, "%URIError%": u, "%WeakMap%": typeof WeakMap > "u" ? t : WeakMap, "%WeakRef%": typeof WeakRef > "u" ? t : WeakRef, "%WeakSet%": typeof WeakSet > "u" ? t : WeakSet };
  if (S) try {
    null.error;
  } catch (z) {
    var R = S(S(z));
    w["%Error.prototype%"] = R;
  }
  var A = function z(V) {
    var te;
    if (V === "%AsyncFunction%") te = f("async function () {}");
    else if (V === "%GeneratorFunction%") te = f("function* () {}");
    else if (V === "%AsyncGeneratorFunction%") te = f("async function* () {}");
    else if (V === "%AsyncGenerator%") {
      var Y = z("%AsyncGeneratorFunction%");
      Y && (te = Y.prototype);
    } else if (V === "%AsyncIteratorPrototype%") {
      var X = z("%AsyncGenerator%");
      X && S && (te = S(X.prototype));
    }
    return w[V] = te, te;
  }, y = { __proto__: null, "%ArrayBufferPrototype%": ["ArrayBuffer", "prototype"], "%ArrayPrototype%": ["Array", "prototype"], "%ArrayProto_entries%": ["Array", "prototype", "entries"], "%ArrayProto_forEach%": ["Array", "prototype", "forEach"], "%ArrayProto_keys%": ["Array", "prototype", "keys"], "%ArrayProto_values%": ["Array", "prototype", "values"], "%AsyncFunctionPrototype%": ["AsyncFunction", "prototype"], "%AsyncGenerator%": ["AsyncGeneratorFunction", "prototype"], "%AsyncGeneratorPrototype%": ["AsyncGeneratorFunction", "prototype", "prototype"], "%BooleanPrototype%": ["Boolean", "prototype"], "%DataViewPrototype%": ["DataView", "prototype"], "%DatePrototype%": ["Date", "prototype"], "%ErrorPrototype%": ["Error", "prototype"], "%EvalErrorPrototype%": ["EvalError", "prototype"], "%Float32ArrayPrototype%": ["Float32Array", "prototype"], "%Float64ArrayPrototype%": ["Float64Array", "prototype"], "%FunctionPrototype%": ["Function", "prototype"], "%Generator%": ["GeneratorFunction", "prototype"], "%GeneratorPrototype%": ["GeneratorFunction", "prototype", "prototype"], "%Int8ArrayPrototype%": ["Int8Array", "prototype"], "%Int16ArrayPrototype%": ["Int16Array", "prototype"], "%Int32ArrayPrototype%": ["Int32Array", "prototype"], "%JSONParse%": ["JSON", "parse"], "%JSONStringify%": ["JSON", "stringify"], "%MapPrototype%": ["Map", "prototype"], "%NumberPrototype%": ["Number", "prototype"], "%ObjectPrototype%": ["Object", "prototype"], "%ObjProto_toString%": ["Object", "prototype", "toString"], "%ObjProto_valueOf%": ["Object", "prototype", "valueOf"], "%PromisePrototype%": ["Promise", "prototype"], "%PromiseProto_then%": ["Promise", "prototype", "then"], "%Promise_all%": ["Promise", "all"], "%Promise_reject%": ["Promise", "reject"], "%Promise_resolve%": ["Promise", "resolve"], "%RangeErrorPrototype%": ["RangeError", "prototype"], "%ReferenceErrorPrototype%": ["ReferenceError", "prototype"], "%RegExpPrototype%": ["RegExp", "prototype"], "%SetPrototype%": ["Set", "prototype"], "%SharedArrayBufferPrototype%": ["SharedArrayBuffer", "prototype"], "%StringPrototype%": ["String", "prototype"], "%SymbolPrototype%": ["Symbol", "prototype"], "%SyntaxErrorPrototype%": ["SyntaxError", "prototype"], "%TypedArrayPrototype%": ["TypedArray", "prototype"], "%TypeErrorPrototype%": ["TypeError", "prototype"], "%Uint8ArrayPrototype%": ["Uint8Array", "prototype"], "%Uint8ClampedArrayPrototype%": ["Uint8ClampedArray", "prototype"], "%Uint16ArrayPrototype%": ["Uint16Array", "prototype"], "%Uint32ArrayPrototype%": ["Uint32Array", "prototype"], "%URIErrorPrototype%": ["URIError", "prototype"], "%WeakMapPrototype%": ["WeakMap", "prototype"], "%WeakSetPrototype%": ["WeakSet", "prototype"] }, O = du(), v = GE(), B = O.call(Function.call, Array.prototype.concat), D = O.call(Function.apply, Array.prototype.splice), q = O.call(Function.call, String.prototype.replace), K = O.call(Function.call, String.prototype.slice), U = O.call(Function.call, RegExp.prototype.exec), W = /[^%.[\]]+|\[(?:(-?\d+(?:\.\d+)?)|(["'])((?:(?!\2)[^\\]|\\.)*?)\2)\]|(?=(?:\.|\[\])(?:\.|\[\]|%$))/g, G2 = /\\(\\)?/g, J = function(V) {
    var te = K(V, 0, 1), Y = K(V, -1);
    if (te === "%" && Y !== "%") throw new s("invalid intrinsic syntax, expected closing `%`");
    if (Y === "%" && te !== "%") throw new s("invalid intrinsic syntax, expected opening `%`");
    var X = [];
    return q(V, W, function(ce, Z, ne, de) {
      X[X.length] = ne ? q(de, G2, "$1") : Z || ce;
    }), X;
  }, ee = function(V, te) {
    var Y = V, X;
    if (v(y, Y) && (X = y[Y], Y = "%" + X[0] + "%"), v(w, Y)) {
      var ce = w[Y];
      if (ce === b && (ce = A(Y)), typeof ce > "u" && !te) throw new o("intrinsic " + V + " exists, but is not available. Please file an issue!");
      return { alias: X, name: Y, value: ce };
    }
    throw new s("intrinsic " + V + " does not exist!");
  };
  return ou = function(V, te) {
    if (typeof V != "string" || V.length === 0) throw new o("intrinsic name must be a non-empty string");
    if (arguments.length > 1 && typeof te != "boolean") throw new o('"allowMissing" argument must be a boolean');
    if (U(/^%?[^%]*%?$/, V) === null) throw new s("`%` may not be present anywhere but at the beginning and end of the intrinsic name");
    var Y = J(V), X = Y.length > 0 ? Y[0] : "", ce = ee("%" + X + "%", te), Z = ce.name, ne = ce.value, de = false, me = ce.alias;
    me && (X = me[0], D(Y, B([0, 1], me)));
    for (var ye = 1, Ae = true; ye < Y.length; ye += 1) {
      var we = Y[ye], ve = K(we, 0, 1), Te = K(we, -1);
      if ((ve === '"' || ve === "'" || ve === "`" || Te === '"' || Te === "'" || Te === "`") && ve !== Te) throw new s("property names with quotes must have matching quotes");
      if ((we === "constructor" || !Ae) && (de = true), X += "." + we, Z = "%" + X + "%", v(w, Z)) ne = w[Z];
      else if (ne != null) {
        if (!(we in ne)) {
          if (!te) throw new o("base intrinsic for " + V + " exists, but the property is not available.");
          return;
        }
        if (d && ye + 1 >= Y.length) {
          var xe = d(ne, we);
          Ae = !!xe, Ae && "get" in xe && !("originalValue" in xe.get) ? ne = xe.get : ne = ne[we];
        } else Ae = v(ne, we), ne = ne[we];
        Ae && !de && (w[Z] = ne);
      }
    }
    return ne;
  }, ou;
}
function hu() {
  if (Og) return su;
  Og = true;
  var t = Er(), e = t("%Object.defineProperty%", true) || false;
  if (e) try {
    e({}, "a", { value: 1 });
  } catch {
    e = false;
  }
  return su = e, su;
}
function qg() {
  if (Rg) return au;
  Rg = true;
  var t = Er(), e = t("%Object.getOwnPropertyDescriptor%", true);
  if (e) try {
    e([], "length");
  } catch {
    e = null;
  }
  return au = e, au;
}
function QE() {
  if (kg) return uu;
  kg = true;
  var t = hu(), e = Lg(), r = tn(), n = qg();
  return uu = function(s, o, u) {
    if (!s || typeof s != "object" && typeof s != "function") throw new r("`obj` must be an object or a function`");
    if (typeof o != "string" && typeof o != "symbol") throw new r("`property` must be a string or a symbol`");
    if (arguments.length > 3 && typeof arguments[3] != "boolean" && arguments[3] !== null) throw new r("`nonEnumerable`, if provided, must be a boolean or null");
    if (arguments.length > 4 && typeof arguments[4] != "boolean" && arguments[4] !== null) throw new r("`nonWritable`, if provided, must be a boolean or null");
    if (arguments.length > 5 && typeof arguments[5] != "boolean" && arguments[5] !== null) throw new r("`nonConfigurable`, if provided, must be a boolean or null");
    if (arguments.length > 6 && typeof arguments[6] != "boolean") throw new r("`loose`, if provided, must be a boolean");
    var c = arguments.length > 3 ? arguments[3] : null, f = arguments.length > 4 ? arguments[4] : null, d = arguments.length > 5 ? arguments[5] : null, h = arguments.length > 6 ? arguments[6] : false, _ = !!n && n(s, o);
    if (t) t(s, o, { configurable: d === null && _ ? _.configurable : !d, enumerable: c === null && _ ? _.enumerable : !c, value: u, writable: f === null && _ ? _.writable : !f });
    else if (h || !c && !f && !d) s[o] = u;
    else throw new e("This environment does not support defining a property as non-configurable, non-writable, or non-enumerable.");
  }, uu;
}
function KE() {
  if (Cg) return lu;
  Cg = true;
  var t = hu(), e = function() {
    return !!t;
  };
  return e.hasArrayLengthDefineBug = function() {
    if (!t) return null;
    try {
      return t([], "length", { value: 1 }).length !== 1;
    } catch {
      return true;
    }
  }, lu = e, lu;
}
function YE() {
  if (Mg) return cu;
  Mg = true;
  var t = Er(), e = QE(), r = KE()(), n = qg(), i = tn(), s = t("%Math.floor%");
  return cu = function(u, c) {
    if (typeof u != "function") throw new i("`fn` is not a function");
    if (typeof c != "number" || c < 0 || c > 4294967295 || s(c) !== c) throw new i("`length` must be a positive 32-bit integer");
    var f = arguments.length > 2 && !!arguments[2], d = true, h = true;
    if ("length" in u && n) {
      var _ = n(u, "length");
      _ && !_.configurable && (d = false), _ && !_.writable && (h = false);
    }
    return (d || h || !f) && (r ? e(u, "length", c, true, true) : e(u, "length", c)), u;
  }, cu;
}
function JE() {
  if (Bg) return Xn;
  Bg = true;
  var t = du(), e = Er(), r = YE(), n = tn(), i = e("%Function.prototype.apply%"), s = e("%Function.prototype.call%"), o = e("%Reflect.apply%", true) || t.call(s, i), u = hu(), c = e("%Math.max%");
  Xn = function(h) {
    if (typeof h != "function") throw new n("a function is required");
    var _ = o(t, s, arguments);
    return r(_, 1 + c(0, h.length - (arguments.length - 1)), true);
  };
  var f = function() {
    return o(t, i, arguments);
  };
  return u ? u(Xn, "apply", { value: f }) : Xn.apply = f, Xn;
}
function Dg() {
  if (Ng) return fu;
  Ng = true;
  var t = Er(), e = JE(), r = e(t("String.prototype.indexOf"));
  return fu = function(i, s) {
    var o = t(i, !!s);
    return typeof o == "function" && r(i, ".prototype.") > -1 ? e(o) : o;
  }, fu;
}
var za;
var gg;
var Ga;
var yg;
var Qa;
var bg;
var Ka;
var mg;
var Ya;
var _g;
var Ja;
var wg;
var Xa;
var vg;
var Za;
var Sg;
var eu;
var Eg;
var tu;
var Ag;
var ru;
var Ig;
var nu;
var xg;
var iu;
var Pg;
var ou;
var Tg;
var su;
var Og;
var au;
var Rg;
var uu;
var kg;
var lu;
var Cg;
var cu;
var Mg;
var Xn;
var Bg;
var fu;
var Ng;
var Ug = je(() => {
  x();
  T();
  P2();
  za = {}, gg = false;
  Ga = {}, yg = false;
  Qa = {}, bg = false;
  Ka = {}, mg = false;
  Ya = {}, _g = false;
  Ja = {}, wg = false;
  Xa = {}, vg = false;
  Za = {}, Sg = false;
  eu = {}, Eg = false;
  tu = {}, Ag = false;
  ru = {}, Ig = false;
  nu = {}, xg = false;
  iu = {}, Pg = false;
  ou = {}, Tg = false;
  su = {}, Og = false;
  au = {}, Rg = false;
  uu = {}, kg = false;
  lu = {}, Cg = false;
  cu = {}, Mg = false;
  Xn = {}, Bg = false;
  fu = {}, Ng = false;
});
function bu(t) {
  throw new Error("Node.js process " + t + " is not supported by JSPM core outside of Node.js");
}
function XE() {
  !rn || !Ar || (rn = false, Ar.length ? Lt = Ar.concat(Lt) : yo = -1, Lt.length && Fg());
}
function Fg() {
  if (!rn) {
    var t = setTimeout(XE, 0);
    rn = true;
    for (var e = Lt.length; e; ) {
      for (Ar = Lt, Lt = []; ++yo < e; ) Ar && Ar[yo].run();
      yo = -1, e = Lt.length;
    }
    Ar = null, rn = false, clearTimeout(t);
  }
}
function ZE(t) {
  var e = new Array(arguments.length - 1);
  if (arguments.length > 1) for (var r = 1; r < arguments.length; r++) e[r - 1] = arguments[r];
  Lt.push(new jg(t, e)), Lt.length === 1 && !rn && setTimeout(Fg, 0);
}
function jg(t, e) {
  this.fun = t, this.array = e;
}
function Fe() {
}
function y1(t) {
  bu("_linkedBinding");
}
function w1(t) {
  bu("dlopen");
}
function v1() {
  return [];
}
function S1() {
  return [];
}
function k1(t, e) {
  if (!t) throw new Error(e || "assertion error");
}
function N1() {
  return false;
}
function X1() {
  return tr.now() / 1e3;
}
function yu(t) {
  var e = Math.floor((Date.now() - tr.now()) * 1e-3), r = tr.now() * 1e-3, n = Math.floor(r) + e, i = Math.floor(r % 1 * 1e9);
  return t && (n = n - t[0], i = i - t[1], i < 0 && (n--, i += gu)), [n, i];
}
function rr() {
  return _u;
}
function cA(t) {
  return [];
}
var Lt;
var rn;
var Ar;
var yo;
var e1;
var t1;
var r1;
var n1;
var i1;
var o1;
var s1;
var a1;
var u1;
var l1;
var c1;
var f1;
var d1;
var h1;
var p1;
var g1;
var b1;
var m1;
var _1;
var E1;
var A1;
var mu;
var I1;
var x1;
var P1;
var T1;
var O1;
var R1;
var C1;
var M1;
var B1;
var L1;
var q1;
var D1;
var U1;
var F1;
var j1;
var $1;
var W1;
var V1;
var H1;
var z1;
var G1;
var Q1;
var K1;
var Y1;
var J1;
var tr;
var pu;
var gu;
var Z1;
var eA;
var tA;
var rA;
var nA;
var iA;
var oA;
var sA;
var aA;
var uA;
var lA;
var _u;
var wu = je(() => {
  x();
  T();
  P2();
  Lt = [], rn = false, yo = -1;
  jg.prototype.run = function() {
    this.fun.apply(null, this.array);
  };
  e1 = "browser", t1 = "x64", r1 = "browser", n1 = { PATH: "/usr/bin", LANG: navigator.language + ".UTF-8", PWD: "/", HOME: "/home", TMP: "/tmp" }, i1 = ["/usr/bin/node"], o1 = [], s1 = "v16.8.0", a1 = {}, u1 = function(t, e) {
    console.warn((e ? e + ": " : "") + t);
  }, l1 = function(t) {
    bu("binding");
  }, c1 = function(t) {
    return 0;
  }, f1 = function() {
    return "/";
  }, d1 = function(t) {
  }, h1 = { name: "node", sourceUrl: "", headersUrl: "", libUrl: "" };
  p1 = Fe, g1 = [];
  b1 = {}, m1 = false, _1 = {};
  E1 = Fe, A1 = Fe, mu = function() {
    return {};
  }, I1 = mu, x1 = mu, P1 = Fe, T1 = Fe, O1 = Fe, R1 = {};
  C1 = { inspector: false, debug: false, uv: false, ipv6: false, tls_alpn: false, tls_sni: false, tls_ocsp: false, tls: false, cached_builtins: true }, M1 = Fe, B1 = Fe;
  L1 = Fe, q1 = Fe, D1 = Fe, U1 = Fe, F1 = Fe, j1 = void 0, $1 = void 0, W1 = void 0, V1 = Fe, H1 = 2, z1 = 1, G1 = "/bin/usr/node", Q1 = 9229, K1 = "node", Y1 = [], J1 = Fe, tr = { now: typeof performance < "u" ? performance.now.bind(performance) : void 0, timing: typeof performance < "u" ? performance.timing : void 0 };
  tr.now === void 0 && (pu = Date.now(), tr.timing && tr.timing.navigationStart && (pu = tr.timing.navigationStart), tr.now = () => Date.now() - pu);
  gu = 1e9;
  yu.bigint = function(t) {
    var e = yu(t);
    return typeof BigInt > "u" ? e[0] * gu + e[1] : BigInt(e[0] * gu) + BigInt(e[1]);
  };
  Z1 = 10, eA = {}, tA = 0;
  rA = rr, nA = rr, iA = rr, oA = rr, sA = rr, aA = Fe, uA = rr, lA = rr;
  _u = { version: s1, versions: a1, arch: t1, platform: r1, release: h1, _rawDebug: p1, moduleLoadList: g1, binding: l1, _linkedBinding: y1, _events: eA, _eventsCount: tA, _maxListeners: Z1, on: rr, addListener: rA, once: nA, off: iA, removeListener: oA, removeAllListeners: sA, emit: aA, prependListener: uA, prependOnceListener: lA, listeners: cA, domain: b1, _exiting: m1, config: _1, dlopen: w1, uptime: X1, _getActiveRequests: v1, _getActiveHandles: S1, reallyExit: E1, _kill: A1, cpuUsage: mu, resourceUsage: I1, memoryUsage: x1, kill: P1, exit: T1, openStdin: O1, allowedNodeEnvironmentFlags: R1, assert: k1, features: C1, _fatalExceptions: M1, setUncaughtExceptionCaptureCallback: B1, hasUncaughtExceptionCaptureCallback: N1, emitWarning: u1, nextTick: ZE, _tickCallback: L1, _debugProcess: q1, _debugEnd: D1, _startProfilerIdleNotifier: U1, _stopProfilerIdleNotifier: F1, stdout: j1, stdin: W1, stderr: $1, abort: V1, umask: c1, chdir: d1, cwd: f1, env: n1, title: e1, argv: i1, execArgv: o1, pid: H1, ppid: z1, execPath: G1, debugPort: Q1, hrtime: yu, argv0: K1, _preload_modules: Y1, setSourceMapsEnabled: J1 };
});
function fA() {
  if ($g) return vu;
  $g = true;
  var t = _u;
  function e(s) {
    if (typeof s != "string") throw new TypeError("Path must be a string. Received " + JSON.stringify(s));
  }
  function r(s, o) {
    for (var u = "", c = 0, f = -1, d = 0, h, _ = 0; _ <= s.length; ++_) {
      if (_ < s.length) h = s.charCodeAt(_);
      else {
        if (h === 47) break;
        h = 47;
      }
      if (h === 47) {
        if (!(f === _ - 1 || d === 1)) if (f !== _ - 1 && d === 2) {
          if (u.length < 2 || c !== 2 || u.charCodeAt(u.length - 1) !== 46 || u.charCodeAt(u.length - 2) !== 46) {
            if (u.length > 2) {
              var p = u.lastIndexOf("/");
              if (p !== u.length - 1) {
                p === -1 ? (u = "", c = 0) : (u = u.slice(0, p), c = u.length - 1 - u.lastIndexOf("/")), f = _, d = 0;
                continue;
              }
            } else if (u.length === 2 || u.length === 1) {
              u = "", c = 0, f = _, d = 0;
              continue;
            }
          }
          o && (u.length > 0 ? u += "/.." : u = "..", c = 2);
        } else u.length > 0 ? u += "/" + s.slice(f + 1, _) : u = s.slice(f + 1, _), c = _ - f - 1;
        f = _, d = 0;
      } else h === 46 && d !== -1 ? ++d : d = -1;
    }
    return u;
  }
  function n(s, o) {
    var u = o.dir || o.root, c = o.base || (o.name || "") + (o.ext || "");
    return u ? u === o.root ? u + c : u + s + c : c;
  }
  var i = { resolve: function() {
    for (var o = "", u = false, c, f = arguments.length - 1; f >= -1 && !u; f--) {
      var d;
      f >= 0 ? d = arguments[f] : (c === void 0 && (c = t.cwd()), d = c), e(d), d.length !== 0 && (o = d + "/" + o, u = d.charCodeAt(0) === 47);
    }
    return o = r(o, !u), u ? o.length > 0 ? "/" + o : "/" : o.length > 0 ? o : ".";
  }, normalize: function(o) {
    if (e(o), o.length === 0) return ".";
    var u = o.charCodeAt(0) === 47, c = o.charCodeAt(o.length - 1) === 47;
    return o = r(o, !u), o.length === 0 && !u && (o = "."), o.length > 0 && c && (o += "/"), u ? "/" + o : o;
  }, isAbsolute: function(o) {
    return e(o), o.length > 0 && o.charCodeAt(0) === 47;
  }, join: function() {
    if (arguments.length === 0) return ".";
    for (var o, u = 0; u < arguments.length; ++u) {
      var c = arguments[u];
      e(c), c.length > 0 && (o === void 0 ? o = c : o += "/" + c);
    }
    return o === void 0 ? "." : i.normalize(o);
  }, relative: function(o, u) {
    if (e(o), e(u), o === u || (o = i.resolve(o), u = i.resolve(u), o === u)) return "";
    for (var c = 1; c < o.length && o.charCodeAt(c) === 47; ++c) ;
    for (var f = o.length, d = f - c, h = 1; h < u.length && u.charCodeAt(h) === 47; ++h) ;
    for (var _ = u.length, p = _ - h, I2 = d < p ? d : p, S = -1, b = 0; b <= I2; ++b) {
      if (b === I2) {
        if (p > I2) {
          if (u.charCodeAt(h + b) === 47) return u.slice(h + b + 1);
          if (b === 0) return u.slice(h + b);
        } else d > I2 && (o.charCodeAt(c + b) === 47 ? S = b : b === 0 && (S = 0));
        break;
      }
      var m = o.charCodeAt(c + b), w = u.charCodeAt(h + b);
      if (m !== w) break;
      m === 47 && (S = b);
    }
    var R = "";
    for (b = c + S + 1; b <= f; ++b) (b === f || o.charCodeAt(b) === 47) && (R.length === 0 ? R += ".." : R += "/..");
    return R.length > 0 ? R + u.slice(h + S) : (h += S, u.charCodeAt(h) === 47 && ++h, u.slice(h));
  }, _makeLong: function(o) {
    return o;
  }, dirname: function(o) {
    if (e(o), o.length === 0) return ".";
    for (var u = o.charCodeAt(0), c = u === 47, f = -1, d = true, h = o.length - 1; h >= 1; --h) if (u = o.charCodeAt(h), u === 47) {
      if (!d) {
        f = h;
        break;
      }
    } else d = false;
    return f === -1 ? c ? "/" : "." : c && f === 1 ? "//" : o.slice(0, f);
  }, basename: function(o, u) {
    if (u !== void 0 && typeof u != "string") throw new TypeError('"ext" argument must be a string');
    e(o);
    var c = 0, f = -1, d = true, h;
    if (u !== void 0 && u.length > 0 && u.length <= o.length) {
      if (u.length === o.length && u === o) return "";
      var _ = u.length - 1, p = -1;
      for (h = o.length - 1; h >= 0; --h) {
        var I2 = o.charCodeAt(h);
        if (I2 === 47) {
          if (!d) {
            c = h + 1;
            break;
          }
        } else p === -1 && (d = false, p = h + 1), _ >= 0 && (I2 === u.charCodeAt(_) ? --_ === -1 && (f = h) : (_ = -1, f = p));
      }
      return c === f ? f = p : f === -1 && (f = o.length), o.slice(c, f);
    } else {
      for (h = o.length - 1; h >= 0; --h) if (o.charCodeAt(h) === 47) {
        if (!d) {
          c = h + 1;
          break;
        }
      } else f === -1 && (d = false, f = h + 1);
      return f === -1 ? "" : o.slice(c, f);
    }
  }, extname: function(o) {
    e(o);
    for (var u = -1, c = 0, f = -1, d = true, h = 0, _ = o.length - 1; _ >= 0; --_) {
      var p = o.charCodeAt(_);
      if (p === 47) {
        if (!d) {
          c = _ + 1;
          break;
        }
        continue;
      }
      f === -1 && (d = false, f = _ + 1), p === 46 ? u === -1 ? u = _ : h !== 1 && (h = 1) : u !== -1 && (h = -1);
    }
    return u === -1 || f === -1 || h === 0 || h === 1 && u === f - 1 && u === c + 1 ? "" : o.slice(u, f);
  }, format: function(o) {
    if (o === null || typeof o != "object") throw new TypeError('The "pathObject" argument must be of type Object. Received type ' + typeof o);
    return n("/", o);
  }, parse: function(o) {
    e(o);
    var u = { root: "", dir: "", base: "", ext: "", name: "" };
    if (o.length === 0) return u;
    var c = o.charCodeAt(0), f = c === 47, d;
    f ? (u.root = "/", d = 1) : d = 0;
    for (var h = -1, _ = 0, p = -1, I2 = true, S = o.length - 1, b = 0; S >= d; --S) {
      if (c = o.charCodeAt(S), c === 47) {
        if (!I2) {
          _ = S + 1;
          break;
        }
        continue;
      }
      p === -1 && (I2 = false, p = S + 1), c === 46 ? h === -1 ? h = S : b !== 1 && (b = 1) : h !== -1 && (b = -1);
    }
    return h === -1 || p === -1 || b === 0 || b === 1 && h === p - 1 && h === _ + 1 ? p !== -1 && (_ === 0 && f ? u.base = u.name = o.slice(1, p) : u.base = u.name = o.slice(_, p)) : (_ === 0 && f ? (u.name = o.slice(1, h), u.base = o.slice(1, p)) : (u.name = o.slice(_, h), u.base = o.slice(_, p)), u.ext = o.slice(h, p)), _ > 0 ? u.dir = o.slice(0, _ - 1) : f && (u.dir = "/"), u;
  }, sep: "/", delimiter: ":", win32: null, posix: null };
  return i.posix = i, vu = i, vu;
}
var vu;
var $g;
var Su;
var Wg = je(() => {
  x();
  T();
  P2();
  wu();
  vu = {}, $g = false;
  Su = fA();
});
var ty = {};
Or(ty, { URL: () => IA, Url: () => wA, default: () => Ve, fileURLToPath: () => Zg, format: () => vA, parse: () => AA, pathToFileURL: () => ey, resolve: () => SA, resolveObject: () => EA });
function hA() {
  if (Vg) return Eu;
  Vg = true;
  var t = typeof Map == "function" && Map.prototype, e = Object.getOwnPropertyDescriptor && t ? Object.getOwnPropertyDescriptor(Map.prototype, "size") : null, r = t && e && typeof e.get == "function" ? e.get : null, n = t && Map.prototype.forEach, i = typeof Set == "function" && Set.prototype, s = Object.getOwnPropertyDescriptor && i ? Object.getOwnPropertyDescriptor(Set.prototype, "size") : null, o = i && s && typeof s.get == "function" ? s.get : null, u = i && Set.prototype.forEach, c = typeof WeakMap == "function" && WeakMap.prototype, f = c ? WeakMap.prototype.has : null, d = typeof WeakSet == "function" && WeakSet.prototype, h = d ? WeakSet.prototype.has : null, _ = typeof WeakRef == "function" && WeakRef.prototype, p = _ ? WeakRef.prototype.deref : null, I2 = Boolean.prototype.valueOf, S = Object.prototype.toString, b = Function.prototype.toString, m = String.prototype.match, w = String.prototype.slice, R = String.prototype.replace, A = String.prototype.toUpperCase, y = String.prototype.toLowerCase, O = RegExp.prototype.test, v = Array.prototype.concat, B = Array.prototype.join, D = Array.prototype.slice, q = Math.floor, K = typeof BigInt == "function" ? BigInt.prototype.valueOf : null, U = Object.getOwnPropertySymbols, W = typeof Symbol == "function" && typeof Symbol.iterator == "symbol" ? Symbol.prototype.toString : null, G2 = typeof Symbol == "function" && typeof Symbol.iterator == "object", J = typeof Symbol == "function" && Symbol.toStringTag && (typeof Symbol.toStringTag === G2 || true) ? Symbol.toStringTag : null, ee = Object.prototype.propertyIsEnumerable, z = (typeof Reflect == "function" ? Reflect.getPrototypeOf : Object.getPrototypeOf) || ([].__proto__ === Array.prototype ? function(k) {
    return k.__proto__;
  } : null);
  function V(k, M2) {
    if (k === 1 / 0 || k === -1 / 0 || k !== k || k && k > -1e3 && k < 1e3 || O.call(/e/, M2)) return M2;
    var re = /[0-9](?=(?:[0-9]{3})+(?![0-9]))/g;
    if (typeof k == "number") {
      var ie = k < 0 ? -q(-k) : q(k);
      if (ie !== k) {
        var oe = String(ie), fe = w.call(M2, oe.length + 1);
        return R.call(oe, re, "$&_") + "." + R.call(R.call(fe, /([0-9]{3})/g, "$&_"), /_$/, "");
      }
    }
    return R.call(M2, re, "$&_");
  }
  var te = dA, Y = te.custom, X = Te(Y) ? Y : null;
  Eu = function k(M2, re, ie, oe) {
    var fe = re || {};
    if (Oe(fe, "quoteStyle") && fe.quoteStyle !== "single" && fe.quoteStyle !== "double") throw new TypeError('option "quoteStyle" must be "single" or "double"');
    if (Oe(fe, "maxStringLength") && (typeof fe.maxStringLength == "number" ? fe.maxStringLength < 0 && fe.maxStringLength !== 1 / 0 : fe.maxStringLength !== null)) throw new TypeError('option "maxStringLength", if provided, must be a positive integer, Infinity, or `null`');
    var Ut = Oe(fe, "customInspect") ? fe.customInspect : true;
    if (typeof Ut != "boolean" && Ut !== "symbol") throw new TypeError("option \"customInspect\", if provided, must be `true`, `false`, or `'symbol'`");
    if (Oe(fe, "indent") && fe.indent !== null && fe.indent !== "	" && !(parseInt(fe.indent, 10) === fe.indent && fe.indent > 0)) throw new TypeError('option "indent" must be "\\t", an integer > 0, or `null`');
    if (Oe(fe, "numericSeparator") && typeof fe.numericSeparator != "boolean") throw new TypeError('option "numericSeparator", if provided, must be `true` or `false`');
    var or = fe.numericSeparator;
    if (typeof M2 > "u") return "undefined";
    if (M2 === null) return "null";
    if (typeof M2 == "boolean") return M2 ? "true" : "false";
    if (typeof M2 == "string") return nt(M2, fe);
    if (typeof M2 == "number") {
      if (M2 === 0) return 1 / 0 / M2 > 0 ? "0" : "-0";
      var Ge = String(M2);
      return or ? V(M2, Ge) : Ge;
    }
    if (typeof M2 == "bigint") {
      var Ft = String(M2) + "n";
      return or ? V(M2, Ft) : Ft;
    }
    var So = typeof fe.depth > "u" ? 5 : fe.depth;
    if (typeof ie > "u" && (ie = 0), ie >= So && So > 0 && typeof M2 == "object") return ne(M2) ? "[Array]" : "[Object]";
    var Pr = C(fe, ie);
    if (typeof oe > "u") oe = [];
    else if (vt(oe, M2) >= 0) return "[Circular]";
    function it(Tr, ai, xy) {
      if (ai && (oe = D.call(oe), oe.push(ai)), xy) {
        var al = { depth: fe.depth };
        return Oe(fe, "quoteStyle") && (al.quoteStyle = fe.quoteStyle), k(Tr, al, ie + 1, oe);
      }
      return k(Tr, fe, ie + 1, oe);
    }
    if (typeof M2 == "function" && !me(M2)) {
      var el = wt(M2), tl = F(M2, it);
      return "[Function" + (el ? ": " + el : " (anonymous)") + "]" + (tl.length > 0 ? " { " + B.call(tl, ", ") + " }" : "");
    }
    if (Te(M2)) {
      var rl = G2 ? R.call(String(M2), /^(Symbol\(.*\))_[^)]*$/, "$1") : W.call(M2);
      return typeof M2 == "object" && !G2 ? g(rl) : rl;
    }
    if (wo(M2)) {
      for (var un = "<" + y.call(String(M2.nodeName)), Eo = M2.attributes || [], si = 0; si < Eo.length; si++) un += " " + Eo[si].name + "=" + ce(Z(Eo[si].value), "double", fe);
      return un += ">", M2.childNodes && M2.childNodes.length && (un += "..."), un += "</" + y.call(String(M2.nodeName)) + ">", un;
    }
    if (ne(M2)) {
      if (M2.length === 0) return "[]";
      var Ao = F(M2, it);
      return Pr && !E(Ao) ? "[" + N2(Ao, Pr) + "]" : "[ " + B.call(Ao, ", ") + " ]";
    }
    if (ye(M2)) {
      var Io = F(M2, it);
      return !("cause" in Error.prototype) && "cause" in M2 && !ee.call(M2, "cause") ? "{ [" + String(M2) + "] " + B.call(v.call("[cause]: " + it(M2.cause), Io), ", ") + " }" : Io.length === 0 ? "[" + String(M2) + "]" : "{ [" + String(M2) + "] " + B.call(Io, ", ") + " }";
    }
    if (typeof M2 == "object" && Ut) {
      if (X && typeof M2[X] == "function" && te) return te(M2, { depth: So - ie });
      if (Ut !== "symbol" && typeof M2.inspect == "function") return M2.inspect();
    }
    if (sn(M2)) {
      var nl = [];
      return n && n.call(M2, function(Tr, ai) {
        nl.push(it(ai, M2, true) + " => " + it(Tr, M2));
      }), l("Map", r.call(M2), nl, Pr);
    }
    if (Ye(M2)) {
      var il = [];
      return u && u.call(M2, function(Tr) {
        il.push(it(Tr, M2));
      }), l("Set", o.call(M2), il, Pr);
    }
    if (oi(M2)) return a("WeakMap");
    if (an(M2)) return a("WeakSet");
    if (xr(M2)) return a("WeakRef");
    if (we(M2)) return g(it(Number(M2)));
    if (xe(M2)) return g(it(K.call(M2)));
    if (ve(M2)) return g(I2.call(M2));
    if (Ae(M2)) return g(it(String(M2)));
    if (typeof window < "u" && M2 === window) return "{ [object Window] }";
    if (typeof globalThis < "u" && M2 === globalThis || typeof Au < "u" && M2 === Au) return "{ [object globalThis] }";
    if (!de(M2) && !me(M2)) {
      var xo = F(M2, it), ol = z ? z(M2) === Object.prototype : M2 instanceof Object || M2.constructor === Object, Po = M2 instanceof Object ? "" : "null prototype", sl = !ol && J && Object(M2) === M2 && J in M2 ? w.call(Me(M2), 8, -1) : Po ? "Object" : "", Iy = ol || typeof M2.constructor != "function" ? "" : M2.constructor.name ? M2.constructor.name + " " : "", To = Iy + (sl || Po ? "[" + B.call(v.call([], sl || [], Po || []), ": ") + "] " : "");
      return xo.length === 0 ? To + "{}" : Pr ? To + "{" + N2(xo, Pr) + "}" : To + "{ " + B.call(xo, ", ") + " }";
    }
    return String(M2);
  };
  function ce(k, M2, re) {
    var ie = (re.quoteStyle || M2) === "double" ? '"' : "'";
    return ie + k + ie;
  }
  function Z(k) {
    return R.call(String(k), /"/g, "&quot;");
  }
  function ne(k) {
    return Me(k) === "[object Array]" && (!J || !(typeof k == "object" && J in k));
  }
  function de(k) {
    return Me(k) === "[object Date]" && (!J || !(typeof k == "object" && J in k));
  }
  function me(k) {
    return Me(k) === "[object RegExp]" && (!J || !(typeof k == "object" && J in k));
  }
  function ye(k) {
    return Me(k) === "[object Error]" && (!J || !(typeof k == "object" && J in k));
  }
  function Ae(k) {
    return Me(k) === "[object String]" && (!J || !(typeof k == "object" && J in k));
  }
  function we(k) {
    return Me(k) === "[object Number]" && (!J || !(typeof k == "object" && J in k));
  }
  function ve(k) {
    return Me(k) === "[object Boolean]" && (!J || !(typeof k == "object" && J in k));
  }
  function Te(k) {
    if (G2) return k && typeof k == "object" && k instanceof Symbol;
    if (typeof k == "symbol") return true;
    if (!k || typeof k != "object" || !W) return false;
    try {
      return W.call(k), true;
    } catch {
    }
    return false;
  }
  function xe(k) {
    if (!k || typeof k != "object" || !K) return false;
    try {
      return K.call(k), true;
    } catch {
    }
    return false;
  }
  var rt = Object.prototype.hasOwnProperty || function(k) {
    return k in (this || Au);
  };
  function Oe(k, M2) {
    return rt.call(k, M2);
  }
  function Me(k) {
    return S.call(k);
  }
  function wt(k) {
    if (k.name) return k.name;
    var M2 = m.call(b.call(k), /^function\s*([\w$]+)/);
    return M2 ? M2[1] : null;
  }
  function vt(k, M2) {
    if (k.indexOf) return k.indexOf(M2);
    for (var re = 0, ie = k.length; re < ie; re++) if (k[re] === M2) return re;
    return -1;
  }
  function sn(k) {
    if (!r || !k || typeof k != "object") return false;
    try {
      r.call(k);
      try {
        o.call(k);
      } catch {
        return true;
      }
      return k instanceof Map;
    } catch {
    }
    return false;
  }
  function oi(k) {
    if (!f || !k || typeof k != "object") return false;
    try {
      f.call(k, f);
      try {
        h.call(k, h);
      } catch {
        return true;
      }
      return k instanceof WeakMap;
    } catch {
    }
    return false;
  }
  function xr(k) {
    if (!p || !k || typeof k != "object") return false;
    try {
      return p.call(k), true;
    } catch {
    }
    return false;
  }
  function Ye(k) {
    if (!o || !k || typeof k != "object") return false;
    try {
      o.call(k);
      try {
        r.call(k);
      } catch {
        return true;
      }
      return k instanceof Set;
    } catch {
    }
    return false;
  }
  function an(k) {
    if (!h || !k || typeof k != "object") return false;
    try {
      h.call(k, h);
      try {
        f.call(k, f);
      } catch {
        return true;
      }
      return k instanceof WeakSet;
    } catch {
    }
    return false;
  }
  function wo(k) {
    return !k || typeof k != "object" ? false : typeof HTMLElement < "u" && k instanceof HTMLElement ? true : typeof k.nodeName == "string" && typeof k.getAttribute == "function";
  }
  function nt(k, M2) {
    if (k.length > M2.maxStringLength) {
      var re = k.length - M2.maxStringLength, ie = "... " + re + " more character" + (re > 1 ? "s" : "");
      return nt(w.call(k, 0, M2.maxStringLength), M2) + ie;
    }
    var oe = R.call(R.call(k, /(['\\])/g, "\\$1"), /[\x00-\x1f]/g, vo);
    return ce(oe, "single", M2);
  }
  function vo(k) {
    var M2 = k.charCodeAt(0), re = { 8: "b", 9: "t", 10: "n", 12: "f", 13: "r" }[M2];
    return re ? "\\" + re : "\\x" + (M2 < 16 ? "0" : "") + A.call(M2.toString(16));
  }
  function g(k) {
    return "Object(" + k + ")";
  }
  function a(k) {
    return k + " { ? }";
  }
  function l(k, M2, re, ie) {
    var oe = ie ? N2(re, ie) : B.call(re, ", ");
    return k + " (" + M2 + ") {" + oe + "}";
  }
  function E(k) {
    for (var M2 = 0; M2 < k.length; M2++) if (vt(k[M2], `
`) >= 0) return false;
    return true;
  }
  function C(k, M2) {
    var re;
    if (k.indent === "	") re = "	";
    else if (typeof k.indent == "number" && k.indent > 0) re = B.call(Array(k.indent + 1), " ");
    else return null;
    return { base: re, prev: B.call(Array(M2 + 1), re) };
  }
  function N2(k, M2) {
    if (k.length === 0) return "";
    var re = `
` + M2.prev + M2.base;
    return re + B.call(k, "," + re) + `
` + M2.prev;
  }
  function F(k, M2) {
    var re = ne(k), ie = [];
    if (re) {
      ie.length = k.length;
      for (var oe = 0; oe < k.length; oe++) ie[oe] = Oe(k, oe) ? M2(k[oe], k) : "";
    }
    var fe = typeof U == "function" ? U(k) : [], Ut;
    if (G2) {
      Ut = {};
      for (var or = 0; or < fe.length; or++) Ut["$" + fe[or]] = fe[or];
    }
    for (var Ge in k) Oe(k, Ge) && (re && String(Number(Ge)) === Ge && Ge < k.length || G2 && Ut["$" + Ge] instanceof Symbol || (O.call(/[^\w$]/, Ge) ? ie.push(M2(Ge, k) + ": " + M2(k[Ge], k)) : ie.push(Ge + ": " + M2(k[Ge], k))));
    if (typeof U == "function") for (var Ft = 0; Ft < fe.length; Ft++) ee.call(k, fe[Ft]) && ie.push("[" + M2(fe[Ft]) + "]: " + M2(k[fe[Ft]], k));
    return ie;
  }
  return Eu;
}
function pA() {
  if (Hg) return Iu;
  Hg = true;
  var t = Er(), e = Dg(), r = hA(), n = tn(), i = t("%WeakMap%", true), s = t("%Map%", true), o = e("WeakMap.prototype.get", true), u = e("WeakMap.prototype.set", true), c = e("WeakMap.prototype.has", true), f = e("Map.prototype.get", true), d = e("Map.prototype.set", true), h = e("Map.prototype.has", true), _ = function(b, m) {
    for (var w = b, R; (R = w.next) !== null; w = R) if (R.key === m) return w.next = R.next, R.next = b.next, b.next = R, R;
  }, p = function(b, m) {
    var w = _(b, m);
    return w && w.value;
  }, I2 = function(b, m, w) {
    var R = _(b, m);
    R ? R.value = w : b.next = { key: m, next: b.next, value: w };
  }, S = function(b, m) {
    return !!_(b, m);
  };
  return Iu = function() {
    var m, w, R, A = { assert: function(y) {
      if (!A.has(y)) throw new n("Side channel does not contain " + r(y));
    }, get: function(y) {
      if (i && y && (typeof y == "object" || typeof y == "function")) {
        if (m) return o(m, y);
      } else if (s) {
        if (w) return f(w, y);
      } else if (R) return p(R, y);
    }, has: function(y) {
      if (i && y && (typeof y == "object" || typeof y == "function")) {
        if (m) return c(m, y);
      } else if (s) {
        if (w) return h(w, y);
      } else if (R) return S(R, y);
      return false;
    }, set: function(y, O) {
      i && y && (typeof y == "object" || typeof y == "function") ? (m || (m = new i()), u(m, y, O)) : s ? (w || (w = new s()), d(w, y, O)) : (R || (R = { key: {}, next: null }), I2(R, y, O));
    } };
    return A;
  }, Iu;
}
function Cu() {
  if (zg) return xu;
  zg = true;
  var t = String.prototype.replace, e = /%20/g, r = { RFC1738: "RFC1738", RFC3986: "RFC3986" };
  return xu = { default: r.RFC3986, formatters: { RFC1738: function(n) {
    return t.call(n, e, "+");
  }, RFC3986: function(n) {
    return String(n);
  } }, RFC1738: r.RFC1738, RFC3986: r.RFC3986 }, xu;
}
function Xg() {
  if (Gg) return Pu;
  Gg = true;
  var t = Cu(), e = Object.prototype.hasOwnProperty, r = Array.isArray, n = (function() {
    for (var b = [], m = 0; m < 256; ++m) b.push("%" + ((m < 16 ? "0" : "") + m.toString(16)).toUpperCase());
    return b;
  })(), i = function(m) {
    for (; m.length > 1; ) {
      var w = m.pop(), R = w.obj[w.prop];
      if (r(R)) {
        for (var A = [], y = 0; y < R.length; ++y) typeof R[y] < "u" && A.push(R[y]);
        w.obj[w.prop] = A;
      }
    }
  }, s = function(m, w) {
    for (var R = w && w.plainObjects ? /* @__PURE__ */ Object.create(null) : {}, A = 0; A < m.length; ++A) typeof m[A] < "u" && (R[A] = m[A]);
    return R;
  }, o = function b(m, w, R) {
    if (!w) return m;
    if (typeof w != "object") {
      if (r(m)) m.push(w);
      else if (m && typeof m == "object") (R && (R.plainObjects || R.allowPrototypes) || !e.call(Object.prototype, w)) && (m[w] = true);
      else return [m, w];
      return m;
    }
    if (!m || typeof m != "object") return [m].concat(w);
    var A = m;
    return r(m) && !r(w) && (A = s(m, R)), r(m) && r(w) ? (w.forEach(function(y, O) {
      if (e.call(m, O)) {
        var v = m[O];
        v && typeof v == "object" && y && typeof y == "object" ? m[O] = b(v, y, R) : m.push(y);
      } else m[O] = y;
    }), m) : Object.keys(w).reduce(function(y, O) {
      var v = w[O];
      return e.call(y, O) ? y[O] = b(y[O], v, R) : y[O] = v, y;
    }, A);
  }, u = function(m, w) {
    return Object.keys(w).reduce(function(R, A) {
      return R[A] = w[A], R;
    }, m);
  }, c = function(b, m, w) {
    var R = b.replace(/\+/g, " ");
    if (w === "iso-8859-1") return R.replace(/%[0-9a-f]{2}/gi, unescape);
    try {
      return decodeURIComponent(R);
    } catch {
      return R;
    }
  }, f = 1024, d = function(m, w, R, A, y) {
    if (m.length === 0) return m;
    var O = m;
    if (typeof m == "symbol" ? O = Symbol.prototype.toString.call(m) : typeof m != "string" && (O = String(m)), R === "iso-8859-1") return escape(O).replace(/%u[0-9a-f]{4}/gi, function(W) {
      return "%26%23" + parseInt(W.slice(2), 16) + "%3B";
    });
    for (var v = "", B = 0; B < O.length; B += f) {
      for (var D = O.length >= f ? O.slice(B, B + f) : O, q = [], K = 0; K < D.length; ++K) {
        var U = D.charCodeAt(K);
        if (U === 45 || U === 46 || U === 95 || U === 126 || U >= 48 && U <= 57 || U >= 65 && U <= 90 || U >= 97 && U <= 122 || y === t.RFC1738 && (U === 40 || U === 41)) {
          q[q.length] = D.charAt(K);
          continue;
        }
        if (U < 128) {
          q[q.length] = n[U];
          continue;
        }
        if (U < 2048) {
          q[q.length] = n[192 | U >> 6] + n[128 | U & 63];
          continue;
        }
        if (U < 55296 || U >= 57344) {
          q[q.length] = n[224 | U >> 12] + n[128 | U >> 6 & 63] + n[128 | U & 63];
          continue;
        }
        K += 1, U = 65536 + ((U & 1023) << 10 | D.charCodeAt(K) & 1023), q[q.length] = n[240 | U >> 18] + n[128 | U >> 12 & 63] + n[128 | U >> 6 & 63] + n[128 | U & 63];
      }
      v += q.join("");
    }
    return v;
  }, h = function(m) {
    for (var w = [{ obj: { o: m }, prop: "o" }], R = [], A = 0; A < w.length; ++A) for (var y = w[A], O = y.obj[y.prop], v = Object.keys(O), B = 0; B < v.length; ++B) {
      var D = v[B], q = O[D];
      typeof q == "object" && q !== null && R.indexOf(q) === -1 && (w.push({ obj: O, prop: D }), R.push(q));
    }
    return i(w), m;
  }, _ = function(m) {
    return Object.prototype.toString.call(m) === "[object RegExp]";
  }, p = function(m) {
    return !m || typeof m != "object" ? false : !!(m.constructor && m.constructor.isBuffer && m.constructor.isBuffer(m));
  }, I2 = function(m, w) {
    return [].concat(m, w);
  }, S = function(m, w) {
    if (r(m)) {
      for (var R = [], A = 0; A < m.length; A += 1) R.push(w(m[A]));
      return R;
    }
    return w(m);
  };
  return Pu = { arrayToObject: s, assign: u, combine: I2, compact: h, decode: c, encode: d, isBuffer: p, isRegExp: _, maybeMap: S, merge: o }, Pu;
}
function gA() {
  if (Qg) return Tu;
  Qg = true;
  var t = pA(), e = Xg(), r = Cu(), n = Object.prototype.hasOwnProperty, i = { brackets: function(b) {
    return b + "[]";
  }, comma: "comma", indices: function(b, m) {
    return b + "[" + m + "]";
  }, repeat: function(b) {
    return b;
  } }, s = Array.isArray, o = Array.prototype.push, u = function(S, b) {
    o.apply(S, s(b) ? b : [b]);
  }, c = Date.prototype.toISOString, f = r.default, d = { addQueryPrefix: false, allowDots: false, allowEmptyArrays: false, arrayFormat: "indices", charset: "utf-8", charsetSentinel: false, delimiter: "&", encode: true, encodeDotInKeys: false, encoder: e.encode, encodeValuesOnly: false, format: f, formatter: r.formatters[f], indices: false, serializeDate: function(b) {
    return c.call(b);
  }, skipNulls: false, strictNullHandling: false }, h = function(b) {
    return typeof b == "string" || typeof b == "number" || typeof b == "boolean" || typeof b == "symbol" || typeof b == "bigint";
  }, _ = {}, p = function S(b, m, w, R, A, y, O, v, B, D, q, K, U, W, G2, J, ee, z) {
    for (var V = b, te = z, Y = 0, X = false; (te = te.get(_)) !== void 0 && !X; ) {
      var ce = te.get(b);
      if (Y += 1, typeof ce < "u") {
        if (ce === Y) throw new RangeError("Cyclic object value");
        X = true;
      }
      typeof te.get(_) > "u" && (Y = 0);
    }
    if (typeof D == "function" ? V = D(m, V) : V instanceof Date ? V = U(V) : w === "comma" && s(V) && (V = e.maybeMap(V, function(Me) {
      return Me instanceof Date ? U(Me) : Me;
    })), V === null) {
      if (y) return B && !J ? B(m, d.encoder, ee, "key", W) : m;
      V = "";
    }
    if (h(V) || e.isBuffer(V)) {
      if (B) {
        var Z = J ? m : B(m, d.encoder, ee, "key", W);
        return [G2(Z) + "=" + G2(B(V, d.encoder, ee, "value", W))];
      }
      return [G2(m) + "=" + G2(String(V))];
    }
    var ne = [];
    if (typeof V > "u") return ne;
    var de;
    if (w === "comma" && s(V)) J && B && (V = e.maybeMap(V, B)), de = [{ value: V.length > 0 ? V.join(",") || null : void 0 }];
    else if (s(D)) de = D;
    else {
      var me = Object.keys(V);
      de = q ? me.sort(q) : me;
    }
    var ye = v ? m.replace(/\./g, "%2E") : m, Ae = R && s(V) && V.length === 1 ? ye + "[]" : ye;
    if (A && s(V) && V.length === 0) return Ae + "[]";
    for (var we = 0; we < de.length; ++we) {
      var ve = de[we], Te = typeof ve == "object" && typeof ve.value < "u" ? ve.value : V[ve];
      if (!(O && Te === null)) {
        var xe = K && v ? ve.replace(/\./g, "%2E") : ve, rt = s(V) ? typeof w == "function" ? w(Ae, xe) : Ae : Ae + (K ? "." + xe : "[" + xe + "]");
        z.set(b, Y);
        var Oe = t();
        Oe.set(_, z), u(ne, S(Te, rt, w, R, A, y, O, v, w === "comma" && J && s(V) ? null : B, D, q, K, U, W, G2, J, ee, Oe));
      }
    }
    return ne;
  }, I2 = function(b) {
    if (!b) return d;
    if (typeof b.allowEmptyArrays < "u" && typeof b.allowEmptyArrays != "boolean") throw new TypeError("`allowEmptyArrays` option can only be `true` or `false`, when provided");
    if (typeof b.encodeDotInKeys < "u" && typeof b.encodeDotInKeys != "boolean") throw new TypeError("`encodeDotInKeys` option can only be `true` or `false`, when provided");
    if (b.encoder !== null && typeof b.encoder < "u" && typeof b.encoder != "function") throw new TypeError("Encoder has to be a function.");
    var m = b.charset || d.charset;
    if (typeof b.charset < "u" && b.charset !== "utf-8" && b.charset !== "iso-8859-1") throw new TypeError("The charset option must be either utf-8, iso-8859-1, or undefined");
    var w = r.default;
    if (typeof b.format < "u") {
      if (!n.call(r.formatters, b.format)) throw new TypeError("Unknown format option provided.");
      w = b.format;
    }
    var R = r.formatters[w], A = d.filter;
    (typeof b.filter == "function" || s(b.filter)) && (A = b.filter);
    var y;
    if (b.arrayFormat in i ? y = b.arrayFormat : "indices" in b ? y = b.indices ? "indices" : "repeat" : y = d.arrayFormat, "commaRoundTrip" in b && typeof b.commaRoundTrip != "boolean") throw new TypeError("`commaRoundTrip` must be a boolean, or absent");
    var O = typeof b.allowDots > "u" ? b.encodeDotInKeys === true ? true : d.allowDots : !!b.allowDots;
    return { addQueryPrefix: typeof b.addQueryPrefix == "boolean" ? b.addQueryPrefix : d.addQueryPrefix, allowDots: O, allowEmptyArrays: typeof b.allowEmptyArrays == "boolean" ? !!b.allowEmptyArrays : d.allowEmptyArrays, arrayFormat: y, charset: m, charsetSentinel: typeof b.charsetSentinel == "boolean" ? b.charsetSentinel : d.charsetSentinel, commaRoundTrip: b.commaRoundTrip, delimiter: typeof b.delimiter > "u" ? d.delimiter : b.delimiter, encode: typeof b.encode == "boolean" ? b.encode : d.encode, encodeDotInKeys: typeof b.encodeDotInKeys == "boolean" ? b.encodeDotInKeys : d.encodeDotInKeys, encoder: typeof b.encoder == "function" ? b.encoder : d.encoder, encodeValuesOnly: typeof b.encodeValuesOnly == "boolean" ? b.encodeValuesOnly : d.encodeValuesOnly, filter: A, format: w, formatter: R, serializeDate: typeof b.serializeDate == "function" ? b.serializeDate : d.serializeDate, skipNulls: typeof b.skipNulls == "boolean" ? b.skipNulls : d.skipNulls, sort: typeof b.sort == "function" ? b.sort : null, strictNullHandling: typeof b.strictNullHandling == "boolean" ? b.strictNullHandling : d.strictNullHandling };
  };
  return Tu = function(S, b) {
    var m = S, w = I2(b), R, A;
    typeof w.filter == "function" ? (A = w.filter, m = A("", m)) : s(w.filter) && (A = w.filter, R = A);
    var y = [];
    if (typeof m != "object" || m === null) return "";
    var O = i[w.arrayFormat], v = O === "comma" && w.commaRoundTrip;
    R || (R = Object.keys(m)), w.sort && R.sort(w.sort);
    for (var B = t(), D = 0; D < R.length; ++D) {
      var q = R[D];
      w.skipNulls && m[q] === null || u(y, p(m[q], q, O, v, w.allowEmptyArrays, w.strictNullHandling, w.skipNulls, w.encodeDotInKeys, w.encode ? w.encoder : null, w.filter, w.sort, w.allowDots, w.serializeDate, w.format, w.formatter, w.encodeValuesOnly, w.charset, B));
    }
    var K = y.join(w.delimiter), U = w.addQueryPrefix === true ? "?" : "";
    return w.charsetSentinel && (w.charset === "iso-8859-1" ? U += "utf8=%26%2310003%3B&" : U += "utf8=%E2%9C%93&"), K.length > 0 ? U + K : "";
  }, Tu;
}
function yA() {
  if (Kg) return Ou;
  Kg = true;
  var t = Xg(), e = Object.prototype.hasOwnProperty, r = Array.isArray, n = { allowDots: false, allowEmptyArrays: false, allowPrototypes: false, allowSparse: false, arrayLimit: 20, charset: "utf-8", charsetSentinel: false, comma: false, decodeDotInKeys: false, decoder: t.decode, delimiter: "&", depth: 5, duplicates: "combine", ignoreQueryPrefix: false, interpretNumericEntities: false, parameterLimit: 1e3, parseArrays: true, plainObjects: false, strictDepth: false, strictNullHandling: false }, i = function(_) {
    return _.replace(/&#(\d+);/g, function(p, I2) {
      return String.fromCharCode(parseInt(I2, 10));
    });
  }, s = function(_, p) {
    return _ && typeof _ == "string" && p.comma && _.indexOf(",") > -1 ? _.split(",") : _;
  }, o = "utf8=%26%2310003%3B", u = "utf8=%E2%9C%93", c = function(p, I2) {
    var S = { __proto__: null }, b = I2.ignoreQueryPrefix ? p.replace(/^\?/, "") : p;
    b = b.replace(/%5B/gi, "[").replace(/%5D/gi, "]");
    var m = I2.parameterLimit === 1 / 0 ? void 0 : I2.parameterLimit, w = b.split(I2.delimiter, m), R = -1, A, y = I2.charset;
    if (I2.charsetSentinel) for (A = 0; A < w.length; ++A) w[A].indexOf("utf8=") === 0 && (w[A] === u ? y = "utf-8" : w[A] === o && (y = "iso-8859-1"), R = A, A = w.length);
    for (A = 0; A < w.length; ++A) if (A !== R) {
      var O = w[A], v = O.indexOf("]="), B = v === -1 ? O.indexOf("=") : v + 1, D, q;
      B === -1 ? (D = I2.decoder(O, n.decoder, y, "key"), q = I2.strictNullHandling ? null : "") : (D = I2.decoder(O.slice(0, B), n.decoder, y, "key"), q = t.maybeMap(s(O.slice(B + 1), I2), function(U) {
        return I2.decoder(U, n.decoder, y, "value");
      })), q && I2.interpretNumericEntities && y === "iso-8859-1" && (q = i(q)), O.indexOf("[]=") > -1 && (q = r(q) ? [q] : q);
      var K = e.call(S, D);
      K && I2.duplicates === "combine" ? S[D] = t.combine(S[D], q) : (!K || I2.duplicates === "last") && (S[D] = q);
    }
    return S;
  }, f = function(_, p, I2, S) {
    for (var b = S ? p : s(p, I2), m = _.length - 1; m >= 0; --m) {
      var w, R = _[m];
      if (R === "[]" && I2.parseArrays) w = I2.allowEmptyArrays && (b === "" || I2.strictNullHandling && b === null) ? [] : [].concat(b);
      else {
        w = I2.plainObjects ? /* @__PURE__ */ Object.create(null) : {};
        var A = R.charAt(0) === "[" && R.charAt(R.length - 1) === "]" ? R.slice(1, -1) : R, y = I2.decodeDotInKeys ? A.replace(/%2E/g, ".") : A, O = parseInt(y, 10);
        !I2.parseArrays && y === "" ? w = { 0: b } : !isNaN(O) && R !== y && String(O) === y && O >= 0 && I2.parseArrays && O <= I2.arrayLimit ? (w = [], w[O] = b) : y !== "__proto__" && (w[y] = b);
      }
      b = w;
    }
    return b;
  }, d = function(p, I2, S, b) {
    if (p) {
      var m = S.allowDots ? p.replace(/\.([^.[]+)/g, "[$1]") : p, w = /(\[[^[\]]*])/, R = /(\[[^[\]]*])/g, A = S.depth > 0 && w.exec(m), y = A ? m.slice(0, A.index) : m, O = [];
      if (y) {
        if (!S.plainObjects && e.call(Object.prototype, y) && !S.allowPrototypes) return;
        O.push(y);
      }
      for (var v = 0; S.depth > 0 && (A = R.exec(m)) !== null && v < S.depth; ) {
        if (v += 1, !S.plainObjects && e.call(Object.prototype, A[1].slice(1, -1)) && !S.allowPrototypes) return;
        O.push(A[1]);
      }
      if (A) {
        if (S.strictDepth === true) throw new RangeError("Input depth exceeded depth option of " + S.depth + " and strictDepth is true");
        O.push("[" + m.slice(A.index) + "]");
      }
      return f(O, I2, S, b);
    }
  }, h = function(p) {
    if (!p) return n;
    if (typeof p.allowEmptyArrays < "u" && typeof p.allowEmptyArrays != "boolean") throw new TypeError("`allowEmptyArrays` option can only be `true` or `false`, when provided");
    if (typeof p.decodeDotInKeys < "u" && typeof p.decodeDotInKeys != "boolean") throw new TypeError("`decodeDotInKeys` option can only be `true` or `false`, when provided");
    if (p.decoder !== null && typeof p.decoder < "u" && typeof p.decoder != "function") throw new TypeError("Decoder has to be a function.");
    if (typeof p.charset < "u" && p.charset !== "utf-8" && p.charset !== "iso-8859-1") throw new TypeError("The charset option must be either utf-8, iso-8859-1, or undefined");
    var I2 = typeof p.charset > "u" ? n.charset : p.charset, S = typeof p.duplicates > "u" ? n.duplicates : p.duplicates;
    if (S !== "combine" && S !== "first" && S !== "last") throw new TypeError("The duplicates option must be either combine, first, or last");
    var b = typeof p.allowDots > "u" ? p.decodeDotInKeys === true ? true : n.allowDots : !!p.allowDots;
    return { allowDots: b, allowEmptyArrays: typeof p.allowEmptyArrays == "boolean" ? !!p.allowEmptyArrays : n.allowEmptyArrays, allowPrototypes: typeof p.allowPrototypes == "boolean" ? p.allowPrototypes : n.allowPrototypes, allowSparse: typeof p.allowSparse == "boolean" ? p.allowSparse : n.allowSparse, arrayLimit: typeof p.arrayLimit == "number" ? p.arrayLimit : n.arrayLimit, charset: I2, charsetSentinel: typeof p.charsetSentinel == "boolean" ? p.charsetSentinel : n.charsetSentinel, comma: typeof p.comma == "boolean" ? p.comma : n.comma, decodeDotInKeys: typeof p.decodeDotInKeys == "boolean" ? p.decodeDotInKeys : n.decodeDotInKeys, decoder: typeof p.decoder == "function" ? p.decoder : n.decoder, delimiter: typeof p.delimiter == "string" || t.isRegExp(p.delimiter) ? p.delimiter : n.delimiter, depth: typeof p.depth == "number" || p.depth === false ? +p.depth : n.depth, duplicates: S, ignoreQueryPrefix: p.ignoreQueryPrefix === true, interpretNumericEntities: typeof p.interpretNumericEntities == "boolean" ? p.interpretNumericEntities : n.interpretNumericEntities, parameterLimit: typeof p.parameterLimit == "number" ? p.parameterLimit : n.parameterLimit, parseArrays: p.parseArrays !== false, plainObjects: typeof p.plainObjects == "boolean" ? p.plainObjects : n.plainObjects, strictDepth: typeof p.strictDepth == "boolean" ? !!p.strictDepth : n.strictDepth, strictNullHandling: typeof p.strictNullHandling == "boolean" ? p.strictNullHandling : n.strictNullHandling };
  };
  return Ou = function(_, p) {
    var I2 = h(p);
    if (_ === "" || _ === null || typeof _ > "u") return I2.plainObjects ? /* @__PURE__ */ Object.create(null) : {};
    for (var S = typeof _ == "string" ? c(_, I2) : _, b = I2.plainObjects ? /* @__PURE__ */ Object.create(null) : {}, m = Object.keys(S), w = 0; w < m.length; ++w) {
      var R = m[w], A = d(R, S[R], I2, typeof _ == "string");
      b = t.merge(b, A, I2);
    }
    return I2.allowSparse === true ? b : t.compact(b);
  }, Ou;
}
function bA() {
  if (Yg) return Ru;
  Yg = true;
  var t = gA(), e = yA(), r = Cu();
  return Ru = { formats: r, parse: e, stringify: t }, Ru;
}
function mA() {
  if (Jg) return Ir;
  Jg = true;
  var t = er;
  function e() {
    this.protocol = null, this.slashes = null, this.auth = null, this.host = null, this.port = null, this.hostname = null, this.hash = null, this.search = null, this.query = null, this.pathname = null, this.path = null, this.href = null;
  }
  var r = /^([a-z0-9.+-]+:)/i, n = /:[0-9]*$/, i = /^(\/\/?(?!\/)[^?\s]*)(\?[^\s]*)?$/, s = ["<", ">", '"', "`", " ", "\r", `
`, "	"], o = ["{", "}", "|", "\\", "^", "`"].concat(s), u = ["'"].concat(o), c = ["%", "/", "?", ";", "#"].concat(u), f = ["/", "?", "#"], d = 255, h = /^[+a-z0-9A-Z_-]{0,63}$/, _ = /^([+a-z0-9A-Z_-]{0,63})(.*)$/, p = { javascript: true, "javascript:": true }, I2 = { javascript: true, "javascript:": true }, S = { http: true, https: true, ftp: true, gopher: true, file: true, "http:": true, "https:": true, "ftp:": true, "gopher:": true, "file:": true }, b = bA();
  function m(y, O, v) {
    if (y && typeof y == "object" && y instanceof e) return y;
    var B = new e();
    return B.parse(y, O, v), B;
  }
  e.prototype.parse = function(y, O, v) {
    if (typeof y != "string") throw new TypeError("Parameter 'url' must be a string, not " + typeof y);
    var B = y.indexOf("?"), D = B !== -1 && B < y.indexOf("#") ? "?" : "#", q = y.split(D), K = /\\/g;
    q[0] = q[0].replace(K, "/"), y = q.join(D);
    var U = y;
    if (U = U.trim(), !v && y.split("#").length === 1) {
      var W = i.exec(U);
      if (W) return this.path = U, this.href = U, this.pathname = W[1], W[2] ? (this.search = W[2], O ? this.query = b.parse(this.search.substr(1)) : this.query = this.search.substr(1)) : O && (this.search = "", this.query = {}), this;
    }
    var G2 = r.exec(U);
    if (G2) {
      G2 = G2[0];
      var J = G2.toLowerCase();
      this.protocol = J, U = U.substr(G2.length);
    }
    if (v || G2 || U.match(/^\/\/[^@/]+@[^@/]+/)) {
      var ee = U.substr(0, 2) === "//";
      ee && !(G2 && I2[G2]) && (U = U.substr(2), this.slashes = true);
    }
    if (!I2[G2] && (ee || G2 && !S[G2])) {
      for (var z = -1, V = 0; V < f.length; V++) {
        var te = U.indexOf(f[V]);
        te !== -1 && (z === -1 || te < z) && (z = te);
      }
      var Y, X;
      z === -1 ? X = U.lastIndexOf("@") : X = U.lastIndexOf("@", z), X !== -1 && (Y = U.slice(0, X), U = U.slice(X + 1), this.auth = decodeURIComponent(Y)), z = -1;
      for (var V = 0; V < c.length; V++) {
        var te = U.indexOf(c[V]);
        te !== -1 && (z === -1 || te < z) && (z = te);
      }
      z === -1 && (z = U.length), this.host = U.slice(0, z), U = U.slice(z), this.parseHost(), this.hostname = this.hostname || "";
      var ce = this.hostname[0] === "[" && this.hostname[this.hostname.length - 1] === "]";
      if (!ce) for (var Z = this.hostname.split(/\./), V = 0, ne = Z.length; V < ne; V++) {
        var de = Z[V];
        if (de && !de.match(h)) {
          for (var me = "", ye = 0, Ae = de.length; ye < Ae; ye++) de.charCodeAt(ye) > 127 ? me += "x" : me += de[ye];
          if (!me.match(h)) {
            var we = Z.slice(0, V), ve = Z.slice(V + 1), Te = de.match(_);
            Te && (we.push(Te[1]), ve.unshift(Te[2])), ve.length && (U = "/" + ve.join(".") + U), this.hostname = we.join(".");
            break;
          }
        }
      }
      this.hostname.length > d ? this.hostname = "" : this.hostname = this.hostname.toLowerCase(), ce || (this.hostname = t.toASCII(this.hostname));
      var xe = this.port ? ":" + this.port : "", rt = this.hostname || "";
      this.host = rt + xe, this.href += this.host, ce && (this.hostname = this.hostname.substr(1, this.hostname.length - 2), U[0] !== "/" && (U = "/" + U));
    }
    if (!p[J]) for (var V = 0, ne = u.length; V < ne; V++) {
      var Oe = u[V];
      if (U.indexOf(Oe) !== -1) {
        var Me = encodeURIComponent(Oe);
        Me === Oe && (Me = escape(Oe)), U = U.split(Oe).join(Me);
      }
    }
    var wt = U.indexOf("#");
    wt !== -1 && (this.hash = U.substr(wt), U = U.slice(0, wt));
    var vt = U.indexOf("?");
    if (vt !== -1 ? (this.search = U.substr(vt), this.query = U.substr(vt + 1), O && (this.query = b.parse(this.query)), U = U.slice(0, vt)) : O && (this.search = "", this.query = {}), U && (this.pathname = U), S[J] && this.hostname && !this.pathname && (this.pathname = "/"), this.pathname || this.search) {
      var xe = this.pathname || "", sn = this.search || "";
      this.path = xe + sn;
    }
    return this.href = this.format(), this;
  };
  function w(y) {
    return typeof y == "string" && (y = m(y)), y instanceof e ? y.format() : e.prototype.format.call(y);
  }
  e.prototype.format = function() {
    var y = this.auth || "";
    y && (y = encodeURIComponent(y), y = y.replace(/%3A/i, ":"), y += "@");
    var O = this.protocol || "", v = this.pathname || "", B = this.hash || "", D = false, q = "";
    this.host ? D = y + this.host : this.hostname && (D = y + (this.hostname.indexOf(":") === -1 ? this.hostname : "[" + this.hostname + "]"), this.port && (D += ":" + this.port)), this.query && typeof this.query == "object" && Object.keys(this.query).length && (q = b.stringify(this.query, { arrayFormat: "repeat", addQueryPrefix: false }));
    var K = this.search || q && "?" + q || "";
    return O && O.substr(-1) !== ":" && (O += ":"), this.slashes || (!O || S[O]) && D !== false ? (D = "//" + (D || ""), v && v.charAt(0) !== "/" && (v = "/" + v)) : D || (D = ""), B && B.charAt(0) !== "#" && (B = "#" + B), K && K.charAt(0) !== "?" && (K = "?" + K), v = v.replace(/[?#]/g, function(U) {
      return encodeURIComponent(U);
    }), K = K.replace("#", "%23"), O + D + v + K + B;
  };
  function R(y, O) {
    return m(y, false, true).resolve(O);
  }
  e.prototype.resolve = function(y) {
    return this.resolveObject(m(y, false, true)).format();
  };
  function A(y, O) {
    return y ? m(y, false, true).resolveObject(O) : O;
  }
  return e.prototype.resolveObject = function(y) {
    if (typeof y == "string") {
      var O = new e();
      O.parse(y, false, true), y = O;
    }
    for (var v = new e(), B = Object.keys(this), D = 0; D < B.length; D++) {
      var q = B[D];
      v[q] = this[q];
    }
    if (v.hash = y.hash, y.href === "") return v.href = v.format(), v;
    if (y.slashes && !y.protocol) {
      for (var K = Object.keys(y), U = 0; U < K.length; U++) {
        var W = K[U];
        W !== "protocol" && (v[W] = y[W]);
      }
      return S[v.protocol] && v.hostname && !v.pathname && (v.pathname = "/", v.path = v.pathname), v.href = v.format(), v;
    }
    if (y.protocol && y.protocol !== v.protocol) {
      if (!S[y.protocol]) {
        for (var G2 = Object.keys(y), J = 0; J < G2.length; J++) {
          var ee = G2[J];
          v[ee] = y[ee];
        }
        return v.href = v.format(), v;
      }
      if (v.protocol = y.protocol, !y.host && !I2[y.protocol]) {
        for (var ne = (y.pathname || "").split("/"); ne.length && !(y.host = ne.shift()); ) ;
        y.host || (y.host = ""), y.hostname || (y.hostname = ""), ne[0] !== "" && ne.unshift(""), ne.length < 2 && ne.unshift(""), v.pathname = ne.join("/");
      } else v.pathname = y.pathname;
      if (v.search = y.search, v.query = y.query, v.host = y.host || "", v.auth = y.auth, v.hostname = y.hostname || y.host, v.port = y.port, v.pathname || v.search) {
        var z = v.pathname || "", V = v.search || "";
        v.path = z + V;
      }
      return v.slashes = v.slashes || y.slashes, v.href = v.format(), v;
    }
    var te = v.pathname && v.pathname.charAt(0) === "/", Y = y.host || y.pathname && y.pathname.charAt(0) === "/", X = Y || te || v.host && y.pathname, ce = X, Z = v.pathname && v.pathname.split("/") || [], ne = y.pathname && y.pathname.split("/") || [], de = v.protocol && !S[v.protocol];
    if (de && (v.hostname = "", v.port = null, v.host && (Z[0] === "" ? Z[0] = v.host : Z.unshift(v.host)), v.host = "", y.protocol && (y.hostname = null, y.port = null, y.host && (ne[0] === "" ? ne[0] = y.host : ne.unshift(y.host)), y.host = null), X = X && (ne[0] === "" || Z[0] === "")), Y) v.host = y.host || y.host === "" ? y.host : v.host, v.hostname = y.hostname || y.hostname === "" ? y.hostname : v.hostname, v.search = y.search, v.query = y.query, Z = ne;
    else if (ne.length) Z || (Z = []), Z.pop(), Z = Z.concat(ne), v.search = y.search, v.query = y.query;
    else if (y.search != null) {
      if (de) {
        v.host = Z.shift(), v.hostname = v.host;
        var me = v.host && v.host.indexOf("@") > 0 ? v.host.split("@") : false;
        me && (v.auth = me.shift(), v.hostname = me.shift(), v.host = v.hostname);
      }
      return v.search = y.search, v.query = y.query, (v.pathname !== null || v.search !== null) && (v.path = (v.pathname ? v.pathname : "") + (v.search ? v.search : "")), v.href = v.format(), v;
    }
    if (!Z.length) return v.pathname = null, v.search ? v.path = "/" + v.search : v.path = null, v.href = v.format(), v;
    for (var ye = Z.slice(-1)[0], Ae = (v.host || y.host || Z.length > 1) && (ye === "." || ye === "..") || ye === "", we = 0, ve = Z.length; ve >= 0; ve--) ye = Z[ve], ye === "." ? Z.splice(ve, 1) : ye === ".." ? (Z.splice(ve, 1), we++) : we && (Z.splice(ve, 1), we--);
    if (!X && !ce) for (; we--; we) Z.unshift("..");
    X && Z[0] !== "" && (!Z[0] || Z[0].charAt(0) !== "/") && Z.unshift(""), Ae && Z.join("/").substr(-1) !== "/" && Z.push("");
    var Te = Z[0] === "" || Z[0] && Z[0].charAt(0) === "/";
    if (de) {
      v.hostname = Te ? "" : Z.length ? Z.shift() : "", v.host = v.hostname;
      var me = v.host && v.host.indexOf("@") > 0 ? v.host.split("@") : false;
      me && (v.auth = me.shift(), v.hostname = me.shift(), v.host = v.hostname);
    }
    return X = X || v.host && Z.length, X && !Te && Z.unshift(""), Z.length > 0 ? v.pathname = Z.join("/") : (v.pathname = null, v.path = null), (v.pathname !== null || v.search !== null) && (v.path = (v.pathname ? v.pathname : "") + (v.search ? v.search : "")), v.auth = y.auth || v.auth, v.slashes = v.slashes || y.slashes, v.href = v.format(), v;
  }, e.prototype.parseHost = function() {
    var y = this.host, O = n.exec(y);
    O && (O = O[0], O !== ":" && (this.port = O.substr(1)), y = y.substr(0, y.length - O.length)), y && (this.hostname = y);
  }, Ir.parse = m, Ir.resolve = R, Ir.resolveObject = A, Ir.format = w, Ir.Url = e, Ir;
}
function Zg(t) {
  if (typeof t == "string") t = new URL(t);
  else if (!(t instanceof URL)) throw new Deno.errors.InvalidData("invalid argument path , must be a string or URL");
  if (t.protocol !== "file:") throw new Deno.errors.InvalidData("invalid url scheme");
  return ku ? LA(t) : qA(t);
}
function LA(t) {
  let e = t.hostname, r = t.pathname;
  for (let n = 0; n < r.length; n++) if (r[n] === "%") {
    let i = r.codePointAt(n + 2) || 32;
    if (r[n + 1] === "2" && i === 102 || r[n + 1] === "5" && i === 99) throw new Deno.errors.InvalidData("must not include encoded \\ or / characters");
  }
  if (r = r.replace(RA, "\\"), r = decodeURIComponent(r), e !== "") return `\\\\${e}${r}`;
  {
    let n = r.codePointAt(1) | 32, i = r[2];
    if (n < TA || n > OA || i !== ":") throw new Deno.errors.InvalidData("file url path must be absolute");
    return r.slice(1);
  }
}
function qA(t) {
  if (t.hostname !== "") throw new Deno.errors.InvalidData("invalid file url hostname");
  let e = t.pathname;
  for (let r = 0; r < e.length; r++) if (e[r] === "%") {
    let n = e.codePointAt(r + 2) || 32;
    if (e[r + 1] === "2" && n === 102) throw new Deno.errors.InvalidData("must not include encoded / characters");
  }
  return decodeURIComponent(e);
}
function ey(t) {
  let e = Su.resolve(t), r = t.charCodeAt(t.length - 1);
  (r === PA || ku && r === xA) && e[e.length - 1] !== Su.sep && (e += "/");
  let n = new URL("file://");
  return e.includes("%") && (e = e.replace(kA, "%25")), !ku && e.includes("\\") && (e = e.replace(CA, "%5C")), e.includes(`
`) && (e = e.replace(MA, "%0A")), e.includes("\r") && (e = e.replace(BA, "%0D")), e.includes("	") && (e = e.replace(NA, "%09")), n.pathname = e, n;
}
var dA;
var Eu;
var Vg;
var Au;
var Iu;
var Hg;
var xu;
var zg;
var Pu;
var Gg;
var Tu;
var Qg;
var Ou;
var Kg;
var Ru;
var Yg;
var Ir;
var Jg;
var Ve;
var _A;
var wA;
var vA;
var SA;
var EA;
var AA;
var IA;
var xA;
var PA;
var TA;
var OA;
var ku;
var RA;
var kA;
var CA;
var MA;
var BA;
var NA;
var ry = je(() => {
  x();
  T();
  P2();
  pg();
  Ug();
  Wg();
  wu();
  dA = Object.freeze(/* @__PURE__ */ Object.create(null)), Eu = {}, Vg = false, Au = typeof globalThis < "u" ? globalThis : typeof self < "u" ? self : global;
  Iu = {}, Hg = false;
  xu = {}, zg = false;
  Pu = {}, Gg = false;
  Tu = {}, Qg = false;
  Ou = {}, Kg = false;
  Ru = {}, Yg = false;
  Ir = {}, Jg = false;
  Ve = mA();
  Ve.parse;
  Ve.resolve;
  Ve.resolveObject;
  Ve.format;
  Ve.Url;
  _A = typeof Deno < "u" ? Deno.build.os === "windows" ? "win32" : Deno.build.os : void 0;
  Ve.URL = typeof URL < "u" ? URL : null;
  Ve.pathToFileURL = ey;
  Ve.fileURLToPath = Zg;
  wA = Ve.Url, vA = Ve.format, SA = Ve.resolve, EA = Ve.resolveObject, AA = Ve.parse, IA = Ve.URL, xA = 92, PA = 47, TA = 97, OA = 122, ku = _A === "win32", RA = /\//g, kA = /%/g, CA = /\\/g, MA = /\n/g, BA = /\r/g, NA = /\t/g;
});
var iy = H((wj, ny) => {
  "use strict";
  x();
  T();
  P2();
  ny.exports = function() {
    throw new Error("ws does not work in the browser. Browser clients must use the native WebSocket object");
  };
});
var bo = H((Zn) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(Zn, "__esModule", { value: true });
  Zn.BufferedDuplex = void 0;
  Zn.writev = sy;
  var DA = Qt(), oy = (Re(), ge(Be));
  function sy(t, e) {
    let r = new Array(t.length);
    for (let n = 0; n < t.length; n++) typeof t[n].chunk == "string" ? r[n] = oy.Buffer.from(t[n].chunk, "utf8") : r[n] = t[n].chunk;
    this._write(oy.Buffer.concat(r), "binary", e);
  }
  var Mu = class extends DA.Duplex {
    socket;
    proxy;
    isSocketOpen;
    writeQueue;
    constructor(e, r, n) {
      super({ objectMode: true }), this.proxy = r, this.socket = n, this.writeQueue = [], e.objectMode || (this._writev = sy.bind(this)), this.isSocketOpen = false, this.proxy.on("data", (i) => {
        !this.destroyed && this.readable && this.push(i);
      });
    }
    _read(e) {
      this.proxy.read(e);
    }
    _write(e, r, n) {
      this.isSocketOpen ? this.writeToProxy(e, r, n) : this.writeQueue.push({ chunk: e, encoding: r, cb: n });
    }
    _final(e) {
      this.writeQueue = [], this.proxy.end(e);
    }
    _destroy(e, r) {
      this.writeQueue = [], this.proxy.destroy(), r(e);
    }
    socketReady() {
      this.emit("connect"), this.isSocketOpen = true, this.processWriteQueue();
    }
    writeToProxy(e, r, n) {
      this.proxy.write(e, r) === false ? this.proxy.once("drain", n) : n();
    }
    processWriteQueue() {
      for (; this.writeQueue.length > 0; ) {
        let { chunk: e, encoding: r, cb: n } = this.writeQueue.shift();
        this.writeToProxy(e, r, n);
      }
    }
  };
  Zn.BufferedDuplex = Mu;
});
var ei = H((ir) => {
  "use strict";
  x();
  T();
  P2();
  var Nu = ir && ir.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(ir, "__esModule", { value: true });
  ir.streamBuilder = ir.browserStreamBuilder = void 0;
  var mo = (Re(), ge(Be)), ay = Nu(iy()), UA = Nu(Yt()), FA = Qt(), jA = Nu(Yn()), Bu = bo(), nr = (0, UA.default)("mqttjs:ws"), $A = ["rejectUnauthorized", "ca", "cert", "key", "pfx", "passphrase"];
  function uy(t, e) {
    let r = `${t.protocol}://${t.hostname}:${t.port}${t.path}`;
    return typeof t.transformWsUrl == "function" && (r = t.transformWsUrl(r, t, e)), r;
  }
  function ly(t) {
    let e = t;
    return t.port || (t.protocol === "wss" ? e.port = 443 : e.port = 80), t.path || (e.path = "/"), t.wsOptions || (e.wsOptions = {}), !jA.default && !t.forceNativeWebSocket && t.protocol === "wss" && $A.forEach((r) => {
      Object.prototype.hasOwnProperty.call(t, r) && !Object.prototype.hasOwnProperty.call(t.wsOptions, r) && (e.wsOptions[r] = t[r]);
    }), e;
  }
  function WA(t) {
    let e = ly(t);
    if (e.hostname || (e.hostname = e.host), !e.hostname) {
      if (typeof document > "u") throw new Error("Could not determine host. Specify host manually.");
      let r = new URL(document.URL);
      e.hostname = r.hostname, e.port || (e.port = Number(r.port));
    }
    return e.objectMode === void 0 && (e.objectMode = !(e.binary === true || e.binary === void 0)), e;
  }
  function VA(t, e, r) {
    nr("createWebSocket"), nr(`protocol: ${r.protocolId} ${r.protocolVersion}`);
    let n = r.protocolId === "MQIsdp" && r.protocolVersion === 3 ? "mqttv3.1" : "mqtt";
    nr(`creating new Websocket for url: ${e} and protocol: ${n}`);
    let i;
    return r.createWebsocket ? i = r.createWebsocket(e, [n], r) : i = new ay.default(e, [n], r.wsOptions), i;
  }
  function HA(t, e) {
    let r = e.protocolId === "MQIsdp" && e.protocolVersion === 3 ? "mqttv3.1" : "mqtt", n = uy(e, t), i;
    return e.createWebsocket ? i = e.createWebsocket(n, [r], e) : i = new WebSocket(n, [r]), i.binaryType = "arraybuffer", i;
  }
  var zA = (t, e) => {
    nr("streamBuilder");
    let r = ly(e);
    r.hostname = r.hostname || r.host || "localhost";
    let n = uy(r, t), i = VA(t, n, r), s = ay.default.createWebSocketStream(i, r.wsOptions);
    return s.url = n, i.on("close", () => {
      s.destroy();
    }), s;
  };
  ir.streamBuilder = zA;
  var GA = (t, e) => {
    nr("browserStreamBuilder");
    let r, i = WA(e).browserBufferSize || 1024 * 512, s = e.browserBufferTimeout || 1e3, o = !e.objectMode, u = HA(t, e), c = d(e, S, b);
    e.objectMode || (c._writev = Bu.writev.bind(c)), c.on("close", () => {
      u.close();
    });
    let f = typeof u.addEventListener < "u";
    u.readyState === u.OPEN ? (r = c, r.socket = u) : (r = new Bu.BufferedDuplex(e, c, u), f ? u.addEventListener("open", h) : u.onopen = h), f ? (u.addEventListener("close", _), u.addEventListener("error", p), u.addEventListener("message", I2)) : (u.onclose = _, u.onerror = p, u.onmessage = I2);
    function d(m, w, R) {
      let A = new FA.Transform({ objectMode: m.objectMode });
      return A._write = w, A._flush = R, A;
    }
    function h() {
      nr("WebSocket onOpen"), r instanceof Bu.BufferedDuplex && r.socketReady();
    }
    function _(m) {
      nr("WebSocket onClose", m), r.end(), r.destroy();
    }
    function p(m) {
      nr("WebSocket onError", m);
      let w = new Error("WebSocket error");
      w.event = m, r.destroy(w);
    }
    async function I2(m) {
      if (!c || !c.readable || !c.writable) return;
      let { data: w } = m;
      w instanceof ArrayBuffer ? w = mo.Buffer.from(w) : w instanceof Blob ? w = mo.Buffer.from(await new Response(w).arrayBuffer()) : w = mo.Buffer.from(w, "utf8"), c.push(w);
    }
    function S(m, w, R) {
      if (u.bufferedAmount > i) {
        setTimeout(S, s, m, w, R);
        return;
      }
      o && typeof m == "string" && (m = mo.Buffer.from(m, "utf8"));
      try {
        u.send(m);
      } catch (A) {
        return R(A);
      }
      R();
    }
    function b(m) {
      u.close(), m();
    }
    return r;
  };
  ir.browserStreamBuilder = GA;
});
var Lu = {};
Or(Lu, { Server: () => Qe, Socket: () => Qe, Stream: () => Qe, _createServerHandle: () => Qe, _normalizeArgs: () => Qe, _setSimultaneousAccepts: () => Qe, connect: () => Qe, createConnection: () => Qe, createServer: () => Qe, default: () => QA, isIP: () => Qe, isIPv4: () => Qe, isIPv6: () => Qe });
function Qe() {
  throw new Error("Node.js net module is not supported by JSPM core outside of Node.js");
}
var QA;
var qu = je(() => {
  x();
  T();
  P2();
  QA = { _createServerHandle: Qe, _normalizeArgs: Qe, _setSimultaneousAccepts: Qe, connect: Qe, createConnection: Qe, createServer: Qe, isIP: Qe, isIPv4: Qe, isIPv6: Qe, Server: Qe, Socket: Qe, Stream: Qe };
});
var Du = H((o6, cy) => {
  x();
  T();
  P2();
  cy.exports = {};
});
var Fu = H((ti) => {
  "use strict";
  x();
  T();
  P2();
  var Uu = ti && ti.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(ti, "__esModule", { value: true });
  var KA = Uu((qu(), ge(Lu))), YA = Uu(Yt()), JA = Uu(Du()), XA = (0, YA.default)("mqttjs:tcp"), ZA = (t, e) => {
    if (e.port = e.port || 1883, e.hostname = e.hostname || e.host || "localhost", e.socksProxy) return (0, JA.default)(e.hostname, e.port, e.socksProxy, { timeout: e.socksTimeout });
    let { port: r, path: n } = e, i = e.hostname;
    return XA("port %d and host %s", r, i), KA.default.createConnection({ port: r, host: i, path: n });
  };
  ti.default = ZA;
});
var fy = {};
Or(fy, { default: () => eI });
var eI;
var dy = je(() => {
  x();
  T();
  P2();
  eI = {};
});
var $u = H((ri) => {
  "use strict";
  x();
  T();
  P2();
  var ju = ri && ri.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(ri, "__esModule", { value: true });
  var hy = (dy(), ge(fy)), tI = ju((qu(), ge(Lu))), rI = ju(Yt()), nI = ju(Du()), iI = (0, rI.default)("mqttjs:tls");
  function oI(t) {
    let { host: e, port: r, socksProxy: n, ...i } = t;
    if (n !== void 0) {
      let s = (0, nI.default)(e, r, n, { timeout: t.socksTimeout });
      return (0, hy.connect)({ ...i, host: e, socket: s });
    }
    return (0, hy.connect)(t);
  }
  var sI = (t, e) => {
    e.port = e.port || 8883, e.host = e.hostname || e.host || "localhost", e.rejectUnauthorized = e.rejectUnauthorized !== false, delete e.path, iI("port %d host %s rejectUnauthorized %b", e.port, e.host, e.rejectUnauthorized);
    let r = e.servername || (tI.default.isIP(e.host) === 0 ? e.host : void 0), n = oI({ ...e, servername: r });
    n.on("secureConnect", () => {
      e.rejectUnauthorized && !n.authorized ? n.emit("error", new Error("TLS not authorized")) : n.removeListener("error", i);
    });
    function i(s) {
      e.rejectUnauthorized && t.emit("error", s), n.end();
    }
    return n.on("error", i), n;
  };
  ri.default = sI;
});
var Hu = H((Vu) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(Vu, "__esModule", { value: true });
  var py = (Re(), ge(Be)), aI = Qt(), uI = bo(), _t, Wu, Ke;
  function lI() {
    let t = new aI.Transform();
    return t._write = (e, r, n) => {
      _t.send({ data: e.buffer, success() {
        n();
      }, fail(i) {
        n(new Error(i));
      } });
    }, t._flush = (e) => {
      _t.close({ success() {
        e();
      } });
    }, t;
  }
  function cI(t) {
    t.hostname || (t.hostname = "localhost"), t.path || (t.path = "/"), t.wsOptions || (t.wsOptions = {});
  }
  function fI(t, e) {
    let r = t.protocol === "wxs" ? "wss" : "ws", n = `${r}://${t.hostname}${t.path}`;
    return t.port && t.port !== 80 && t.port !== 443 && (n = `${r}://${t.hostname}:${t.port}${t.path}`), typeof t.transformWsUrl == "function" && (n = t.transformWsUrl(n, t, e)), n;
  }
  function dI() {
    _t.onOpen(() => {
      Ke.socketReady();
    }), _t.onMessage((t) => {
      let { data: e } = t;
      e instanceof ArrayBuffer ? e = py.Buffer.from(e) : e = py.Buffer.from(e, "utf8"), Wu.push(e);
    }), _t.onClose(() => {
      Ke.emit("close"), Ke.end(), Ke.destroy();
    }), _t.onError((t) => {
      let e = new Error(t.errMsg);
      Ke.destroy(e);
    });
  }
  var hI = (t, e) => {
    if (e.hostname = e.hostname || e.host, !e.hostname) throw new Error("Could not determine host. Specify host manually.");
    let r = e.protocolId === "MQIsdp" && e.protocolVersion === 3 ? "mqttv3.1" : "mqtt";
    cI(e);
    let n = fI(e, t);
    _t = wx.connectSocket({ url: n, protocols: [r] }), Wu = lI(), Ke = new uI.BufferedDuplex(e, Wu, _t), Ke._destroy = (s, o) => {
      _t.close({ success() {
        o && o(s);
      } });
    };
    let i = Ke.destroy;
    return Ke.destroy = (s, o) => (Ke.destroy = i, setTimeout(() => {
      _t.close({ fail() {
        Ke._destroy(s, o);
      } });
    }, 0), Ke), dI(), Ke;
  };
  Vu.default = hI;
});
var Qu = H((Gu) => {
  "use strict";
  x();
  T();
  P2();
  Object.defineProperty(Gu, "__esModule", { value: true });
  var zu = (Re(), ge(Be)), pI = Qt(), gI = bo(), qt, ni, nn, gy = false;
  function yI() {
    let t = new pI.Transform();
    return t._write = (e, r, n) => {
      qt.sendSocketMessage({ data: e.buffer, success() {
        n();
      }, fail() {
        n(new Error());
      } });
    }, t._flush = (e) => {
      qt.closeSocket({ success() {
        e();
      } });
    }, t;
  }
  function bI(t) {
    t.hostname || (t.hostname = "localhost"), t.path || (t.path = "/"), t.wsOptions || (t.wsOptions = {});
  }
  function mI(t, e) {
    let r = t.protocol === "alis" ? "wss" : "ws", n = `${r}://${t.hostname}${t.path}`;
    return t.port && t.port !== 80 && t.port !== 443 && (n = `${r}://${t.hostname}:${t.port}${t.path}`), typeof t.transformWsUrl == "function" && (n = t.transformWsUrl(n, t, e)), n;
  }
  function _I() {
    gy || (gy = true, qt.onSocketOpen(() => {
      nn.socketReady();
    }), qt.onSocketMessage((t) => {
      if (typeof t.data == "string") {
        let e = zu.Buffer.from(t.data, "base64");
        ni.push(e);
      } else {
        let e = new FileReader();
        e.addEventListener("load", () => {
          if (e.result instanceof ArrayBuffer) {
            ni.push(zu.Buffer.from(e.result));
            return;
          }
          ni.push(zu.Buffer.from(e.result, "utf-8"));
        }), e.readAsArrayBuffer(t.data);
      }
    }), qt.onSocketClose(() => {
      nn.end(), nn.destroy();
    }), qt.onSocketError((t) => {
      nn.destroy(t);
    }));
  }
  var wI = (t, e) => {
    if (e.hostname = e.hostname || e.host, !e.hostname) throw new Error("Could not determine host. Specify host manually.");
    let r = e.protocolId === "MQIsdp" && e.protocolVersion === 3 ? "mqttv3.1" : "mqtt";
    bI(e);
    let n = mI(e, t);
    return qt = e.my, qt.connectSocket({ url: n, protocols: r }), ni = yI(), nn = new gI.BufferedDuplex(e, ni, qt), _I(), nn;
  };
  Gu.default = wI;
});
var my = H((on) => {
  "use strict";
  x();
  T();
  P2();
  var _o = on && on.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(on, "__esModule", { value: true });
  on.connectAsync = TI;
  var vI = _o(Yt()), SI = _o((ry(), ge(ty))), EI = _o(go()), Ku = _o(Yn());
  typeof L2?.nextTick != "function" && (L2.nextTick = setImmediate);
  var Yu = (0, vI.default)("mqttjs"), ct = null, Dt = null;
  function AI() {
    return ct || (ct = /* @__PURE__ */ Object.create(null), ct.ws = ei().streamBuilder, ct.wss = ei().streamBuilder, ct.mqtt = Fu().default, ct.tcp = Fu().default, ct.ssl = $u().default, ct.tls = ct.ssl, ct.mqtts = $u().default), ct;
  }
  function II() {
    return Dt || (Dt = /* @__PURE__ */ Object.create(null), Dt.ws = ei().browserStreamBuilder, Dt.wss = ei().browserStreamBuilder, Dt.wx = Hu().default, Dt.wxs = Hu().default, Dt.ali = Qu().default, Dt.alis = Qu().default), Dt;
  }
  var Ju = ["mqtts", "tls", "ssl", "wss", "wxs", "alis"];
  function xI() {
    return typeof location < "u" ? location.protocol === "https:" ? "wss" : "ws" : typeof document < "u" && new URL(document.URL).protocol === "https:" ? "wss" : "ws";
  }
  function PI(t) {
    if (t.auth) {
      let e = t.auth.indexOf(":");
      e !== -1 ? (t.username = t.auth.slice(0, e), t.password = t.auth.slice(e + 1)) : t.username = t.auth;
    }
  }
  function yy(t) {
    return t?.replace(/:$/, "").toLowerCase();
  }
  function by(t, e) {
    if (Yu("connecting to an MQTT broker..."), typeof t == "object" && !e && (e = t, t = ""), e = e || {}, t && typeof t == "string") {
      let s = SI.default.parse(t, true), o = {}, u = !s.protocol && !s.hostname && s.path?.startsWith("/") && (Ku.default || e.forceNativeWebSocket);
      if (s.port != null && (o.port = Number(s.port)), o.host = s.hostname, o.query = s.query, o.auth = s.auth, o.protocol = s.protocol, o.path = s.path, e = { ...o, ...e }, !e.protocol && !u) throw new Error("Missing protocol");
      e.protocol = e.protocol || xI();
    }
    if (e.protocol = yy(e.protocol), e.unixSocket = e.unixSocket || e.protocol?.includes("+unix"), e.unixSocket ? e.protocol = e.protocol.replace("+unix", "") : !e.protocol?.startsWith("ws") && !e.protocol?.startsWith("wx") && delete e.path, PI(e), e.query && typeof e.query.clientId == "string" && (e.clientId = e.query.clientId), Ku.default || e.unixSocket ? e.socksProxy = void 0 : e.socksProxy === void 0 && typeof L2 < "u" && (e.socksProxy = L2.env.MQTTJS_SOCKS_PROXY), e.cert && e.key) if (e.protocol) {
      if (!Ju.includes(e.protocol)) switch (e.protocol) {
        case "mqtt":
          e.protocol = "mqtts";
          break;
        case "ws":
          e.protocol = "wss";
          break;
        case "wx":
          e.protocol = "wxs";
          break;
        case "ali":
          e.protocol = "alis";
          break;
        default:
          throw new Error(`Unknown protocol for secure connection: "${e.protocol}"!`);
      }
    } else throw new Error("Missing secure protocol key");
    let r = Ku.default || e.forceNativeWebSocket ? II() : AI();
    if (!r[e.protocol]) {
      let s = e.protocol, o = Ju.includes(s);
      if (e.protocol = ["mqtt", "mqtts", "ws", "wss", "wx", "wxs", "ali", "alis"].filter((u) => o && !Ju.includes(u) ? false : typeof r[u] == "function")[0], o && !e.protocol) throw new Error(`No secure transport available for protocol "${s}"`);
      Yu("no transport for %s, falling back to %s", s, e.protocol);
    }
    if (e.clean === false && !e.clientId) throw new Error("Missing clientId for unclean clients");
    e.protocol && (e.defaultProtocol = e.protocol);
    function n(s) {
      return e.servers && ((!s._reconnectCount || s._reconnectCount === e.servers.length) && (s._reconnectCount = 0), e.host = e.servers[s._reconnectCount].host, e.port = e.servers[s._reconnectCount].port, e.protocol = e.servers[s._reconnectCount].protocol ? yy(e.servers[s._reconnectCount].protocol) : e.defaultProtocol, e.hostname = e.host, s._reconnectCount++), Yu("calling streambuilder for", e.protocol), r[e.protocol](s, e);
    }
    let i = new EI.default(n, e);
    return i.on("error", () => {
    }), i;
  }
  function TI(t, e, r = true) {
    return new Promise((n, i) => {
      let s = by(t, e), o = { connect: (c) => {
        u(), n(s);
      }, end: () => {
        u(), n(s);
      }, error: (c) => {
        u(), s.end(), i(c);
      } };
      r === false && (o.close = () => {
        o.error(new Error("Couldn't connect to server"));
      });
      function u() {
        Object.keys(o).forEach((c) => {
          s.off(c, o[c]);
        });
      }
      Object.keys(o).forEach((c) => {
        s.on(c, o[c]);
      });
    });
  }
  on.default = by;
});
var Zu = H((be) => {
  "use strict";
  x();
  T();
  P2();
  var _y = be && be.__createBinding || (Object.create ? (function(t, e, r, n) {
    n === void 0 && (n = r);
    var i = Object.getOwnPropertyDescriptor(e, r);
    (!i || ("get" in i ? !e.__esModule : i.writable || i.configurable)) && (i = { enumerable: true, get: function() {
      return e[r];
    } }), Object.defineProperty(t, n, i);
  }) : (function(t, e, r, n) {
    n === void 0 && (n = r), t[n] = e[r];
  })), OI = be && be.__setModuleDefault || (Object.create ? (function(t, e) {
    Object.defineProperty(t, "default", { enumerable: true, value: e });
  }) : function(t, e) {
    t.default = e;
  }), RI = be && be.__importStar || /* @__PURE__ */ (function() {
    var t = function(e) {
      return t = Object.getOwnPropertyNames || function(r) {
        var n = [];
        for (var i in r) Object.prototype.hasOwnProperty.call(r, i) && (n[n.length] = i);
        return n;
      }, t(e);
    };
    return function(e) {
      if (e && e.__esModule) return e;
      var r = {};
      if (e != null) for (var n = t(e), i = 0; i < n.length; i++) n[i] !== "default" && _y(r, e, n[i]);
      return OI(r, e), r;
    };
  })(), Xu = be && be.__exportStar || function(t, e) {
    for (var r in t) r !== "default" && !Object.prototype.hasOwnProperty.call(e, r) && _y(e, t, r);
  }, ii = be && be.__importDefault || function(t) {
    return t && t.__esModule ? t : { default: t };
  };
  Object.defineProperty(be, "__esModule", { value: true });
  be.ReasonCodes = be.KeepaliveManager = be.UniqueMessageIdProvider = be.DefaultMessageIdProvider = be.Store = be.MqttClient = be.connectAsync = be.connect = be.Client = void 0;
  var wy = ii(go());
  be.MqttClient = wy.default;
  var kI = ii(Sa());
  be.DefaultMessageIdProvider = kI.default;
  var CI = ii(dg());
  be.UniqueMessageIdProvider = CI.default;
  var MI = ii(sa());
  be.Store = MI.default;
  var vy = RI(my());
  be.connect = vy.default;
  Object.defineProperty(be, "connectAsync", { enumerable: true, get: function() {
    return vy.connectAsync;
  } });
  var BI = ii(qa());
  be.KeepaliveManager = BI.default;
  be.Client = wy.default;
  Xu(go(), be);
  Xu(Ot(), be);
  Xu(na(), be);
  var NI = On();
  Object.defineProperty(be, "ReasonCodes", { enumerable: true, get: function() {
    return NI.ReasonCodes;
  } });
});
var Ey = H((tt) => {
  "use strict";
  x();
  T();
  P2();
  var Sy = tt && tt.__createBinding || (Object.create ? (function(t, e, r, n) {
    n === void 0 && (n = r);
    var i = Object.getOwnPropertyDescriptor(e, r);
    (!i || ("get" in i ? !e.__esModule : i.writable || i.configurable)) && (i = { enumerable: true, get: function() {
      return e[r];
    } }), Object.defineProperty(t, n, i);
  }) : (function(t, e, r, n) {
    n === void 0 && (n = r), t[n] = e[r];
  })), LI = tt && tt.__setModuleDefault || (Object.create ? (function(t, e) {
    Object.defineProperty(t, "default", { enumerable: true, value: e });
  }) : function(t, e) {
    t.default = e;
  }), qI = tt && tt.__importStar || /* @__PURE__ */ (function() {
    var t = function(e) {
      return t = Object.getOwnPropertyNames || function(r) {
        var n = [];
        for (var i in r) Object.prototype.hasOwnProperty.call(r, i) && (n[n.length] = i);
        return n;
      }, t(e);
    };
    return function(e) {
      if (e && e.__esModule) return e;
      var r = {};
      if (e != null) for (var n = t(e), i = 0; i < n.length; i++) n[i] !== "default" && Sy(r, e, n[i]);
      return LI(r, e), r;
    };
  })(), DI = tt && tt.__exportStar || function(t, e) {
    for (var r in t) r !== "default" && !Object.prototype.hasOwnProperty.call(e, r) && Sy(e, t, r);
  };
  Object.defineProperty(tt, "__esModule", { value: true });
  var UI = qI(Zu());
  tt.default = UI;
  DI(Zu(), tt);
});
x();
T();
P2();
var Ay = Ey();
var F$ = Ay;
var { Client: j$, connect: $$, connectAsync: W$, MqttClient: V$, Store: H$, DefaultMessageIdProvider: z$, UniqueMessageIdProvider: G$, KeepaliveManager: Q$, ReasonCodes: K$, ErrorWithReasonCode: Y$, ErrorWithSubackPacket: J$, nextTick: X$, MQTTJS_VERSION: Z$, applyMixin: e4, validateTopic: t4, validateTopics: r4 } = Ay;

// p2p-room.src.js
import { APP_ID, TURN_SERVERS, BROKERS } from "./net-config.js?v=mybkgbni";
var SEND_MS = 33;
var RELAY_MS = 90;
var FULL_MS = 3e3;
var GONE_MS = 1e4;
var FIND_MS = 6e3;
var same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
var local = ["localhost", "127.0.0.1"].includes(location.hostname);
var query = new URLSearchParams(location.search);
var testRelay = local && query.get("relay");
var brokers = local && query.get("broker") ? [query.get("broker")] : local && testRelay ? [] : BROKERS;
var noDirect = query.get("direct") === "0";
var hasRtc = typeof RTCPeerConnection === "function" && !noDirect;
var myPeer = [...crypto.getRandomValues(new Uint8Array(10))].map((b) => (b % 36).toString(36)).join("");
var enc = new TextEncoder();
var dec = new TextDecoder();
var clients = [];
var topics = /* @__PURE__ */ new Map();
function startRelay() {
  if (clients.length) return;
  brokers.forEach((url, n) => {
    const c = F$.connect(url, { clientId: `ds-${myPeer}-${n}`, clean: true, keepalive: 30, connectTimeout: 8e3, reconnectPeriod: 4e3, protocolVersion: 4 });
    c.on("connect", () => {
      for (const t of topics.keys()) c.subscribe(t, { qos: 0 });
      for (const h of topics.values()) h.up();
    });
    c.on("message", (t, bytes) => topics.get(t)?.message(bytes));
    c.on("error", () => {
    });
    clients.push(c);
  });
}
var upList = () => clients.map((c, n) => c.connected ? n : -1).filter((n) => n >= 0);
async function roomKey(name2) {
  const bits = new Uint8Array(await crypto.subtle.digest("SHA-512", enc.encode(`${APP_ID}/${name2}`)));
  const topic = "ds/" + [...bits.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { topic, key: await crypto.subtle.importKey("raw", bits.slice(32), "AES-GCM", false, ["encrypt", "decrypt"]) };
}
function openRoom(name2, { expectPeers, direct = true }) {
  startRelay();
  const others = /* @__PURE__ */ new Map();
  const links = /* @__PURE__ */ new Map();
  const owner = /* @__PURE__ */ new Map();
  const relayed = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set(), upListeners = /* @__PURE__ */ new Set();
  let mine = {}, dirty = {}, relayDirty = {}, timer = 0, sentAt = 0, relaySent = 0, fullAt = 0, updatedAt = Date.now(), snapshot = Object.freeze([]), closed = false;
  let changed = /* @__PURE__ */ new Set(), queued = false, wasUp = null, seq = 0, secret = null, room = null, action = null, helloAt = 0;
  const openedAt = performance.now();
  const makePeer = (id, presence, me) => Object.freeze({ peer: id, by: null, isMe: me, sameTab: me, kind: "viewer", guest: false, presence: Object.freeze(presence), updatedAt: me ? updatedAt : Date.now() });
  const rebuild = () => {
    snapshot = Object.freeze([makePeer(myPeer, { ...mine }, true), ...others.values()]);
  };
  const tell = (id, how) => {
    rebuild();
    changed.add(`${how}:${id}`);
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      const pick = (h) => snapshot.filter((p) => changed.has(`${h}:${p.peer}`));
      const left = [...changed].filter((c) => c.startsWith("left:") && !others.has(c.slice(5))).map((c) => ({ peer: c.slice(5) }));
      const change = { peers: snapshot, joined: pick("joined"), updated: pick("updated"), left };
      changed = /* @__PURE__ */ new Set();
      for (const fn2 of [...listeners]) {
        try {
          fn2(change);
        } catch (e) {
          console.error(e);
        }
      }
    }, 0);
  };
  const merge = (base, src, full) => {
    if (!src || typeof src !== "object" || Array.isArray(src)) return null;
    const next = full ? {} : { ...base };
    for (const k of Object.keys(src).slice(0, 40)) {
      if (!/^[A-Za-z]\w{0,31}$/.test(k)) continue;
      if (src[k] === null) delete next[k];
      else next[k] = src[k];
    }
    return JSON.stringify(next).length > 9e3 ? null : next;
  };
  const show = (id) => {
    if (id === myPeer) return;
    const link = links.get(owner.get(id)), via = link || relayed.get(id);
    if (!via) {
      if (others.delete(id)) tell(id, "left");
      return;
    }
    const isNew = !others.has(id);
    others.set(id, makePeer(id, via.presence, false));
    tell(id, isNew ? "joined" : "updated");
  };
  const connected = () => {
    if (closed) return false;
    if (others.size) return true;
    if (expectPeers && performance.now() - openedAt < FIND_MS) return false;
    return upList().length > 0 || !!room && Object.values(getRelaySockets()).some((s) => s?.readyState === 1);
  };
  const post = async (msg, to) => {
    if (!secret || !to.length) return;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, secret.key, enc.encode(JSON.stringify(msg))));
    const out = new Uint8Array(12 + body.length);
    out.set(iv);
    out.set(body, 12);
    for (const n of to) if (clients[n]?.connected) clients[n].publish(secret.topic, out, { qos: 0 });
  };
  const sendFull = (extra) => {
    fullAt = performance.now();
    relayDirty = {};
    return post({ i: myPeer, s: ++seq, b: upList(), f: mine, ...extra }, upList());
  };
  const onRelay = async (bytes) => {
    let m;
    try {
      m = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, secret.key, bytes.slice(12))));
    } catch {
      return;
    }
    if (closed || !m || typeof m.i !== "string" || !/^[a-z0-9]{10}$/.test(m.i) || m.i === myPeer || !Number.isInteger(m.s)) return;
    const r = relayed.get(m.i);
    if (m.x) {
      if (r) {
        relayed.delete(m.i);
        show(m.i);
      }
      return;
    }
    if (r && m.s <= r.seq) return;
    if (!r && !m.f) return;
    const next = merge(r?.presence, m.f || m.u, !!m.f);
    if (!next) return;
    relayed.set(m.i, { presence: next, seq: m.s, at: performance.now(), up: Array.isArray(m.b) ? m.b.filter(Number.isInteger).slice(0, 8) : r?.up || [] });
    if (!owner.has(m.i) || !r) show(m.i);
    if (m.h || !r) {
      const now2 = performance.now();
      if (now2 - helloAt > 250) {
        helloAt = now2;
        setTimeout(() => !closed && sendFull(), 30 + Math.random() * 120);
      }
    }
  };
  const flushRelay = (now2) => {
    if (now2 - fullAt > FULL_MS) {
      sendFull();
      return;
    }
    if (now2 - relaySent < RELAY_MS || !Object.keys(relayDirty).length) return;
    const ups = upList(), to = /* @__PURE__ */ new Set();
    let needed = false;
    for (const [id, r] of relayed) {
      if (owner.has(id)) continue;
      needed = true;
      const both = ups.filter((n) => r.up.includes(n));
      if (both.length) to.add(both[0]);
      else ups.forEach((n) => to.add(n));
    }
    if (!needed) {
      relayDirty = {};
      return;
    }
    relaySent = now2;
    const u = relayDirty;
    relayDirty = {};
    post({ i: myPeer, s: ++seq, b: ups, u }, [...to]);
  };
  roomKey(name2).then((k) => {
    if (closed) return;
    secret = k;
    topics.set(k.topic, { message: onRelay, up: () => sendFull({ h: 1 }) });
    for (const c of clients) if (c.connected) c.subscribe(k.topic, { qos: 0 });
    if (upList().length) setTimeout(() => !closed && sendFull({ h: 1 }), 60);
  });
  const startDirect = () => {
    if (room || closed || !hasRtc) return;
    const config = { appId: APP_ID, ...TURN_SERVERS.length ? { turnConfig: TURN_SERVERS } : {}, relayConfig: testRelay ? { urls: [testRelay] } : { redundancy: 6 } };
    try {
      room = joinRoom(config, name2);
    } catch (e) {
      console.warn(e);
      return;
    }
    action = room.makeAction("p");
    room.onPeerJoin(({ peerId }) => {
      if (!links.has(peerId)) links.set(peerId, { id: null, presence: {} });
      action.send({ i: myPeer, f: mine }, { target: peerId }).catch(() => {
      });
    });
    room.onPeerLeave(({ peerId }) => {
      const link = links.get(peerId);
      links.delete(peerId);
      if (!link?.id || owner.get(link.id) !== peerId) return;
      owner.delete(link.id);
      const again = [...links].find(([, l]) => l.id === link.id);
      if (again) owner.set(link.id, again[0]);
      const r = relayed.get(link.id);
      if (r && performance.now() - r.at > GONE_MS / 2) relayed.delete(link.id);
      show(link.id);
      sendFull();
    });
    action.onMessage((data, { peerId }) => {
      if (closed || !data || typeof data !== "object") return;
      const link = links.get(peerId) || { id: null, presence: {} };
      if (data.f && !link.id && typeof data.i === "string" && /^[a-z0-9]{10}$/.test(data.i)) link.id = data.i;
      const next = merge(link.presence, data.f || data.u, !!data.f);
      if (!next) return;
      link.presence = next;
      links.set(peerId, link);
      if (!link.id || link.id === myPeer) return;
      if (!owner.has(link.id)) owner.set(link.id, peerId);
      if (owner.get(link.id) === peerId) show(link.id);
    });
  };
  if (direct) startDirect();
  const pulse = setInterval(() => {
    const now2 = performance.now();
    flushRelay(now2);
    for (const [id, r] of relayed) if (now2 - r.at > GONE_MS) {
      relayed.delete(id);
      show(id);
    }
    if (!direct && !room && !upList().length && now2 - openedAt > 8e3) startDirect();
    const up2 = connected();
    if (up2 !== wasUp) {
      wasUp = up2;
      for (const fn2 of [...upListeners]) fn2(up2);
    }
  }, 30);
  const flush = () => {
    timer = 0;
    sentAt = performance.now();
    if (closed || !Object.keys(dirty).length) return;
    const patch = dirty;
    dirty = {};
    if (links.size) action.send({ u: patch }).catch(() => {
    });
  };
  rebuild();
  return {
    name: name2,
    connected,
    peers: () => snapshot,
    /** For check.html: how each player is reached. */
    info: () => [...others.keys()].map((id) => ({ id, how: owner.has(id) ? "direct" : "relay" })),
    presence(patch) {
      if (closed) return Promise.reject(Object.assign(new Error("left"), { code: "invalid_argument" }));
      const next = { ...mine };
      for (const [k, v] of Object.entries(patch)) if (v === null) delete next[k];
      else next[k] = v;
      if (enc.encode(JSON.stringify(next)).length > 4096) return Promise.reject(Object.assign(new Error("too big"), { code: "invalid_argument" }));
      for (const [k, v] of Object.entries(patch)) if (!same(mine[k] ?? null, v)) {
        dirty[k] = v;
        relayDirty[k] = v;
      }
      mine = JSON.parse(JSON.stringify(next));
      updatedAt = Date.now();
      tell(myPeer, "updated");
      if (!timer) timer = setTimeout(flush, Math.max(0, SEND_MS - (performance.now() - sentAt)));
      return Promise.resolve();
    },
    onPeers(fn2) {
      listeners.add(fn2);
      setTimeout(() => listeners.has(fn2) && fn2({ peers: snapshot, joined: snapshot, left: [], updated: [] }));
      return () => listeners.delete(fn2);
    },
    onConnection(fn2) {
      upListeners.add(fn2);
      setTimeout(() => upListeners.has(fn2) && fn2(connected()));
      return () => upListeners.delete(fn2);
    },
    firstPeer(ms) {
      return new Promise((r) => {
        const t0 = performance.now(), i = setInterval(() => {
          if (others.size || closed || performance.now() - t0 > ms) {
            clearInterval(i);
            r();
          }
        }, 60);
      });
    },
    async leave() {
      if (closed) return;
      closed = true;
      clearInterval(pulse);
      clearTimeout(timer);
      listeners.clear();
      upListeners.clear();
      if (secret) {
        await post({ i: myPeer, s: ++seq, x: 1 }, upList());
        topics.delete(secret.topic);
        for (const c of clients) if (c.connected) c.unsubscribe(secret.topic);
      }
      await room?.leave().catch(() => {
      });
    }
  };
}
var probe = { openRoom, brokers: () => brokers.map((url, n) => ({ url, up: !!clients[n]?.connected })), finders: () => Object.entries(getRelaySockets()).map(([url, s]) => ({ url, up: s?.readyState === 1 })), id: myPeer, hasRtc };
var creating = 0;
var main = null;
var rooms = /* @__PURE__ */ new Map();
function mainRoom() {
  if (main) return main;
  const r = openRoom("main", { expectPeers: false, direct: false });
  main = {
    ...r,
    async join(name2) {
      if (rooms.has(name2)) return rooms.get(name2);
      const room = openRoom(name2, { expectPeers: !creating });
      const leave = room.leave;
      room.leave = () => {
        rooms.delete(name2);
        return leave();
      };
      rooms.set(name2, room);
      if (!creating) await room.firstPeer(4e3);
      return room;
    }
  };
  return main;
}
var canPlayOnline = !!globalThis.crypto?.subtle;
globalThis.claude = { use: async (what) => what === "room" && canPlayOnline ? mainRoom() : null };
function teach(Net) {
  const create = Net.prototype.createLobby;
  Net.prototype.createLobby = async function(...a) {
    creating++;
    try {
      return await create.apply(this, a);
    } finally {
      creating--;
    }
  };
}
export {
  canPlayOnline,
  probe,
  teach
};
/*! Bundled license information:

@noble/secp256k1/index.js:
  (*! noble-secp256k1 - MIT License (c) 2019 Paul Miller (paulmillr.com) *)

mqtt/dist/mqtt.esm.js:
  (*! Bundled license information:
  
  @jspm/core/nodelibs/browser/chunk-DtuTasat.js:
    (*! ieee754. BSD-3-Clause License. Feross Aboukhadijeh <https://feross.org/opensource> *)
  
  safe-buffer/index.js:
    (*! safe-buffer. MIT License. Feross Aboukhadijeh <https://feross.org/opensource> *)
  
  @babel/runtime/helpers/regenerator.js:
    (*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE *)
  *)
*/
