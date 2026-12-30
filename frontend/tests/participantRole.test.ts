import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isOnStage, participantRole } from '../src/lib/participantRole.ts';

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

test('isOnStage is true for the host and a publishing guest and false for a viewer', () => {
  // catches: viewers not seeing a guest's camera/screen, or viewers shown on stage
  assert.equal(isOnStage(person(true), '7'), true);
  assert.equal(isOnStage(person(false), '7'), true);
  assert.equal(isOnStage(person(true), '1'), true);
  assert.equal(isOnStage(person(false), '1'), false);
  // the room list, which names the host, has not loaded yet
  assert.equal(isOnStage(person(true), undefined), true);
  assert.equal(isOnStage(person(), undefined), false);
});
