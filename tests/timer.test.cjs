const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const modulePromise = import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(__dirname, '../public/timer.js'))).toString('base64'));
test('pause, resume, repeated start and reset preserve correct elapsed time', async () => {
  const { StudyTimer, formatTime } = await modulePromise;
  let time = 0; const timer = new StudyTimer(() => time);
  timer.start(); time = 2500; timer.start(); assert.equal(timer.seconds(), 2);
  timer.pause(); time = 10000; assert.equal(timer.seconds(), 2);
  timer.start(); time = 11500; timer.pause(); assert.equal(timer.seconds(), 4);
  timer.clear(); assert.equal(timer.seconds(), 0); assert.equal(timer.running, false);
  timer.start(); time = 12500; assert.equal(timer.seconds(), 1);
  assert.equal(formatTime(3661), '01:01:01');
});
