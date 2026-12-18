// Run with node from frontend/. No browser, live endpoints, real users or credentials.
// Per-tab module instances, shared fake localStorage, distinct fake sessionStorage.
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const local = require('node:module').createRequire(path.resolve('package.json'));
const ts = local('typescript');
const React = local('react');
const { createRoot } = local('react-dom/client');
const { act } = React;

global.IS_REACT_ACT_ENVIRONMENT = true;
const makeWindow = () =>
  Object.assign(new EventTarget(), {
    HTMLIFrameElement: class {},
    setTimeout,
    clearTimeout,
    cancelAnimationFrame() {},
  });
global.window = makeWindow();

const read = (file) => fs.readFileSync(path.join('src', file), 'utf8').replaceAll('\r\n', '\n');
const makeStorage = () => {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
};
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
const account = (which, session, rev, fullName) => ({
  email: `${which}@example.invalid`,
  token: `mock-${session}-${rev}`,
  fullName,
  roles: ['ROLE_USER'],
});
const a0 = account('a', 'original', 1, 'old');
const aRotated = account('a', 'original', 2, 'refreshed');
const aNew = account('a', 'next', 1, 'fresh login');
const bNew = account('b', 'other', 1, 'different user');
const cached = new Map();

function compile(file, src) {
  if (!cached.has(src)) {
    cached.set(
      src,
      ts.transpileModule(src, {
        fileName: file,
        compilerOptions: {
          esModuleInterop: true,
          target: ts.ScriptTarget.ES2020,
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.CommonJS,
        },
      }).outputText
    );
  }
  return cached.get(src);
}

