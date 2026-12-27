const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const Sentry = require('@sentry/node');
const server = require('./server');

const Category = require('../models/category.model');
const GroupBudget = require('../models/groupBudget.model');
const OAuthToken = require('../models/oauthToken.model');
const Session = require('../models/session.model');
const { handleRequestError } = require('../helpers/requestErrors');
const { sanitizeText, MAX_RAW_TEXT_LENGTH } = require('../dtos/transaction.dto');
const { UpdateNetWorthRequestDTO } = require('../dtos/netWorth.dto');

chai.use(chaiHttp);

const REDIRECT = 'https://client.example/callback';
const NON_STRINGS = [{ a: 1 }, ['x'], 7, true];

const signIn = async () => {
  const creds = { name: 'Types', username: 'types', email: 'types@example.com', password: 'password123' };
  await chai.request(server).post('/api/auth/register').send(creds);
  const res = await chai.request(server).post('/api/auth/login').send({ identifier: creds.email, password: creds.password });
  return res.headers['set-cookie'];
};

const registerClient = async () => (await chai.request(server).post('/oauth/register').send({
  client_name: 'Types', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', scope: 'finan:read',
})).body;

const expectAlive = async () => expect(await chai.request(server).get('/health')).to.have.status(200);

const withFailing = async (model, method, run) => {
  const original = model[method];
  const fail = () => Promise.reject(new Error('database unavailable'));
  model[method] = () => ({ lean: fail, then: (ok, bad) => fail().then(ok, bad) });
  try { return await run(); } finally { model[method] = original; }
};

describe('Token endpoint input types', () => {
  const tokenRequest = (body) => chai.request(server).post('/oauth/token').send(body);

  for (const field of ['code', 'code_verifier']) {
    it(`rejects a non-string ${field}`, async () => {
      const { client_id } = await registerClient();
      for (const value of NON_STRINGS) {
        const res = await tokenRequest({
          grant_type: 'authorization_code', client_id, code: 'c', code_verifier: 'v', redirect_uri: REDIRECT, [field]: value,
        });
        expect(res, JSON.stringify(value)).to.have.status(400);
        expect(res.body.error).to.equal('invalid_request');
      }
      await expectAlive();
    });
  }

  it('rejects a non-string refresh_token, in JSON or repeated in a form', async () => {
    const { client_id } = await registerClient();
    for (const value of NON_STRINGS) {
      const res = await tokenRequest({ grant_type: 'refresh_token', client_id, refresh_token: value });
      expect(res, JSON.stringify(value)).to.have.status(400);
      expect(res.body.error).to.equal('invalid_request');
    }
    const form = await chai.request(server).post('/oauth/token').type('form')
      .send(`grant_type=refresh_token&client_id=${client_id}&refresh_token=a&refresh_token=b`);
    expect(form).to.have.status(400);
    await expectAlive();
  });

  it('rejects client credentials of the wrong type', async () => {
    for (const value of NON_STRINGS) {
      const res = await tokenRequest({ grant_type: 'refresh_token', client_id: value, client_secret: value, refresh_token: 'x' });
      expect(res).to.have.status(401);
    }
    for (const header of ['Basic', 'Basic ', 'Basic %%%', `Basic ${Buffer.from(':').toString('base64')}`]) {
      const res = await chai.request(server).post('/oauth/token').set('Authorization', header).send({ grant_type: 'refresh_token' });
      expect(res).to.have.status(401);
    }
    await expectAlive();
  });

  it('answers server_error when the database fails', async () => {
    const { client_id } = await registerClient();
    const res = await withFailing(OAuthToken, 'findOneAndUpdate', () =>
      tokenRequest({ grant_type: 'refresh_token', client_id, refresh_token: 'x' }));
    expect(res).to.have.status(500);
    expect(res.body.error).to.equal('server_error');
    await expectAlive();
  });
});

