// Run from frontend/: node tests/i18n.cjs. No network or live account required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const local = createRequire(path.resolve('package.json'));
const ts = local('typescript');
const { test } = require('node:test');

function harness(seed = {}) {
  const data = new Map(Object.entries(seed));
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const document = { documentElement: {}, title: '' };
  let state;
  const React = {
    createContext: value => ({ value, Provider: 'LanguageProvider' }),
    useContext: context => context.value,
    useState: initial => [state ??= initial(), next => state = next],
    useEffect: effect => effect(),
    useCallback: fn => fn,
    useMemo: factory => factory(),
  };
  const cache = new Map();
  function load(file) {
    const full = path.resolve('src', file);
    if (cache.has(full)) return cache.get(full);
    const module = { exports: {} };
    cache.set(full, module.exports);
    const src = fs.readFileSync(full, 'utf8');
    const { outputText } = ts.transpileModule(src, {
      fileName: full,
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
    });
    const requireFixture = name => {
      if (name === 'react') return React;
      if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }) };
      assert.ok(name.startsWith('.'), `Unexpected import ${name}`);
      const p = path.resolve(path.dirname(full), name);
      return load(path.relative(path.resolve('src'), `${p}.ts`));
    };
    new Function('require', 'module', 'exports', 'localStorage', 'document', outputText)(
      requireFixture, module, module.exports, storage, document,
    );
    return module.exports;
  }
  return { load, storage, document };
}

test('language aliases, settings restore and switch both ways update labels and document metadata', () => {
  const { load, storage, document } = harness({ smarttask_settings_full: '{"language":"en_GB"}' });
  const { languageLabelToCode, isEnglishActive } = load('i18n/locale.ts');
  const { LanguageProvider } = load('i18n/LanguageContext.tsx');
  const render = () => LanguageProvider({ children: null }).props.value;
  for (const alias of ['en', 'en-US', 'EN_gb', ' English  ']) assert.equal(languageLabelToCode(alias), 'en');
  for (const alias of ['vi-VN', 'Tiếng Việt', 'engine', undefined]) assert.equal(languageLabelToCode(alias), 'vi');
  assert.equal(render().t('nav.calendar'), 'My Calendar');
  assert.equal(document.documentElement.lang, 'en');
  assert.match(document.title, /Automatic Scheduling/);
  render().setLanguage('Tiếng Việt');
  assert.equal(render().t('nav.calendar'), 'Lịch của tôi');
  assert.equal(isEnglishActive(), false);
  render().setLanguage('en-us');
  assert.equal(document.documentElement.lang, 'vi'); // effect runs on the next render
  assert.equal(render().t('nav.calendar'), 'My Calendar');
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(storage.getItem('smarttask_language'), 'English');
  assert.equal(isEnglishActive(), true);
});

