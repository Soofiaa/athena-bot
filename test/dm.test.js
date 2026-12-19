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

const { activationGuide } = require('../src/commands/overlay');

test('la guía de activación trae enlace, OBS y comandos', () => {
  const guide = activationGuide('moonlightbae#11135', 'https://ejemplo/overlay/secreto');
  assert.match(guide, /https:\/\/ejemplo\/overlay\/secreto/);
  assert.match(guide, /472/);
  assert.match(guide, /Navegador/);
  assert.match(guide, /\/overlay registrar/);
  assert.match(guide, /\/overlay revocar/);
});
