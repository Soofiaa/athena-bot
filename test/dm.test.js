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

const { lectorGuideParts, sendSensitiveParts } = require('../src/commands/overlay');

test('la guía del lector va en 3 partes bajo el límite de Discord, ES y EN', () => {
  for (const en of [false, true]) {
    const parts = lectorGuideParts(en, 'https://hpprodesk.tail0d9c6c.ts.net/lector/descargar');
    assert.equal(parts.length, 3);
    for (const part of parts) assert.ok(part.length <= 1900, `${en ? 'EN' : 'ES'}: ${part.length}`);
    const all = parts.join('\n');
    assert.match(all, /US\$3/);
    assert.doesNotMatch(all, /¿Es seguro\?\*\* ¿Es seguro\?|Is it safe\?\*\* Is it safe\?/);
  }
  assert.match(lectorGuideParts(false, 'https://x')[0], /barra de tareas/);
  assert.match(lectorGuideParts(false, 'https://x')[1], /último rol que detectó el lector/);
});

test('las partes del DM se mandan en orden', async () => {
  const sent = [];
  const interaction = { user: { send: async (c) => sent.push(c) } };
  assert.equal(await sendSensitiveParts(interaction, ['uno', 'dos', 'tres']), true);
  assert.deepEqual(sent, ['uno', 'dos', 'tres']);
});
