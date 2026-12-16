import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limparTexto } from '../js/services/erros.js';

test('registo de erros tira dados pessoais', () => {
  const t = limparTexto('FirebaseError: Missing permissions at artifacts/gestao-gn-app/users/Xy12AbCdEfGhIjKlMnOpQr/notifications for ana.silva@gmail.com "Compras do Pingo Doce" https://x.com/a?token=123 valor 123456');
  assert.ok(!t.includes('ana.silva'));
  assert.ok(!t.includes('Xy12AbCdEfGhIjKlMnOpQr'));
  assert.ok(!t.includes('Pingo'));
  assert.ok(!t.includes('token'));
  assert.ok(!t.includes('123456'));
  assert.match(t, /Missing permissions/);
});
