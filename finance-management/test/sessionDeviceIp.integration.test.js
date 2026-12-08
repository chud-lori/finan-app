const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');

const Session = require('../models/session.model');

chai.use(chaiHttp);

const CREDS = {
    name: 'Device User',
    username: 'deviceuser',
    email: 'device@example.com',
    password: 'password123',
};

// One hop is trusted (app.set('trust proxy', 1)), so with two entries the right-hand
// one is what the proxy observed and the left-hand one is whatever the caller sent.
const SPOOFED = '198.51.100.9';
const REAL    = '203.0.113.5';

describe('Session device IP', () => {
    beforeEach(async () => {
        await chai.request(server).post('/api/auth/register').send(CREDS);
    });

    const loginWith = (forwardedFor) => {
        const req = chai.request(server).post('/api/auth/login');
        if (forwardedFor) req.set('X-Forwarded-For', forwardedFor);
        return req.send({ identifier: CREDS.email, password: CREDS.password });
    };

    it('records the address the proxy saw, not the one the caller claimed', async () => {
        const res = await loginWith(`${SPOOFED}, ${REAL}`);
        expect(res).to.have.status(200);

        const session = await Session.findOne({}).sort({ createdAt: -1 }).lean();
        expect(session.device.ip).to.equal(REAL);
        expect(session.device.ip).to.not.equal(SPOOFED);
    });

    it('still records an address when no forwarding header is present', async () => {
        const res = await loginWith(null);
        expect(res).to.have.status(200);

        const session = await Session.findOne({}).sort({ createdAt: -1 }).lean();
        expect(session.device.ip).to.be.a('string').and.not.equal('');
        expect(session.device.ip).to.not.equal('unknown');
    });
});
