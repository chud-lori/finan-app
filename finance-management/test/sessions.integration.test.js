const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');

const Session = require('../models/session.model');

chai.use(chaiHttp);

const PASSWORD = 'password123';

const register = (name) => chai.request(server).post('/api/auth/register')
    .send({ name, username: name, email: `${name}@example.com`, password: PASSWORD });

const login = async (name, password = PASSWORD) => {
    const res = await chai.request(server).post('/api/auth/login')
        .send({ identifier: `${name}@example.com`, password });
    expect(res).to.have.status(200);
    return res.headers['set-cookie'];
};

const checkStatus = async (cookie) =>
    (await chai.request(server).get('/api/auth/check').set('Cookie', cookie)).status;

const listSessions = async (cookie) => {
    const res = await chai.request(server).get('/api/auth/sessions').set('Cookie', cookie);
    expect(res).to.have.status(200);
    return res.body.data.sessions;
};

describe('Ending and listing sessions', () => {
    let phone, laptop, other;

    beforeEach(async () => {
        await register('sam');
        await register('robin');
        phone = await login('sam');
        laptop = await login('sam');
        other = await login('robin');
    });

    it('logout ends this session and leaves the other device signed in', async () => {
        const res = await chai.request(server).post('/api/auth/logout').set('Cookie', phone);
        expect(res).to.have.status(200);

        expect(await checkStatus(phone)).to.equal(403);
        expect(await checkStatus(laptop)).to.equal(200);
    });

    it('a password change ends every session of that user only', async () => {
        const res = await chai.request(server).patch('/api/auth/password').set('Cookie', phone)
            .send({ currentPassword: PASSWORD, newPassword: 'changed-password' });
        expect(res).to.have.status(200);

        expect(await checkStatus(phone)).to.equal(403);
        expect(await checkStatus(laptop)).to.equal(403);
        expect(await checkStatus(other)).to.equal(200);
        expect(await checkStatus(await login('sam', 'changed-password'))).to.equal(200);
    });

    it('a refused password change keeps the sessions', async () => {
        const res = await chai.request(server).patch('/api/auth/password').set('Cookie', phone)
            .send({ currentPassword: 'not-the-password', newPassword: 'changed-password' });
        expect(res).to.have.status(400);

        expect(await checkStatus(phone)).to.equal(200);
        expect(await checkStatus(laptop)).to.equal(200);
    });

    it('log out everywhere ends every session of that user only', async () => {
        const res = await chai.request(server).post('/api/auth/logout-all').set('Cookie', phone);
        expect(res).to.have.status(200);

        expect(await checkStatus(phone)).to.equal(403);
        expect(await checkStatus(laptop)).to.equal(403);
        expect(await checkStatus(other)).to.equal(200);
    });

    it('lists only the sessions of the signed-in user and marks the current one', async () => {
        const sessions = await listSessions(phone);
        expect(sessions).to.have.lengthOf(2);
        expect(sessions.filter(s => s.isCurrent)).to.have.lengthOf(1);

        const [foreign] = await listSessions(other);
        expect(sessions.map(s => s.id)).to.not.include(foreign.id);
    });

    it('revokes another device of the same user', async () => {
        const target = (await listSessions(phone)).find(s => !s.isCurrent);

        const res = await chai.request(server).delete(`/api/auth/sessions/${target.id}`).set('Cookie', phone);
        expect(res).to.have.status(200);

        expect(await checkStatus(laptop)).to.equal(403);
        expect(await checkStatus(phone)).to.equal(200);
    });

    it('does not revoke a session of another user', async () => {
        const [foreign] = await listSessions(other);

        const res = await chai.request(server).delete(`/api/auth/sessions/${foreign.id}`).set('Cookie', phone);
        expect(res).to.have.status(404);

        expect(await checkStatus(other)).to.equal(200);
        expect(await Session.countDocuments()).to.equal(3);
    });
});