test('Web dictionary keys match exactly and no English entry is blank', () => {
  const file = fs.readFileSync('src/i18n/LanguageContext.tsx', 'utf8');
  const ast = ts.createSourceFile('LanguageContext.tsx', file, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const dicts = new Map();
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ['VI_DICT', 'EN_DICT'].includes(node.name.getText(ast))) {
      assert.ok(ts.isObjectLiteralExpression(node.initializer));
      const keys = node.initializer.properties.map(prop => {
        assert.ok(ts.isPropertyAssignment(prop) && ts.isStringLiteral(prop.name));
        assert.ok(ts.isStringLiteral(prop.initializer) && prop.initializer.text.trim(), `Missing ${prop.name.text}`);
        return prop.name.text;
      });
      assert.equal(keys.length, new Set(keys).size);
      dicts.set(node.name.getText(ast), keys.sort());
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(dicts.get('VI_DICT').length > 200);
  assert.deepEqual(dicts.get('VI_DICT'), dicts.get('EN_DICT'));
});

test('localized error messages preserve known feedback and fall back to English by status', () => {
  const { load } = harness({ smarttask_language: 'English' });
  const { formatApiErrorMessage } = load('utils/apiErrorHandler.ts');
  const { persistActiveLanguage } = load('i18n/locale.ts');
  const login = { response: { status: 401, data: { message: 'Email hoặc mật khẩu không chính xác.' } } };
  assert.equal(formatApiErrorMessage(login), 'Incorrect email or password.');
  assert.equal(formatApiErrorMessage({ response: { status: 413, data: 'Tệp quá lớn.' } }), 'The file exceeds the 50 MB upload limit.');
  assert.match(formatApiErrorMessage({ code: 'ERR_NETWORK' }), /internet connection/);
  assert.equal(formatApiErrorMessage('Lỗi không xác định.', 'Could not save.'), 'Could not save.');
  persistActiveLanguage('vi');
  assert.equal(formatApiErrorMessage(login), login.response.data.message);
});

test('notifications translate recognized system copy but preserve names, messages and custom content', () => {
  const { localizeNotificationText } = harness().load('i18n/notificationText.ts');
  const task = 'Nộp báo cáo tại Thủ Đức';
  const item = { type: 'alert', title: `Quá hạn: ${task}`, message: 'Đã trễ 1 giờ (hạn lúc 10:30 ngày 18/12). Hãy xử lý hoặc cập nhật lại lịch.' };
  assert.deepEqual(localizeNotificationText(item, true), {
    title: `Overdue: ${task}`,
    message: 'Overdue by 1 hour (due at 10:30 on 18/12). Complete the task or update its schedule.',
  });
  assert.deepEqual(localizeNotificationText(item, false), { title: item.title, message: item.message });
  const invitation = { type: 'schedule_invite', title: `Lời mời tham gia lịch trình: ${task}`,
    message: `Nguyễn An mời bạn tham gia lịch trình "${task}" với quyền Chỉ xem — Lời nhắn: "Thử dùng tài liệu mới nhé"` };
  assert.deepEqual(localizeNotificationText(invitation, true), { title: `Schedule invitation: ${task}`,
    message: `Nguyễn An invited you to join “${task}” with view-only access. — Message: “Thử dùng tài liệu mới nhé”` });
  const custom = { type: 'alert', title: `Quá hạn: ${task}`, message: 'Thông báo do quản trị viên tự viết.' };
  assert.deepEqual(localizeNotificationText(custom, true), { title: custom.title, message: custom.message });
  const privateNotice = { type: 'reminder', title: 'Sắp diễn ra: Lịch trình riêng tư', message: '"Lịch trình riêng tư" sẽ bắt đầu lúc 11:00 (còn 2 phút).' };
  assert.deepEqual(localizeNotificationText(privateNotice, true), { title: 'Starting soon: Private schedule', message: '“Private schedule” starts at 11:00 (in 2 minutes).' });
});

test('built-in display labels translate in English while custom user names stay intact', () => {
  const { localizeBuiltInCategory, localizeBuiltInWorkspace, localizeRoleLabel, persistActiveLanguage } = harness().load('i18n/locale.ts');
  const { localizeAdminLogDescription } = harness().load('i18n/adminLogText.ts');
  const { localizeProductivityFeedback, localizeProductivityStrengths, localizeProductivityTips } = harness().load('i18n/productivityText.ts');
  const locElig = harness().load('utils/locationEligibility.ts');
  assert.equal(localizeBuiltInCategory('Học tập', true), 'Study');
  assert.equal(localizeBuiltInCategory('Công việc', true), 'Work');
  assert.equal(localizeBuiltInCategory('Lịch trình', true), 'Schedule');
  assert.equal(localizeBuiltInCategory('Dự án riêng', true), 'Dự án riêng');
  assert.equal(localizeBuiltInCategory('Học tập', false), 'Học tập');
  assert.equal(localizeBuiltInWorkspace('Không gian cá nhân', true), 'Personal Workspace');
  assert.equal(localizeBuiltInWorkspace('Nhóm KLTN', true), 'Nhóm KLTN');
  assert.equal(localizeRoleLabel('Quản trị viên', true, 'Quản trị viên', 'Administrator'), 'Administrator');
  assert.equal(localizeRoleLabel('Người dùng', true, 'Người dùng', 'User'), 'User');
  assert.equal(localizeAdminLogDescription('Tạo mới công việc / khối thời gian', true), 'Created a task or time block');
  assert.equal(localizeAdminLogDescription('Thu hồi 2 phiên đăng nhập của tài khoản a@b.c', true), 'Revoked 2 sign-in sessions for a@b.c');
  assert.match(localizeProductivityFeedback('Bạn đang duy trì nhịp độ làm việc ổn định với điểm năng suất 90/100, kiểm soát tốt thời gian tập trung và tiến độ công việc.', true), /90\/100 productivity score/);
  assert.equal(localizeProductivityStrengths('Chủ động hoàn thành các mục tiêu đã lên lịch trong ngày.', true), 'Proactively completed scheduled goals for the day.');
  assert.match(localizeProductivityTips('Rà soát và dời lịch hoặc xử lý gọn 1 công việc quá hạn để tránh dồn việc.', true), /1 overdue task/);
  persistActiveLanguage('en');
  assert.equal(locElig.evaluateLocationEligibility('Đi uống cà phê', '', '', false, true).activityLabel, 'Coffee');
  assert.equal(locElig.evaluateLocationEligibility('Đi uống cà phê', '', '', false, false).activityLabel, 'Cà phê');
});

test('frontend components contain no unguarded Vietnamese JSX text or UI attributes', () => {
  const marked = /[àáâãèéêìíòóôõùúýăđơưạ-ỹ]/iu;
  const uiAttrs = /^(?:aria-label|aria-description|title|alt|label|caption|placeholder|emptyMessage|hint|description|text|tooltip)$/i;
  const allowedAutonyms = new Set(['Tiếng Việt']);
  const hits = [];

  function isGuarded(node, ast) {
    for (let child = node, p = node.parent; p; child = p, p = p.parent) {
      if (ts.isConditionalExpression(p) && p.condition !== child && /\b(isEn|isEnglish|english|isEnglishActive|lang|language)\b/i.test(p.condition.getText(ast))) {
        return true;
      }
      if (ts.isCallExpression(p)) {
        const callee = p.expression.getText(ast);
        if (/^(?:tr|t|translate|translateLabel|localize|localizeError|formatApiErrorMessage|localeText|localized|pickLabel)$/.test(callee)) {
          return true;
        }
      }
    }
    return false;
  }

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!/\.[tj]sx?$/.test(full) || path.basename(dir) === 'i18n') continue;
      const ast = ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true);
      function visit(n) {
        if (ts.isJsxText(n) && marked.test(n.text) && !allowedAutonyms.has(n.text.trim()) && !isGuarded(n, ast)) {
          const line = ast.getLineAndCharacterOfPosition(n.getStart(ast)).line + 1;
          hits.push(`${path.relative('src', full)}:${line} JSX ${n.text.trim()}`);
        } else if (ts.isJsxAttribute(n) && uiAttrs.test(n.name.getText(ast)) && n.initializer && ts.isStringLiteral(n.initializer) && marked.test(n.initializer.text)) {
          const line = ast.getLineAndCharacterOfPosition(n.getStart(ast)).line + 1;
          hits.push(`${path.relative('src', full)}:${line} ATTR ${n.name.getText(ast)}`);
        }
        ts.forEachChild(n, visit);
      }
      visit(ast);
    }
  }
  walk('src');
  assert.deepEqual(hits, []);
});