describe('Authorize endpoint input types', () => {
  const FIELDS = ['client_id', 'redirect_uri', 'response_type', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'resource'];

  it('rejects a parameter that is not a single string', async () => {
    const cookie = await signIn();
    const { client_id } = await registerClient();
    const valid = {
      client_id, redirect_uri: REDIRECT, response_type: 'code', scope: 'finan:read', state: 's',
      code_challenge: 'x'.repeat(43), code_challenge_method: 'S256',
    };
    for (const field of FIELDS) {
      const query = new URLSearchParams(valid);
      query.append(field, 'again');
      query.append(field, 'again');
      const page = await chai.request(server).get(`/oauth/authorize?${query}`).set('Cookie', cookie).redirects(0);
      expect(page, `GET ${field}`).to.have.status(400);

      const approval = await chai.request(server).post('/oauth/authorize').set('Cookie', cookie).redirects(0)
        .send({ ...valid, [field]: { toString: 1 }, decision: 'approve' });
      expect(approval, `POST ${field}`).to.have.status(400);
    }
    const consent = await chai.request(server).post('/oauth/authorize').set('Cookie', cookie).redirects(0)
      .send({ ...valid, consent_token: { toString: 1 }, decision: 'approve' });
    expect(consent).to.have.status(400);
    await expectAlive();
  });
});

describe('Category and group budget input types', () => {
  it('rejects a category name that is not a string', async () => {
    const cookie = await signIn();
    await chai.request(server).get('/api/transaction/category').set('Cookie', cookie);
    const { _id } = await Category.findOne().lean();
    for (const name of [...NON_STRINGS, null]) {
      const res = await chai.request(server).patch(`/api/category/${_id}/rename`).set('Cookie', cookie).send({ name });
      expect(res, JSON.stringify(name)).to.have.status(400);
    }
    await expectAlive();
  });

  it('rejects a group budget that is not a number, and keeps the stored one', async () => {
    const cookie = await signIn();
    const put = (amount) => chai.request(server).put('/api/group-budget/essential').set('Cookie', cookie).send({ amount });
    expect((await put('250')).body.data.cap).to.equal(250);
    for (const amount of [{ toString: 1 }, {}, [], [5], [-5], true, false, 'abc']) {
      expect(await put(amount), JSON.stringify(amount)).to.have.status(400);
    }
    expect((await GroupBudget.findOne().lean()).amount).to.equal(250);
    expect((await put(null)).body.data.cap).to.equal(null);
    await expectAlive();
  });

  it('answers 500 when a group budget cannot be removed', async () => {
    const cookie = await signIn();
    const res = await withFailing(GroupBudget, 'deleteOne', () =>
      chai.request(server).put('/api/group-budget/essential').set('Cookie', cookie).send({ amount: null }));
    expect(res).to.have.status(500);
    await expectAlive();
  });
});

describe('Sign-in checks when the database fails', () => {
  it('answers 500 rather than 401 for a connector token', async () => {
    const res = await withFailing(OAuthToken, 'findOne', () => chai.request(server).post('/mcp')
      .set('Authorization', 'Bearer x').send({ jsonrpc: '2.0', id: 1, method: 'ping' }));
    expect(res).to.have.status(500);
    expect(res.body.error).to.equal('server_error');
    await expectAlive();
  });

  it('answers 500 for a session cookie', async () => {
    const cookie = await signIn();
    const res = await withFailing(Session, 'findOne', () => chai.request(server).get('/api/category').set('Cookie', cookie));
    expect(res).to.have.status(500);
    await expectAlive();
  });
});

