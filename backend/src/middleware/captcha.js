// Obrazek z biblioteki svg-captcha (MIT). Tekst żyje tylko po stronie serwera,
// jednorazowo, w Redis (wspólny dla replik) albo w pamięci procesu, gdy nie ma REDIS_URL.
const crypto = require('crypto');
const svgCaptcha = require('svg-captcha');
const { getRedisClient } = require('../config/redis');

const TTL_SEC = 5 * 60;
const KEY = (id) => `captcha:${id}`;

const memory = new Map();

const remember = async (id, text) => {
  const value = text.toLowerCase();
  const redis = getRedisClient();
  if (redis) {
    await redis.set(KEY(id), value, { EX: TTL_SEC });
    return;
  }
  memory.set(id, { value, exp: Date.now() + TTL_SEC * 1000 });
};

const take = async (id) => {
  const redis = getRedisClient();
  if (redis) return redis.getDel(KEY(id));
  const row = memory.get(id);
  memory.delete(id);
  if (!row || row.exp < Date.now()) return null;
  return row.value;
};

/** Nowe wyzwanie. `text` zostaje w tym procesie – handler HTTP go nie wysyła. */
const createCaptcha = async () => {
  const captcha = svgCaptcha.create({
    size: 4,
    ignoreChars: '0oO1ilI',
    noise: 2,
    color: false,
    background: '#f1f5f9',
    width: 160,
    height: 52,
    fontSize: 48,
  });
  const id = crypto.randomBytes(16).toString('hex');
  await remember(id, captcha.text);
  return { id, svg: captcha.data, text: captcha.text };
};

exports.createCaptcha = createCaptcha;

exports.issue = async (req, res) => {
  const { id, svg } = await createCaptcha();
  res.json({ id, svg });
};

/**
 * Zużywa kod (także przy pomyłce – obrazka nie da się zgadywać w kółko).
 * Wywoływać dopiero po walidacji pól formularza, żeby literówka w e-mailu nie paliła obrazka.
 */
exports.consume = async (body) => {
  const id = body && body.captchaId;
  const text = body && body.captchaText;
  if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) return false;
  if (typeof text !== 'string' || text.length < 1 || text.length > 16) return false;

  const expected = await take(id);
  if (!expected) return false;
  const given = Buffer.from(text.trim().toLowerCase());
  const want = Buffer.from(expected);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
};
