import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flagForEntities } from './parsers/sms.js'

test('flagForEntities prioritizes otp over money over link over plain', () => {
  assert.equal(flagForEntities([{ type: 'otp' }, { type: 'amount' }, { type: 'url' }]), 'otp')
  assert.equal(flagForEntities([{ type: 'amount' }, { type: 'url' }]), 'money')
  assert.equal(flagForEntities([{ type: 'url' }]), 'link')
  assert.equal(flagForEntities([]), 'plain')
})
