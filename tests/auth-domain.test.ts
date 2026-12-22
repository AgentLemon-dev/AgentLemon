import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authDomainFor } from '../src/lib/firebaseApp'

test('agentlemon.dev signs in on its own domain; every other host keeps the configured one', () => {
  const configured = 'agentlemon.web.app'
  assert.equal(authDomainFor('agentlemon.dev', configured), 'agentlemon.dev')
  assert.equal(authDomainFor('agentlemon.web.app', configured), configured)
  assert.equal(authDomainFor('localhost', configured), configured)
  assert.equal(
    authDomainFor('agentlemon.dev.evil.test', configured),
    configured,
  )
  assert.equal(authDomainFor(undefined, configured), configured)
})
