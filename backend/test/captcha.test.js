const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCaptcha, consume } = require('../src/middleware/captcha');

test('issued code is accepted once and rejected on replay', async () => {
  const cap = await createCaptcha();
  assert.match(cap.svg, /^<svg/);
  assert.equal(await consume({ captchaId: cap.id, captchaText: cap.text.toLowerCase() }), true);
  assert.equal(await consume({ captchaId: cap.id, captchaText: cap.text }), false);
});

test('wrong code and missing fields are rejected', async () => {
  const cap = await createCaptcha();
  assert.equal(await consume({ captchaId: cap.id, captchaText: 'zzzz' }), false);
  assert.equal(await consume({ captchaId: 'not-an-id', captchaText: cap.text }), false);
  assert.equal(await consume({}), false);
  // Zużyty przy złej odpowiedzi – poprawny tekst już nie przechodzi.
  assert.equal(await consume({ captchaId: cap.id, captchaText: cap.text }), false);
});
