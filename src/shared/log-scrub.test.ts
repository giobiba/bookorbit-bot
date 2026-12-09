import { describe, expect, it } from 'vitest';

import { emailTag, findLeaks, maskField, scrubLine, scrubText } from './log-scrub.js';

const SECRET = 'test-hash-secret';
const TOKEN = 'MTAwMDAwMDAwMDAwMDAwMDAy.GaBcDe.abcdefghijklmnopqrstuvwxyz0123456789';

describe('emailTag', () => {
  it('gives the same tag for the same address, whatever its case or spacing', () => {
    expect(emailTag('George@Example.com ', SECRET)).toBe(emailTag('george@example.com', SECRET));
    expect(emailTag('george@example.com', SECRET)).toMatch(/^\[email:[0-9a-f]{6}\]$/);
  });

  it('gives different tags for different addresses and different secrets', () => {
    expect(emailTag('a@example.com', SECRET)).not.toBe(emailTag('b@example.com', SECRET));
    expect(emailTag('a@example.com', SECRET)).not.toBe(emailTag('a@example.com', 'other'));
  });
});

describe('maskField', () => {
  it('tags emails by hash and secrets by type only', () => {
    expect(maskField('email', 'a@example.com', SECRET)).toBe(emailTag('a@example.com', SECRET));
    expect(maskField('apiKey', 'bo_whatever', SECRET)).toBe('[apiKey]');
    expect(maskField('linkCode', '123456', SECRET)).toBe('[linkCode]');
  });
});

describe('scrubText', () => {
  it('masks emails, API keys, Discord tokens and known secrets anywhere in the text', () => {
    const text = `no user g.b+x@mail.example.co.uk with key bo_abcdef123456 token ${TOKEN} pw hunter2-long`;
    const out = scrubText(text, { hashSecret: SECRET, knownSecrets: ['hunter2-long'] });
    expect(out).toBe(
      `no user ${emailTag('g.b+x@mail.example.co.uk', SECRET)} with key [apiKey] token [token] pw [token]`,
    );
  });

  it('leaves ordinary text alone', () => {
    const text = '{"msg":"book fetched","bookId":42,"action":"panel:browse"}';
    expect(scrubText(text, { hashSecret: SECRET })).toBe(text);
  });
});

describe('findLeaks', () => {
  it('finds raw emails, API keys and Discord tokens', () => {
    expect(findLeaks(`a@example.com bok_12345678abc ${TOKEN}`, {})).toEqual([
      TOKEN,
      'bok_12345678abc',
      'a@example.com',
    ]);
  });

  it('finds the bot token from the environment by value', () => {
    expect(findLeaks('sent with xyz-secret-token', { DISCORD_BOT_TOKEN: 'xyz-secret-token' })).toEqual([
      'xyz-secret-token',
    ]);
  });

  it('does not flag masked values', () => {
    expect(findLeaks('[email:3f9a1c] [apiKey] [token] [linkCode]', {})).toEqual([]);
  });

  it('finds nothing in text that scrubText has cleaned', () => {
    const dirty = `a@example.com bo_abcdefgh123 ${TOKEN}`;
    expect(findLeaks(scrubText(dirty, { hashSecret: SECRET }), {})).toEqual([]);
  });
});

describe('scrubLine', () => {
  it('masks inside a JSON line and keeps it valid JSON', () => {
    const line = `${JSON.stringify({ msg: 'a\nb@example.com', deep: [{ apiKey: 'k' }] })}\n`;
    const out = scrubLine(line, { hashSecret: SECRET });
    expect(out.endsWith('\n')).toBe(true);
    expect(JSON.parse(out)).toEqual({
      msg: `a\n${emailTag('b@example.com', SECRET)}`,
      deep: [{ apiKey: '[apiKey]' }],
    });
  });

  it('scrubs a line that is not JSON as plain text', () => {
    expect(scrubLine('oops a@example.com', { hashSecret: SECRET })).toBe(
      `oops ${emailTag('a@example.com', SECRET)}`,
    );
  });
});
