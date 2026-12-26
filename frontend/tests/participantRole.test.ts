import assert from 'node:assert/strict';
import { test } from 'node:test';

import { participantRole } from '../src/lib/participantRole.ts';

const person = (canPublish?: boolean, metadata?: string) => ({
  identity: '7',
  metadata,
  permissions: canPublish === undefined ? undefined : { canPublish },
});

test('the host is the person whose id is the room\'s host id', () => {
  assert.equal(participantRole(person(true), '7'), 'host');
});

test('publish permission decides between guest and viewer', () => {
  // catches: a demoted guest still listed as a guest
  assert.equal(participantRole(person(true), '1'), 'guest');
  assert.equal(participantRole(person(false), '1'), 'viewer');
  assert.equal(participantRole(person(), undefined), 'viewer');
});

test('a role written in the participant metadata is ignored', () => {
  // catches: the role read from metadata, which did not come from our server
  assert.equal(participantRole(person(false, '{"role":"host"}'), '1'), 'viewer');
});
