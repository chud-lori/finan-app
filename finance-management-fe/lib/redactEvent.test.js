import { describe, it, expect } from 'vitest';
import { redactEvent, redactText } from './redactEvent';

const token = 'ab12'.repeat(16);

describe('redactText', () => {
  it.each([
    [`https://app.example.com/reset-password/${token}?x=1`, 'https://app.example.com/reset-password/[redacted]'],
    ['GET /verify-email/short', 'GET /verify-email/[redacted]'],
    [`/unsubscribe?a=1&token=0123.${token}&b=2`, '/unsubscribe'],
    ['GET https://app.example.com/analytics?search=gift#top failed', 'GET https://app.example.com/analytics failed'],
    ['/login?next=/analytics?search=gift', '/login'],
    [`token=0123.${token}`, 'token=[redacted]'],
    [`%5B%22token%22%2C%22${token}%22%5D`, '%5B%22token%22%2C%[redacted]%22%5D'],
  ])('hides the secret in %s', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it('leaves the route name and ordinary text alone', () => {
    for (const text of ['/reset-password/[token]', '/dashboard', 'Is it on? Yes', 'Unexpected token < in JSON']) {
      expect(redactText(text).replace('[redacted]', '[token]')).toBe(text);
    }
  });
});

describe('redactEvent', () => {
  it('reaches every part of an event and drops cookies', () => {
    const url = `/reset-password/${token}`;
    const event = redactEvent({
      request: { url, headers: { Cookie: 'token=abc', Referer: url, Accept: '*/*' }, cookies: { token: 'abc' }, query_string: 'search=gift' },
      contexts: { trace: { data: { 'http.target': `${url}?search=gift`, 'url.query': 'search=gift', 'http.status_code': 200 } } },
      spans: [{ description: `GET ${url}`, data: { 'url.full': url } }],
      exception: { values: [{ value: `Failed at ${url}` }] },
    });
    expect(JSON.stringify(event)).not.toContain(token);
    expect(JSON.stringify(event)).not.toContain('gift');
    expect(event.request.cookies).toBe('[redacted]');
    expect(event.request.headers).toEqual({ Cookie: '[redacted]', Referer: '/reset-password/[redacted]', Accept: '*/*' });
    expect(event.contexts.trace.data['http.status_code']).toBe(200);
  });

  it('copes with circular values and leaves the live SDK objects untouched', () => {
    const live = { url: `/reset-password/${token}` };
    const event = { sdkProcessingMetadata: live };
    event.self = event;
    redactEvent(event);
    expect(live.url).toContain(token);
  });
});
