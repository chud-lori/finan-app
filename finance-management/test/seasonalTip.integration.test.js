// The seasonal tip needs a rise in the user's own past figures, or the user asking for it.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const server = require('./server');
const Snapshot = require('../models/snapshot.model');

chai.use(chaiHttp);

describe('Seasonal tip', () => {
    const realNow = moment.now;
    let cookie;
    let user;

    beforeEach(async () => {
        // February and March 2027 are both on the bundled calendar.
        moment.now = () => Date.UTC(2027, 0, 15, 12);
        const creds = { name: 'Season', username: 'season', email: 'season@example.com', password: 'password123' };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login').send({ username: creds.username, password: creds.password });
        cookie = login.headers['set-cookie'];
        user = login.body.data.user.id;
    });

    afterEach(() => { moment.now = realNow; });

    const spend2026 = (over = {}) => Snapshot.insertMany(Array.from({ length: 12 }, (_, i) => {
        const yearMonth = `2026-${String(i + 1).padStart(2, '0')}`;
        return { user, yearMonth, income: 0, expense: over[yearMonth] ?? 1000, txCount: 1 };
    }));
    const tip = async () => {
        const res = await chai.request(server).get('/api/recommendations?tz=UTC').set('Cookie', cookie);
        return res.body.data.recommendations.find(r => r.id === 'seasonal_lookahead');
    };
    const preferences = (body) => chai.request(server).patch('/api/profile/preferences').set('Cookie', cookie).send(body);

    it('is not sent to a user with no entries', async () => {
        expect(await tip()).to.equal(undefined);
    });

    it('is not sent when past seasons were not more expensive', async () => {
        await spend2026({ '2026-02': 600 });
        expect(await tip()).to.equal(undefined);
    });

    it('is sent when the user spent more in that month before, as a possibility', async () => {
        await spend2026({ '2026-02': 3000 });
        const sent = await tip();
        expect(sent.title).to.equal('February may cost more than usual');
        expect(sent.body).to.contain('You spent more than usual in February before.');
        expect(sent.figures.amount).to.be.above(0);
    });

    it('is off until the user turns it on, then needs no history', async () => {
        const profile = () => chai.request(server).get('/api/profile').set('Cookie', cookie);
        expect((await profile()).body.data.preferences.seasonalTips).to.equal(false);

        const saved = await preferences({ seasonalTips: true });
        expect(saved.body.data.seasonalTips).to.equal(true);
        expect((await profile()).body.data.preferences.seasonalTips).to.equal(true);

        const sent = await tip();
        expect(sent.title).to.equal('February may cost more than usual');
        expect(sent.body).to.not.contain('You spent');
        expect(sent.figures).to.equal(undefined);

        await preferences({ seasonalTips: 'no' });
        expect(await tip()).to.not.equal(undefined);
        await preferences({ seasonalTips: false });
        expect(await tip()).to.equal(undefined);
    });
});
