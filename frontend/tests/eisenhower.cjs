// Run with node from frontend/: node tests/eisenhower.cjs
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const local = require('node:module').createRequire(path.resolve('package.json'));
const ts = local('typescript');

let englishMode = false;
const srcPath = path.resolve('src/utils/eisenhowerClassifier.ts');
const compiled = ts.transpileModule(fs.readFileSync(srcPath, 'utf8'), {
  fileName: srcPath,
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
}).outputText;

const mod = { exports: {} };
const fn = vm.runInNewContext(
  `(function(exports, require, module) {\n${compiled}\n})`,
  { Date, Math, RegExp, String, Number, Array, Boolean }
);
fn(
  mod.exports,
  (id) => {
    if (id.includes('locale')) {
      return { isEnglishActive: () => englishMode };
    }
    throw new Error(`Unexpected require: ${id}`);
  },
  mod
);

const { classifyEisenhower, detectHabitRecurrence } = mod.exports;

const now = new Date(2026, 11, 18, 9, 0, 0).getTime();
const today = '2026-12-18';
const tomorrow = '2026-12-19';
const nextWeek = '2026-12-26';

const cases = [
  ['Q1 urgent important report today', { title: 'Nộp báo cáo đồ án gấp', categoryType: 'WORK', priority: 'MEDIUM', date: today, startTime: '19:00', nowMs: now }, 'DO_FIRST'],
  ['Q1 fix bug anytime', { title: 'Fix bug đăng nhập', categoryType: 'WORK', priority: 'MEDIUM', date: tomorrow, startTime: '10:00', nowMs: now }, 'DO_FIRST'],
  ['Q1 high priority within 6h', { title: 'Hoàn thiện module thống kê', categoryType: 'WORK', priority: 'HIGH', date: today, startTime: '12:00', nowMs: now }, 'DO_FIRST'],
  ['Q2 English study today', { title: 'Học tiếng Anh', categoryType: 'STUDY', priority: 'MEDIUM', date: today, startTime: '19:00', nowMs: now }, 'SCHEDULE'],
  ['Q2 reading book tonight', { title: 'Đọc sách', categoryType: 'STUDY', priority: 'MEDIUM', date: today, startTime: '13:00', nowMs: now }, 'SCHEDULE'],
  ['Q2 recurring gym', { title: 'Tập gym', categoryType: 'HEALTH', priority: 'MEDIUM', date: today, startTime: '11:00', isRecurring: true, nowMs: now }, 'SCHEDULE'],
  ['Q2 high priority tomorrow', { title: 'Hoàn thiện giao diện cài đặt', categoryType: 'WORK', priority: 'HIGH', date: tomorrow, startTime: '10:00', nowMs: now }, 'SCHEDULE'],
  ['Q3 send confirmation email today', { title: 'Gửi mail xác nhận lịch họp', categoryType: 'WORK', priority: 'MEDIUM', date: today, startTime: '15:00', nowMs: now }, 'DELEGATE'],
  ['Q3 receive parcel today', { title: 'Nhận hàng Shopee', categoryType: 'WORK', priority: 'MEDIUM', date: today, startTime: '14:00', nowMs: now }, 'DELEGATE'],
  ['Q3 supermarket today (not exam thi)', { title: 'Đi siêu thị mua rau', categoryType: 'WORK', priority: 'MEDIUM', date: today, startTime: '17:00', nowMs: now }, 'DELEGATE'],
  ['Q4 supermarket next week', { title: 'Đi siêu thị', categoryType: 'WORK', priority: 'MEDIUM', date: nextWeek, startTime: '10:00', nowMs: now }, 'DONT_DO'],
  ['Q4 meetup coffee milk tea today (not urgent gap)', { title: 'Đi gặp bạn uống trà sữa', categoryType: 'WORK', priority: 'MEDIUM', date: today, startTime: '19:00', nowMs: now }, 'DONT_DO'],
  ['Q4 gaming tonight entertainment', { title: 'Chơi game tối nay', categoryType: 'ENTERTAINMENT', priority: 'LOW', date: today, startTime: '20:00', nowMs: now }, 'DONT_DO'],
  ['Q4 low priority cleanup', { title: 'Dọn dẹp bàn làm việc', categoryType: 'WORK', priority: 'LOW', date: today, startTime: '18:00', nowMs: now }, 'DONT_DO'],
];

let passed = 0;
for (const [name, input, expected] of cases) {
  const res = classifyEisenhower(input);
  assert.equal(res.quadrant, expected, `${name}: expected ${expected}, got ${res.quadrant} (${JSON.stringify(res)})`);
  assert.ok(res.reason.includes('Q'), `${name}: missing reason`);
  passed++;
}

englishMode = true;
const enRes = classifyEisenhower(cases[0][1]);
assert.equal(enRes.reason, 'Q1 · Important & urgent');
englishMode = false;
const viRes = classifyEisenhower(cases[0][1]);
assert.equal(viRes.reason, 'Q1 · Quan trọng & gấp');
passed++;

assert.equal(detectHabitRecurrence('Đọc sách mỗi ngày'), 'DAILY');
assert.equal(detectHabitRecurrence('Daily workout'), 'DAILY');
assert.equal(detectHabitRecurrence('Học tiếng Anh ngày làm việc'), 'WEEKDAYS');
assert.equal(detectHabitRecurrence('Bơi lội hàng tuần'), 'WEEKLY');
assert.equal(detectHabitRecurrence('Tổng kết tài chính hàng tháng'), 'MONTHLY');
assert.equal(detectHabitRecurrence('Fix bug đăng nhập'), null);
passed += 6;

console.log('eisenhower & habit checks:', { passed, failed: 0 });
