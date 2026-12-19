const test = require('node:test');
const assert = require('node:assert/strict');
const { sendSensitive } = require('../src/commands/overlay');

test('lo delicado va por DM cuando la persona los tiene abiertos', async () => {
  const sent = [];
  const interaction = { user: { send: async (c) => sent.push(c) } };
  assert.equal(await sendSensitive(interaction, 'enlace'), true);
  assert.deepEqual(sent, ['enlace']);
});

test('si el DM falla, avisa para caer a la respuesta privada', async () => {
  const interaction = { user: { send: async () => { throw new Error('DM cerrado'); } } };
  assert.equal(await sendSensitive(interaction, 'enlace'), false);
});
