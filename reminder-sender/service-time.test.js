const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nextServiceWeek } = require('./service-time');
test('weekly services preserve 5 AM and 6 PM Eastern across both DST changes', () => {
  assert.equal(nextServiceWeek(new Date('2027-03-07T10:00:00Z')).toISOString(), '2027-03-14T09:00:00.000Z');
  assert.equal(nextServiceWeek(new Date('2027-10-31T22:00:00Z')).toISOString(), '2027-11-07T23:00:00.000Z');
});
