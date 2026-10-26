import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApp, type TestApp } from './helpers/test-app.js';

describe('app', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('renders the translated home page with the formatted date', async () => {
    const res = await t.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('<html lang="de"');
    expect(res.body).toContain('Anreise-CO₂-Tracking');
    expect(res.body).toContain('Donnerstag, 1. Oktober 2026');
    expect(res.body).toContain('Zeitzone: Europe/Berlin');
    expect(res.body).toContain('"home.chart.yAxis":"Leistung (kW)"');
  });

  it('serves own and vendored assets', async () => {
    for (const [url, type] of [
      ['/static/css/app.css', 'text/css'],
      ['/static/js/home.js', 'javascript'],
      ['/static/vendor/bootstrap/css/bootstrap.min.css', 'text/css'],
      ['/static/vendor/bootstrap/js/bootstrap.bundle.min.js', 'javascript'],
      ['/static/vendor/uplot/uPlot.esm.js', 'javascript'],
      ['/static/vendor/uplot/uPlot.min.css', 'text/css'],
    ] as const) {
      const res = await t.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.headers['content-type'], url).toContain(type);
    }
  });

  it('encodes Temporal values in JSON responses', async () => {
    const res = await t.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', today: '2026-10-01' });
  });

  it('follows the clock across midnight in the configured time zone', async () => {
    t.clock.set('2026-10-01T23:59:59');
    expect((await t.inject({ method: 'GET', url: '/api/health' })).json().today).toBe('2026-10-01');
    t.clock.advance({ seconds: 1 });
    expect((await t.inject({ method: 'GET', url: '/api/health' })).json().today).toBe('2026-10-02');
    t.clock.set('2026-10-01T10:00');
  });

  it('answers unknown pages with a translated error page', async () => {
    const res = await t.inject({ method: 'GET', url: '/does-not-exist' });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Seite nicht gefunden');
    expect(res.body).toContain('Fehler 404');
  });

  it('answers unknown API routes with translated JSON', async () => {
    const res = await t.inject({ method: 'GET', url: '/api/does-not-exist' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ statusCode: 404, code: 'notFound', message: 'Diese Seite gibt es nicht.' });
  });

  it('sends a strict CSP that works over plain HTTP', async () => {
    const res = await t.inject({ method: 'GET', url: '/' });
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(res.headers['strict-transport-security']).toBeUndefined();
  });
});
