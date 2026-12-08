const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const User = require('../models/user.model');
const Balance = require('../models/balance.model');
const Session = require('../models/session.model');

chai.use(chaiHttp);

describe('Auth Integration Tests', () => {
    let authCookie;
    let testUser;

    beforeEach(() => {
        testUser = {
            name: 'Test User',
            username: 'testuser',
            email: 'test@example.com',
            password: 'password123'
        };
    });

    describe('POST /api/auth/register', () => {
        it('should register a new user successfully', async () => {
            const res = await chai.request(server)
                .post('/api/auth/register')
                .send(testUser);

            expect(res).to.have.status(201);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'User created successfully');
            expect(res.body.data).to.have.property('user');
            expect(res.body.data).to.have.property('balance');
            expect(res.body.data.user).to.have.property('name', testUser.name);
            expect(res.body.data.user).to.have.property('username', testUser.username);
            expect(res.body.data.user).to.have.property('email', testUser.email);
            expect(res.body.data.balance).to.have.property('amount', 0);
        });

        it('should return 400 for validation errors', async () => {
            const invalidUser = {
                name: '',
                username: 'test',
                email: 'invalid-email',
                password: '123'
            };

            const res = await chai.request(server)
                .post('/api/auth/register')
                .send(invalidUser);

            expect(res).to.have.status(422);
            expect(res.body).to.have.property('status', 0);
        });

        it('should return 409 for duplicate username', async () => {
            await chai.request(server)
                .post('/api/auth/register')
                .send(testUser);

            const duplicateUser = { ...testUser, email: 'different@example.com' };
            const res = await chai.request(server)
                .post('/api/auth/register')
                .send(duplicateUser);

            expect(res).to.have.status(409);
            expect(res.body).to.have.property('status', 0);
            expect(res.body.message).to.equal('That account cannot be created. If you already have one, sign in or reset your password.');
        });

        it('should return 409 for duplicate email', async () => {
            await chai.request(server)
                .post('/api/auth/register')
                .send(testUser);

            const duplicateUser = { ...testUser, username: 'differentuser' };
            const res = await chai.request(server)
                .post('/api/auth/register')
                .send(duplicateUser);

            expect(res).to.have.status(409);
            expect(res.body).to.have.property('status', 0);
            expect(res.body.message).to.equal('That account cannot be created. If you already have one, sign in or reset your password.');
        });

        it('answers a taken username and a taken email identically', async () => {
            await chai.request(server).post('/api/auth/register').send(testUser);

            const takenUsername = await chai.request(server)
                .post('/api/auth/register')
                .send({ ...testUser, email: 'different@example.com' });
            const takenEmail = await chai.request(server)
                .post('/api/auth/register')
                .send({ ...testUser, username: 'differentuser' });

            expect(takenUsername.status).to.equal(takenEmail.status);
            expect(takenUsername.body).to.deep.equal(takenEmail.body);
        });
    });

    describe('POST /api/auth/login', () => {
        beforeEach(async () => {
            await chai.request(server)
                .post('/api/auth/register')
                .send(testUser);
        });

        it('should login successfully with valid credentials', async () => {
            const res = await chai.request(server)
                .post('/api/auth/login')
                .send({
                    username: testUser.username,
                    password: testUser.password
                });

            expect(res).to.have.status(200);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'Login successful');
            expect(res.body.data).to.have.property('user');
            expect(res.body.data.user).to.have.property('name', testUser.name);
            expect(res).to.have.header('set-cookie');

            authCookie = res.headers['set-cookie'];
        });

        // Without a jti the payload and second-resolution iat made both tokens byte-identical,
        // so the second session collided on the tokenHash unique index and the request 500'd.
        it('issues distinct tokens for two logins in the same second', async () => {
            const creds = { username: testUser.username, password: testUser.password };
            const [first, second] = await Promise.all([
                chai.request(server).post('/api/auth/login').send(creds),
                chai.request(server).post('/api/auth/login').send(creds),
            ]);

            expect(first).to.have.status(200);
            expect(second).to.have.status(200);

            const tokenOf = (res) => String(res.headers['set-cookie']).match(/token=([^;]+)/)[1];
            expect(tokenOf(first)).to.not.equal(tokenOf(second));

            const user = await User.findOne({ username: testUser.username }).lean();
            expect(await Session.countDocuments({ user: user._id })).to.equal(2);
        });

        // Anti-enumeration: "wrong password" and "user does not exist" collapse into one generic 401.
        it('should return 401 for invalid password', async () => {
            const res = await chai.request(server)
                .post('/api/auth/login')
                .send({
                    username: testUser.username,
                    password: 'wrongpassword'
                });

            expect(res).to.have.status(401);
            expect(res.body).to.have.property('status', 0);
            expect(res.body.message).to.equal('Invalid credentials');
        });

        it('should return 401 for non-existent username', async () => {
            const res = await chai.request(server)
                .post('/api/auth/login')
                .send({
                    username: 'nonexistent',
                    password: testUser.password
                });

            expect(res).to.have.status(401);
            expect(res.body).to.have.property('status', 0);
            expect(res.body.message).to.equal('Invalid credentials');
        });

        it('should return 400 for validation errors', async () => {
            const res = await chai.request(server)
                .post('/api/auth/login')
                .send({
                    username: '',
                    password: ''
                });

            expect(res).to.have.status(422);
            expect(res.body).to.have.property('status', 0);
        });

        it('keys the missing-identifier error on a field the client can show', async () => {
            const res = await chai.request(server)
                .post('/api/auth/login')
                .send({
                    password: ''
                });

            expect(res).to.have.status(422);
            expect(res.body.errors).to.deep.include({ identifier: 'Username or email is required' });
            expect(res.body.errors.every(e => Object.keys(e)[0] !== '')).to.equal(true);
        });
    });

    describe('GET /api/auth/check', () => {
        beforeEach(async () => {
            await chai.request(server)
                .post('/api/auth/register')
                .send(testUser);

            const loginRes = await chai.request(server)
                .post('/api/auth/login')
                .send({
                    username: testUser.username,
                    password: testUser.password
                });

            authCookie = loginRes.headers['set-cookie'];
        });

        it('should return 200 for a valid session cookie', async () => {
            const res = await chai.request(server)
                .get('/api/auth/check')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'Authorized');
            expect(res.body.data).to.have.property('authorized', true);
        });

        it('should return 401 for a missing session cookie', async () => {
            const res = await chai.request(server)
                .get('/api/auth/check');

            expect(res).to.have.status(401);
            expect(res.body).to.have.property('message', 'Unauthorized');
        });

        it('should return 401 for invalid session cookie format', async () => {
            const res = await chai.request(server)
                .get('/api/auth/check')
                .set('Cookie', 'token=invalid-format');

            expect(res).to.have.status(403);
            expect(res.body).to.have.property('message', 'Forbidden');
        });

        it('should ignore bearer headers when no session cookie exists', async () => {
            const res = await chai.request(server)
                .get('/api/auth/check')
                .set('Authorization', 'Bearer invalidtoken');

            expect(res).to.have.status(401);
            expect(res.body).to.have.property('message', 'Unauthorized');
        });
    });
});
