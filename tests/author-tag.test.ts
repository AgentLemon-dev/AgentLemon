import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuthorTag } from '../src/components/ui'

test('author tag shows the handle and no Verified author badge', () => {
  const author = {
    uid: 'person',
    name: 'Display name',
    handle: 'agent-author',
    verified: true,
  }
  const markup = renderToStaticMarkup(createElement(AuthorTag, { author }))
  assert.match(markup, /@agent-author/)
  assert.doesNotMatch(markup, /<svg|Verified author|<a[ >]|github/i)
})
