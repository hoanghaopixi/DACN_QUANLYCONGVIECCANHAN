// Run with node from frontend/: node tests/location-service.cjs
// Deterministic regression checks for Web location permission & TopBar state handling.
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const local = require('node:module').createRequire(path.resolve('package.json'));
const ts = local('typescript');
const React = local('react');
const { createRoot } = local('react-dom/client');
const { act } = React;

global.IS_REACT_ACT_ENVIRONMENT = true;

function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function compileTs(file, src) {
  return ts.transpileModule(src, {
    fileName: file,
    compilerOptions: {
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
}

function createHarness() {
  const win = Object.assign(new EventTarget(), {
    HTMLIFrameElement: class {},
    setTimeout,
    clearTimeout,
    cancelAnimationFrame() {},
    isSecureContext: true,
  });
  const doc = Object.assign(new EventTarget(), {
    nodeType: 9,
    visibilityState: 'visible',
  });
  const storage = makeStorage();
  const session = makeStorage();

  const windowFocusAdds = [];
  const windowFocusRemoves = [];
  const origWinAdd = win.addEventListener.bind(win);
  const origWinRem = win.removeEventListener.bind(win);
  win.addEventListener = (type, fn, opts) => {
    if (type === 'focus') windowFocusAdds.push(fn);
    return origWinAdd(type, fn, opts);
  };
  win.removeEventListener = (type, fn, opts) => {
    if (type === 'focus') windowFocusRemoves.push(fn);
    return origWinRem(type, fn, opts);
  };

  let currentPermState = 'prompt';
  const statusListeners = new Set();
  const statusAdds = [];
  const statusRemoves = [];
  const permStatus = {
    get state() {
      return currentPermState;
    },
    addEventListener(type, fn) {
      if (type === 'change') {
        statusListeners.add(fn);
        statusAdds.push(fn);
      }
    },
    removeEventListener(type, fn) {
      if (type === 'change') {
        statusListeners.delete(fn);
        statusRemoves.push(fn);
      }
    },
    emitChange(next) {
      currentPermState = next;
      for (const fn of [...statusListeners]) fn();
    },
  };

  let getCurrentPositionCalls = [];
  let getCurrentPositionHandler = () => {
    throw new Error('getCurrentPositionHandler not set');
  };
  let permissionsQueryHandler = async () => permStatus;

  const nav = {
    geolocation: {
      getCurrentPosition(success, error, options) {
        getCurrentPositionCalls.push(options);
        getCurrentPositionHandler(success, error, options);
      },
    },
    permissions: {
      query(desc) {
        return permissionsQueryHandler(desc);
      },
    },
  };

  global.window = win;
  global.document = doc;
  global.localStorage = storage;
  global.sessionStorage = session;
  Object.defineProperty(globalThis, 'navigator', {
    value: nav,
    configurable: true,
    writable: true,
  });

  const localeMod = {};
  const localeSrc = fs.readFileSync(path.join('src', 'i18n', 'locale.ts'), 'utf8');
  new Function('exports', 'localStorage', compileTs('locale.ts', localeSrc))(localeMod, storage);

  let apiGetHandler = async () => ({ data: {} });
  const locSrc = fs.readFileSync(path.join('src', 'services', 'locationService.ts'), 'utf8');
  const locMod = {};
  new Function(
    'exports',
    'require',
    'window',
    'localStorage',
    'sessionStorage',
    'navigator',
    'fetch',
    compileTs('locationService.ts', locSrc)
  )(
    locMod,
    (id) => {
      if (id === '../i18n/locale') return localeMod;
      if (id === './api') {
        return {
          __esModule: true,
          default: { get: (...args) => apiGetHandler(...args), post: async () => ({ data: {} }) },
        };
      }
      if (id === './preferenceService') {
        return { __esModule: true, preferenceService: { updatePreferences: async () => ({}) } };
      }
      return local(id);
    },
    win,
    storage,
    session,
    nav,
    undefined
  );

  let captured = null;
  let topBarSrc = fs.readFileSync(path.join('src', 'components', 'TopBar.tsx'), 'utf8').replaceAll('\r\n', '\n');
  const marker = '  return (\n    <header className="top-bar';
  const idx = topBarSrc.indexOf(marker);
  assert(idx > 0, 'TopBar marker found');
  topBarSrc = `${topBarSrc.slice(0, idx)}  __capture({ geoState, geoIssue, geoAreaName, isLocating, handleRequestLocationPermission });\n  return null;\n}\n`;

  const topBarMod = {};
  new Function(
    'exports',
    'require',
    'window',
    'document',
    'localStorage',
    'sessionStorage',
    'navigator',
    '__capture',
    compileTs('TopBar.tsx', topBarSrc)
  )(
    topBarMod,
    (id) => {
      if (id.startsWith('react')) return local(id);
      if (id === 'lucide-react') return new Proxy({}, { get: () => () => null });
      if (id === '../services/locationService') return locMod;
      if (id === '../services/api') return { getSessionVersion: () => 1 };
      if (id === '../services/authService') return { authService: { getCurrentUser: () => null } };
      if (id === '../services/notificationService') {
        return { notificationService: { getUnreadCount: async () => 0, getNotifications: async () => [] } };
      }
      if (id === '../services/realtimeService') return { realtimeService: { subscribe: () => () => {} } };
      if (id === '../services/browserNotificationService') {
        return { browserNotificationService: { getPermission: () => 'default', dispatchNewBackendNotifications() {} } };
      }
      if (id === '../i18n/LanguageContext') return { useLanguage: () => ({ t: (k) => k, isEnglish: false }) };
      if (id === '../hooks/useModalAnimation') return { useModalAnimation: (open) => ({ shouldRender: open, isClosing: false }) };
      if (id === '../utils/timezones') return { getStoredTimezone: () => 'UTC', getTimezoneOption: () => ({ iana: 'UTC' }) };
      if (id === '../utils/vietnameseSearch') return { matchesSearch: () => true };
      return {};
    },
    win,
    doc,
    storage,
    session,
    nav,
    (state) => {
      captured = state;
    }
  );

  return {
    win,
    doc,
    storage,
    nav,
    permStatus,
    locationService: locMod.locationService,
    LocationRequestError: locMod.LocationRequestError,
    TopBar: topBarMod.default,
    get captured() {
      return captured;
    },
    get calls() {
      return getCurrentPositionCalls;
    },
    resetCalls() {
      getCurrentPositionCalls = [];
    },
    setPermission(state) {
      currentPermState = state;
    },
    setGetPosition(fn) {
      getCurrentPositionHandler = fn;
    },
    setPermissionsQuery(fn) {
      permissionsQueryHandler = fn;
    },
    setApiGet(fn) {
      apiGetHandler = fn;
    },
    listenerStats() {
      return {
        statusActive: statusListeners.size,
        statusAdds: statusAdds.length,
        statusRemoves: statusRemoves.length,
        focusAdds: windowFocusAdds.length,
        focusRemoves: windowFocusRemoves.length,
      };
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 20));
let passed = 0;
let failed = 0;

async function test(name, fn) {
  const h = createHarness();
  try {
    await fn(h);
    passed++;
    console.log('PASS', name);
  } catch (err) {
    failed++;
    console.log('FAIL', name, err?.message || err);
  }
}

(async () => {
  await test('cached coords do not fabricate granted permission when permissions.query throws', async (h) => {
    h.storage.setItem(
      'smarttask_user_coords_v1',
      JSON.stringify({ latitude: 10.7, longitude: 106.6, areaName: 'Cached', updatedAt: Date.now() })
    );
    h.setPermissionsQuery(async () => {
      throw new Error('Permissions API unsupported');
    });
    const state = await h.locationService.checkPermissionState();
    assert.equal(state, 'prompt');
  });

  await test('insecure context resolves to unsupported instead of prompt or denied', async (h) => {
    h.win.isSecureContext = false;
    h.setPermission('granted');
    assert.equal(await h.locationService.checkPermissionState(), 'unsupported');
    await assert.rejects(
      () => h.locationService.requestCurrentPosition(true),
      (err) => err instanceof h.LocationRequestError && err.reason === 'INSECURE_CONTEXT'
    );
    assert.equal(h.calls.length, 0);
  });

  await test('distinguishes site denied vs granted+OS block with no retries on denial', async (h) => {
    h.setPermission('denied');
    h.setGetPosition((_, err) => err({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
    await assert.rejects(
      () => h.locationService.requestCurrentPosition(true),
      (err) => err instanceof h.LocationRequestError && err.reason === 'SITE_DENIED' && err.message === 'PERMISSION_DENIED'
    );
    assert.equal(h.calls.length, 1);

    h.resetCalls();
    h.setPermission('granted');
    await assert.rejects(
      () => h.locationService.requestCurrentPosition(true),
      (err) => err instanceof h.LocationRequestError && err.reason === 'OS_OR_SYSTEM_DENIED' && err.permissionState === 'granted'
    );
    assert.equal(h.calls.length, 1);
  });

  await test('TIMEOUT triggers exactly one low-accuracy retry and can recover', async (h) => {
    h.setPermission('granted');
    let attempt = 0;
    h.setGetPosition((ok, err, opts) => {
      attempt++;
      if (attempt === 1) {
        assert.equal(opts.enableHighAccuracy, true);
        err({ code: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
      } else {
        assert.equal(opts.enableHighAccuracy, false);
        ok({ coords: { latitude: 10.8, longitude: 106.7 } });
      }
    });
    const coords = await h.locationService.requestCurrentPosition(true);
    assert.equal(h.calls.length, 2);
    assert.equal(coords.latitude, 10.8);
  });

  await test('POSITION_UNAVAILABLE retries once and surfaces POSITION_UNAVAILABLE when retry fails', async (h) => {
    h.setPermission('granted');
    h.setGetPosition((_, err) => err({ code: 2, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
    await assert.rejects(
      () => h.locationService.requestCurrentPosition(true),
      (err) => err instanceof h.LocationRequestError && err.reason === 'POSITION_UNAVAILABLE'
    );
    assert.equal(h.calls.length, 2);
  });

  await test('TopBar updates live from denied to granted and does not prompt when prompt', async (h) => {
    h.setPermission('prompt');
    const root = createRoot({ nodeType: 1, tagName: 'DIV', ownerDocument: h.doc, addEventListener() {} });
    await act(async () => {
      root.render(React.createElement(h.TopBar, { currentUser: null, searchQuery: '', onSearchChange() {}, theme: 'light', onToggleTheme() {} }));
      await flush();
    });
    assert.equal(h.captured.geoState, 'prompt');
    assert.equal(h.calls.length, 0);

    await act(async () => {
      h.permStatus.emitChange('denied');
      await flush();
    });
    assert.equal(h.captured.geoState, 'denied');
    assert.equal(h.calls.length, 0);

    h.setGetPosition((ok) => ok({ coords: { latitude: 10.9, longitude: 106.8 } }));
    await act(async () => {
      h.permStatus.emitChange('granted');
      await flush();
    });
    assert.equal(h.captured.geoState, 'granted');
    assert.equal(h.captured.geoIssue, null);
    assert.equal(h.calls.length, 1);

    await act(async () => {
      root.unmount();
    });
    const stats = h.listenerStats();
    assert.equal(stats.statusActive, 0);
    assert.equal(stats.focusRemoves >= stats.focusAdds && stats.focusAdds > 0, true);
  });

  await test('TopBar manual click distinguishes OS_OR_SYSTEM_DENIED and TIMEOUT from site denied', async (h) => {
    h.setPermission('granted');
    h.storage.setItem(
      'smarttask_user_coords_v1',
      JSON.stringify({ latitude: 10.7, longitude: 106.6, areaName: 'District 1', updatedAt: Date.now() })
    );
    const root = createRoot({ nodeType: 1, tagName: 'DIV', ownerDocument: h.doc, addEventListener() {} });
    await act(async () => {
      root.render(React.createElement(h.TopBar, { currentUser: null, searchQuery: '', onSearchChange() {}, theme: 'light', onToggleTheme() {} }));
      await flush();
    });

    // Site permission is granted, OS blocks geolocation -> OS_OR_SYSTEM_DENIED (not geoState='denied')
    h.setGetPosition((_, err) => err({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
    await act(async () => {
      await h.captured.handleRequestLocationPermission();
    });
    assert.equal(h.captured.geoState, 'granted');
    assert.equal(h.captured.geoIssue, 'OS_OR_SYSTEM_DENIED');

    // Timeout after OS fixed -> TIMEOUT, never stuck on blocked
    h.setGetPosition((_, err) => err({ code: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
    await act(async () => {
      await h.captured.handleRequestLocationPermission();
    });
    assert.equal(h.captured.geoState, 'granted');
    assert.equal(h.captured.geoIssue, 'TIMEOUT');

    await act(async () => {
      root.unmount();
    });
  });

  await test('TopBar ignores stale out-of-order checkPermissionState responses', async (h) => {
    const firstQuery = deferred();
    let call = 0;
    h.setPermissionsQuery(() => {
      call++;
      if (call === 1) return firstQuery.promise;
      h.setPermission('granted');
      return Promise.resolve(h.permStatus);
    });
    h.setGetPosition((ok) => ok({ coords: { latitude: 10.7, longitude: 106.6 } }));

    const root = createRoot({ nodeType: 1, tagName: 'DIV', ownerDocument: h.doc, addEventListener() {} });
    await act(async () => {
      root.render(React.createElement(h.TopBar, { currentUser: null, searchQuery: '', onSearchChange() {}, theme: 'light', onToggleTheme() {} }));
      await flush();
    });
    // Window regains focus -> newer checkPermissionState finishes with 'granted'
    await act(async () => {
      h.win.dispatchEvent(new Event('focus'));
      await flush();
    });
    assert.equal(h.captured.geoState, 'granted');

    // Late initial permission query resolves with 'denied' -> MUST be ignored
    await act(async () => {
      firstQuery.resolve({
        state: 'denied',
        addEventListener() {},
        removeEventListener() {},
      });
      await flush();
    });
    assert.equal(h.captured.geoState, 'granted');

    await act(async () => {
      root.unmount();
    });
  });

  await test('TopBar never gets stuck spinning when window focus fires mid-locate', async (h) => {
    h.setPermission('granted');
    const posDeferred = deferred();
    h.setGetPosition((ok, err) => {
      posDeferred.promise.then(ok, err);
    });

    const root = createRoot({ nodeType: 1, tagName: 'DIV', ownerDocument: h.doc, addEventListener() {} });
    await act(async () => {
      root.render(React.createElement(h.TopBar, { currentUser: null, searchQuery: '', onSearchChange() {}, theme: 'light', onToggleTheme() {} }));
      await flush();
    });

    let locatePromise;
    await act(async () => {
      locatePromise = h.captured.handleRequestLocationPermission(true);
      await flush();
    });
    assert.equal(h.captured.isLocating, true);

    // User switches window and comes back while GPS is still pending
    await act(async () => {
      h.win.dispatchEvent(new Event('focus'));
      await flush();
    });

    await act(async () => {
      posDeferred.reject({ code: 2, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
      await locatePromise;
    });
    assert.equal(h.captured.isLocating, false);
    assert.equal(h.captured.geoIssue, 'POSITION_UNAVAILABLE');

    await act(async () => {
      root.unmount();
    });
  });

  await test('fake placeholder names are stripped and desktop granted fallback resolves real place name', async (h) => {
    h.storage.setItem(
      'smarttask_user_coords_v1',
      JSON.stringify({ latitude: 10.88, longitude: 106.79, areaName: 'Vị trí của bạn', updatedAt: Date.now() })
    );
    h.storage.setItem('smarttask_current_user', JSON.stringify({ token: 'jwt-test', email: 'u@example.com' }));
    assert.equal(h.locationService.getCachedCoords().areaName, undefined);
    assert.equal(h.locationService.isCoordsFresh(h.locationService.getCachedCoords()), false);

    h.setPermission('granted');
    h.setGetPosition((_, err) => err({ code: 2, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
    h.setApiGet(async (url) => {
      if (url === '/locations/network-locate') {
        return {
          data: {
            latitude: 10.8801,
            longitude: 106.7902,
            areaName: 'Phường Đông Hòa, TP. Dĩ An',
            fullAddress: 'Phường Đông Hòa, Thành phố Dĩ An',
          },
        };
      }
      return { data: {} };
    });

    const coords = await h.locationService.requestCurrentPosition(true);
    assert.equal(coords.areaName, 'Phường Đông Hòa, TP. Dĩ An');

    // Hydrating preferences from another device (e.g. Android) syncs real area name,
    // and clearCachedCoords wipes coordinates on logout so accounts never leak location.
    h.locationService.hydrateFromPreferences({
      currentLatitude: 10.7769,
      currentLongitude: 106.7009,
      currentAreaName: 'Phường Sài Gòn, Thành phố Hồ Chí Minh',
    });
    assert.equal(h.locationService.getCachedCoords().areaName, 'Phường Sài Gòn, Thành phố Hồ Chí Minh');
    h.locationService.clearCachedCoords();
    assert.equal(h.locationService.getCachedCoords(), null);
  });

  console.log('location service checks:', { passed, failed });
  process.exitCode = failed ? 1 : 0;
})();
