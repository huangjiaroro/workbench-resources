import test from 'node:test';
import assert from 'node:assert/strict';
import { nextOccurrence } from '../resources/extensions/plugins/workbench.schedules/backend/time.mjs';

test('daily, weekly and hourly rules honor timezone and interval phase across missed occurrences', () => {
  assert.equal(
    nextOccurrence({ kind: 'daily', time: '01:00' }, 'Asia/Shanghai', new Date('2026-10-25T16:30:00Z')),
    '2026-10-25T17:00:00.000Z'
  );
  assert.equal(
    nextOccurrence(
      { kind: 'weekly', time: '09:15', days: [1] },
      'Asia/Shanghai',
      new Date('2026-10-25T00:00:00Z')
    ),
    '2026-10-26T01:15:00.000Z'
  );
  assert.equal(
    nextOccurrence(
      { kind: 'interval', hours: 5, minute: 10 },
      'Asia/Shanghai',
      new Date('2026-10-25T00:35:00Z')
    ),
    '2026-10-25T01:10:00.000Z'
  );
  assert.equal(
    nextOccurrence(
      { kind: 'interval', hours: 5, minute: 10 },
      'Asia/Shanghai',
      new Date('2026-10-25T12:35:00Z'),
      '2026-10-25T01:10:00Z'
    ),
    '2026-10-25T16:10:00.000Z'
  );
  assert.equal(
    nextOccurrence({ kind: 'daily', time: '02:30' }, 'America/New_York', new Date('2026-03-08T06:00:00Z')),
    '2026-03-09T06:30:00.000Z'
  );
  assert.equal(
    nextOccurrence(
      { kind: 'daily', time: '01:30' },
      'America/New_York',
      new Date('2026-11-01T05:30:00Z'),
      '2026-11-01T05:30:00Z'
    ),
    '2026-11-02T06:30:00.000Z'
  );
  assert.throws(
    () => nextOccurrence({ kind: 'interval', hours: 0, minute: 0 }, 'Asia/Shanghai', new Date()),
    /频率/
  );
});
