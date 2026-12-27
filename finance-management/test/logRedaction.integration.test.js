const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const crypto = require('crypto');
const server = require('./server');
const logger = require('../helpers/logger');
const { redactUrl } = require('../helpers/redactUrl');

chai.use(chaiHttp);

// The line is written on the response's 'finish' event, which can land after the client has its reply.
const waitForLines = async (lines, count) => {
    for (let i = 0; i < 30 && lines.length < count; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
};

describe('Log redaction', () => {
    let lines;
    let originalInfo;

    beforeEach(() => {
        lines = [];
        originalInfo = logger.info;
        logger.info = (...args) => { lines.push(args); };
    });

    afterEach(() => {
        logger.info = originalInfo;
    });

    it('keeps the raw email-verification token out of the request log', async () => {
        const token = crypto.randomBytes(32).toString('hex');

        const res = await chai.request(server).get(`/api/auth/verify-email/${token}`);
        await waitForLines(lines, 1);

        expect(res).to.have.status(400);
        expect(lines).to.have.length(1);

        expect(lines[0][0]).to.equal('accesslog');
        expect(lines[0][1].url).to.equal('/api/auth/verify-email/[redacted]');
        expect(JSON.stringify(lines)).to.not.include(token);
    });

    it('leaves an ordinary path intact', async () => {
        await chai.request(server).get('/api/auth/check');
        await waitForLines(lines, 1);

        expect(lines[0][1].url).to.equal('/api/auth/check');
    });
});

describe('redactUrl', () => {
    it('redacts the token segment of an absolute url as Sentry reports it', () => {
        expect(redactUrl('https://api.example.com/api/auth/verify-email/deadbeef'))
            .to.equal('https://api.example.com/api/auth/verify-email/[redacted]');
    });

    it('stops at the query string', () => {
        expect(redactUrl('/api/auth/verify-email/deadbeef?lang=id'))
            .to.equal('/api/auth/verify-email/[redacted]?lang=id');
    });
});