function createTab(shared) {
  const session = makeStorage();
  const win = makeWindow();
  const modules = {};
  const writes = [];
  const calls = [];
  const note = (id) => ({
    id,
    workspaceId: 1,
    title: `test ${id}`,
    contentHtml: '<p>static</p>',
    isLocked: false,
  });
  const t = { writes, calls, window: win, mountedVersion: 0 };

  function load(file, src = read(file)) {
    const mod = {};
    const req = (name) => {
      if (name === 'axios' || name.startsWith('react')) return local(name);
      if (name === 'lucide-react') return new Proxy({}, { get: () => () => null });
      if (name === '../utils/inputSecurity') return modules.inputSecurity;
      if (name === './api' || name === '../services/api') return modules.api;
      if (name.startsWith('../services/') && modules[name.split('/').pop()]) {
        return modules[name.split('/').pop()];
      }
      return {
        useLanguage: () => ({ t: (k) => k, isEnglish: false }),
        isEnglishActive: () => false,
        localizeNotificationText: (item) => ({ title: item.title, message: item.message }),
        localizeBuiltInCategory: (s) => s,
        localizeBuiltInWorkspace: (s) => s,
        realtimeService: { subscribe: () => () => {} },
        useModalAnimation: (open) => ({ shouldRender: open }),
        formatApiErrorMessage: (_, s) => s,
        browserNotificationService: { getPermission: () => 'default', dispatchNewBackendNotifications() {} },
        sanitizeRealAreaName: (s) => (typeof s === 'string' ? s.trim() : ''),
        formatCoordinatesLabel: (lat, lng) => `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        locationService: {
          getCachedCoords() {},
          isCoordsFresh: () => false,
          checkPermissionState: async () => 'prompt',
          subscribePermissionChange: () => () => {},
          requestCurrentPosition: async () => ({ latitude: 0, longitude: 0, updatedAt: Date.now() }),
        },
        getStoredTimezone: () => 'UTC',
        getTimezoneOption: () => ({ iana: 'UTC' }),
        matchesSearch: () => true,
      };
    };
    new Function(
      'exports',
      'require',
      'window',
      'localStorage',
      'sessionStorage',
      'CustomEvent',
      'capture',
      compile(file, src)
    )(
      mod,
      req,
      win,
      shared,
      session,
      class extends Event {
        constructor(name, init) {
          super(name);
          this.detail = init.detail;
        }
      },
      (x) => {
        t.view = x;
      }
    );
    return mod;
  }

  modules.inputSecurity = load('utils/inputSecurity.ts');
  for (const name of ['api', 'authService', 'notificationService', 'noteService']) {
    modules[name] = load(`services/${name}.ts`);
  }
  t.auth = modules.authService.authService;
  t.ver = modules.api.getSessionVersion;
  modules.api.default.defaults.adapter = async (config) => {
    const url = config.url;
    calls.push(url);
    if (config.method === 'delete' || config.method === 'put') {
      writes.push({
        url,
        forB: config.headers.get('Authorization') === `Bearer ${bNew.token}`,
        forNext: config.headers.get('Authorization') === `Bearer ${aNew.token}`,
      });
    }
    let data;
    if (url === '/auth/login') data = t.loginResponse;
    else if (url === '/auth/me' || url === '/auth/profile') data = await t.profile;
    else if (url === '/notes') data = [note(1), note(2)];
    else if (url === '/notes/1') data = { ...note(1), ...JSON.parse(config.data) };
    else if (url === '/notifications') data = [{ id: 7, isRead: false, title: 'test' }];
    else if (url === '/notifications/unread-count') data = { unreadCount: await (t.unread ?? 1) };
    else if (url === '/notifications/7/read') data = await t.mark;
    else if (url === '/notifications/clear-all' || url === '/notifications/read-all') data = { success: true };
    else throw new Error(`unscripted mock URL ${url}`);
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };

  t.login = async (user, remember = true) => {
    t.loginResponse = user;
    await t.auth.login({ email: user.email, password: 'placeholder' }, remember);
    t.mountedVersion = t.ver();
  };

  const app = read('App.tsx');
  const source = app.slice(
    app.indexOf('const handleStorage = (event:'),
    app.indexOf("window.addEventListener('storage', handleStorage)")
  );
  assert(source.includes('const handleStorage'));
  const handler = compile('storage.ts', source);
  t.storageEvent = (previous, mountedVersion = t.mountedVersion) => {
    let reset = false;
    const fn = new Function(
      'authService',
      'currentUser',
      'sessionVersion',
      'getSessionVersion',
      'resetView',
      'setCurrentUser',
      `${handler}\nreturn handleStorage;`
    )(t.auth, previous, mountedVersion, t.ver, () => {
      reset = true;
    }, () => {});
    fn({ key: 'smarttask_current_user' });
    return reset;
  };

  t.mount = async (kind) => {
    const isNotes = kind === 'NotesView';
    const isTopBar = kind === 'TopBar';
    const file = `components/${kind}.tsx`;
    const src = read(file);
    const marker = isNotes
      ? '  return (\n    <div className={`notes-workspace'
      : isTopBar
        ? '  return (\n    <header className="top-bar'
        : '  return (\n    <div\n      className={`notif-panel';
    const i = src.indexOf(marker);
    assert(i > 0, `component capture point: ${kind}`);
    const keys = isNotes
      ? 'scheduleAutoSave,flushSave,handleSelectNote,selectedId,saveState'
      : isTopBar
        ? 'unreadCount'
        : 'handleClearAll,handleMarkAllRead,handleItemClick,notifications';
    const Component = load(file, `${src.slice(0, i)}capture({${keys}});return null;}`).default;
    const root = createRoot({
      nodeType: 1,
      tagName: 'DIV',
      ownerDocument: { nodeType: 9, addEventListener() {} },
      addEventListener() {},
    });
    t.rerender = async () =>
      act(async () => {
        const user = t.auth.getCurrentUser();
        const props = isNotes
          ? { workspaceId: 1 }
          : isTopBar
            ? {
                currentUser: user,
                sessionVersion: t.mountedVersion,
                searchQuery: '',
                onSearchChange() {},
                theme: 'light',
                onToggleTheme() {},
              }
            : { isOpen: true, onClose() {}, sessionVersion: t.mountedVersion, sessionToken: user?.token };
        root.render(React.createElement(Component, props));
      });
    t.close = async () =>
      act(async () => {
        root.unmount();
      });
    await t.rerender();
  };

  return t;
}

let pass = 0;
let fail = 0;
async function check(name, fn) {
  const shared = makeStorage();
  const a = createTab(shared);
  const b = createTab(shared);
  try {
    await fn(a, b);
    pass++;
    console.log('PASS', name);
  } catch (e) {
    fail++;
    console.log('FAIL', name, e.message, e.stack.split('\n').slice(1, 3).join(' '));
  } finally {
    if (a.close) await a.close();
  }
}

(async () => {
  await check('rotation keeps note editor writable and switchable', async (a, b) => {
    await a.login(a0);
    const v = a.ver();
    await a.mount('NotesView');
    assert.equal(a.view.selectedId, 1);
    await act(async () => {
      a.view.scheduleAutoSave({ title: 'draft' });
    });
    b.profile = aRotated;
    await b.auth.getProfile();
    assert.equal(a.storageEvent(a0), false);
    assert.equal(a.ver(), v);
    await act(async () => {
      await a.view.handleSelectNote(2);
    });
    assert.equal(a.view.selectedId, 2);
    assert.deepEqual(
      a.writes.map((x) => x.url),
      ['/notes/1']
    );
  });

  await check('rotation keeps in-flight notification read, no duplicate list', async (a, b) => {
    await a.login(a0);
    await a.mount('NotificationDropdown');
    const d = deferred();
    a.mark = d.promise;
    await act(async () => {
      a.view.handleItemClick(a.view.notifications[0]);
    });
    b.profile = aRotated;
    await b.auth.getProfile();
    a.storageEvent(a0);
    await a.rerender();
    await act(async () => {
      d.resolve({ success: true });
    });
    assert.equal(a.view.notifications[0].isRead, true);
    assert.equal(a.calls.filter((x) => x === '/notifications').length, 1);
  });

  await check('same-tab logout then login even with reused token invalidates delayed profile', async (a) => {
    await a.login(a0);
    const v = a.ver();
    const d = deferred();
    a.profile = d.promise;
    const response = a.auth.getProfile().then(
      () => false,
      (e) => e.code === 'ERR_CANCELED'
    );
    a.auth.logout();
    await a.login(a0);
    d.resolve(aRotated);
    assert.equal(await response, true);
    assert.notEqual(a.ver(), v);
  });

  await check('cross-tab relogin with same token and email invalidates old session', async (a, b) => {
    await a.login(a0, false);
    const v = a.ver();
    const d = deferred();
    a.profile = d.promise;
    const response = a.auth.getProfile().then(
      () => false,
      (e) => e.code === 'ERR_CANCELED'
    );
    await b.login({ ...a0, fullName: 'relogged' }, true);
    assert.equal(a.storageEvent(a0), true);
    d.resolve(aRotated);
    assert.equal(await response, true);
    assert.notEqual(a.ver(), v);
  });

  for (const next of [bNew, aNew]) {
    await check(
      `delayed old profile cannot replace ${next === aNew ? 'same-email new session' : 'different user'}`,
      async (a, b) => {
        await a.login(a0, false);
        assert.equal(b.auth.getCurrentUser(), null);
        const v = a.ver();
        const d = deferred();
        a.profile = d.promise;
        const response = a.auth.getProfile().then(
          () => false,
          (e) => e.code === 'ERR_CANCELED'
        );
        await b.login(next, true);
        const reset = a.storageEvent(a0);
        const changed = v !== a.ver();
        d.resolve(aRotated);
        const cancelled = await response;
        assert.equal(changed, true);
        assert.equal(reset, true);
        assert.equal(b.auth.getCurrentUser().token, next.token);
        assert.equal(cancelled, true);
      }
    );
  }

  for (const sameToken of [false, true]) {
    await check(
      `cross-tab profile edit survives an older profile GET (sameToken=${sameToken})`,
      async (a, b) => {
        await a.login(a0);
        const d = deferred();
        a.profile = d.promise;
        const old = a.auth.getProfile().catch((e) => {
          if (e.code !== 'ERR_CANCELED') throw e;
        });
        b.profile = { ...(sameToken ? a0 : aRotated), fullName: 'edited' };
        await b.auth.updateProfile({ fullName: 'edited' });
        assert.equal(a.storageEvent(a0), false);
        assert.equal(a.auth.getCurrentUser().fullName, 'edited');
        d.resolve(a0);
        await old;
        assert.equal(b.auth.getCurrentUser().fullName, 'edited');
        assert.equal('_clientLoginId' in b.auth.getCurrentUser(), false);
        assert.equal('_profileWriteId' in b.auth.getCurrentUser(), false);
      }
    );
  }

  for (const next of [bNew, aNew]) {
    await check(`draft cannot cross ${next === aNew ? 'same-email new session' : 'account change'}`, async (a, b) => {
      await a.login(a0, false);
      await a.mount('NotesView');
      await act(async () => {
        a.view.scheduleAutoSave({ title: 'pending' });
      });
      await b.login(next, true);
      const reset = a.storageEvent(a0);
      assert.equal(reset, true);
      await a.close();
      a.close = null;
      assert.equal(a.writes.length, 0);
    });
  }

  for (const action of ['handleMarkAllRead', 'handleClearAll']) {
    await check(
      `old dropdown must not send ${action} as a different account before the storage event`,
      async (a, b) => {
        await a.login(a0, false);
        await a.mount('NotificationDropdown');
        assert.equal(a.view.notifications.length, 1);
        const v = a.ver();
        await b.login(bNew, true);
        assert.notEqual(a.ver(), v);
        await act(async () => {
          await a.view[action]();
        });
        assert.equal(a.writes.length, 0);
      }
    );
  }

  await check('old TopBar must not update badge after cross-tab session change before remount', async (a, b) => {
    const d = deferred();
    a.unread = d.promise;
    await a.login(a0, false);
    await a.mount('TopBar');
    assert.equal(a.view.unreadCount, 0);
    await b.login(bNew, true);
    await act(async () => {
      d.resolve(9);
    });
    assert.equal(a.view.unreadCount, 0);
  });

  await check('old dropdown does nothing with no active token', async (a) => {
    await a.login(a0);
    await a.mount('NotificationDropdown');
    a.auth.clearLocalSession();
    await act(async () => {
      await a.view.handleClearAll();
    });
    assert.equal(a.writes.length, 0);
  });

  console.log('web session races:', { pass, fail });
  process.exitCode = fail ? 1 : 0;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