describe('Text length limits', () => {
  // The text cleanup this replaced, kept as the reference for what the output must be.
  const reference = (s) => s.replace(/<[^>]*>/g, '').replace(/\0/g, '').trim();

  it('cleans text exactly as before', () => {
    const alphabet = ['<', '>', 'a', ' ', '\n', '\0', '/'];
    for (let i = 0; i < 5000; i += 1) {
      const text = Array.from(crypto.randomBytes(i % 14), (b) => alphabet[b % alphabet.length]).join('');
      expect(sanitizeText(text), JSON.stringify(text)).to.equal(reference(text));
    }
  });

  it('answers 400 quickly for text far over the limit', async function () {
    this.timeout(20000);
    const cookie = await signIn();
    const long = '<'.repeat(95000);
    const tx = { description: 'Lunch', amount: 5, category: 'food', type: 'expense', time: '2026-01-05T10:00:00', transaction_timezone: 'UTC' };
    const requests = [
      ['post', '/api/transaction', { ...tx, description: long }],
      ['post', '/api/transaction', { ...tx, category: long }],
      ['post', '/api/projects', { name: long, startDate: '2026-01-01' }],
      ['post', '/api/insights/dismissals', { kind: 'category-change', subject: long, reason: 'expected' }],
    ];
    for (const [method, path, body] of requests) {
      const started = Date.now();
      const res = await chai.request(server)[method](path).set('Cookie', cookie).send(body);
      expect(res, path).to.have.status(400);
      expect(Date.now() - started, path).to.be.below(500);
    }
  });

  it('stays fast at the largest length it cleans', () => {
    const started = Date.now();
    for (let i = 0; i < 100; i += 1) sanitizeText('<'.repeat(MAX_RAW_TEXT_LENGTH));
    expect(Date.now() - started).to.be.below(500);
  });

  it('still shortens a long holding label and never keeps markup', () => {
    const label = (text) => new UpdateNetWorthRequestDTO({ assets: [{ label: text, amount: 1, type: 'cash' }] });
    expect(label('b'.repeat(95000)).assets[0].label).to.equal('b'.repeat(60));
    expect(label(`<b>Car</b>${' '.repeat(95000)}`).assets[0].label).to.equal('Car');
    const started = Date.now();
    label('<'.repeat(95000));
    expect(Date.now() - started).to.be.below(500);
  });
});

describe('Unhandled errors in a request', () => {
  const reported = [];
  let app;
  let listener;

  before(async () => {
    Sentry.init({
      dsn: 'https://key@errors.example/1',
      defaultIntegrations: false,
      integrations: [Sentry.linkedErrorsIntegration()],
      beforeSend: (event) => { reported.push(event); return null; },
    });
    const inner = express.Router();
    inner.get('/handler', async () => { throw new Error('private detail'); });
    inner.get('/empty', () => Promise.reject());
    inner.get('/skip', () => Promise.reject('route'));
    inner.get('/skip', (_req, res) => res.json('skipped'));
    inner.get('/upstream', async () => { throw Object.assign(new Error('private detail'), { status: 401 }); });
    inner.get('/ok', async (_req, res) => { res.json('ok'); });
    const outer = express.Router();
    outer.use('/inner', inner);
    const site = express();
    site.use(express.json());
    site.use('/outer', outer);
    site.use('/middleware', async () => { throw new Error('private detail'); });
    Sentry.setupExpressErrorHandler(site);
    site.use(handleRequestError);
    listener = http.createServer(site);
    await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
    // chai-http closes any real server it is given, so it gets only the address.
    app = { address: () => listener.address() };
  });

  after(async () => {
    await new Promise((resolve) => listener.close(resolve));
    await Sentry.close();
  });

  for (const path of ['/outer/inner/handler', '/outer/inner/empty', '/outer/inner/skip', '/outer/inner/upstream', '/middleware']) {
    it(`answers a generic 500 and reports it: ${path}`, async () => {
      reported.length = 0;
      const res = await chai.request(app).get(path);
      expect(res).to.have.status(500);
      expect(res.body).to.deep.equal({ status: 0, message: 'Internal server error' });
      expect(reported).to.have.length(1);
      expect(await chai.request(app).get('/outer/inner/ok')).to.have.status(200);
    });
  }

  it('reports the original error', async () => {
    reported.length = 0;
    await chai.request(app).get('/outer/inner/handler');
    expect(reported[0].exception.values.map((v) => v.value)).to.include('private detail');
  });

  it('covers the middleware and routers of the real app', async () => {
    const cookie = await signIn();
    await Session.updateMany({}, { lastSeen: new Date(0) });
    const original = Session.updateOne;
    Session.updateOne = () => { throw new Error('private detail'); };
    let res;
    try { res = await chai.request(server).get('/api/category').set('Cookie', cookie); } finally { Session.updateOne = original; }
    expect(res).to.have.status(500);
    expect(res.body).to.deep.equal({ status: 0, message: 'Internal server error' });
    await expectAlive();
  });

  it('leaves client errors as they were', async () => {
    const res = await chai.request(app).post('/outer').type('json').send('{');
    expect(res).to.have.status(400);
  });
});
