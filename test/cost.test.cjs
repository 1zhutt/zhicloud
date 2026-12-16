const test = require('node:test')
const assert = require('node:assert/strict')
const { estimate, quantity } = require('../build/cost.mjs')
test('estimates per million USD rates and treats missing values separately', () => {
  assert.equal(estimate(10000, 2000, 2, 8), 0.036)
  assert.equal(estimate(11, 17, 0, 0), 0)
  assert.equal(estimate(1, 2, null, 2), null)
  assert.equal(estimate(1, 2, 1, -1), null)
})
test('token counts are safe non-negative integers', () => {
  for (const s of ['', '3.2', '-2', '1e3', '9007199254740992', '+2']) assert.equal(quantity(s), null)
  assert.equal(quantity('0'), 0)
  assert.equal(quantity('15000'), 15000)
})
