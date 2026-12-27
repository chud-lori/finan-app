const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const User = require('../models/user.model');
const Goal = require('../models/goal.model');

chai.use(chaiHttp);

describe('Goal Integration Tests', () => {
    let authCookie;
    let userId;
    let testUser;
    let testGoal;
    let goalId;

    beforeEach(async () => {
        testUser = {
            name: 'Test User',
            username: 'testuser',
            email: 'test@example.com',
            password: 'password123'
        };

        testGoal = {
            description: 'Buy a new laptop',
            price: 15000000
        };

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
        userId = loginRes.body.data.user.id;
    });

    describe('POST /api/goal/add', () => {
        it('keeps an amount already saved instead of starting the goal at zero', async () => {
            const res = await chai.request(server)
                .post('/api/goal/add')
                .set('Cookie', authCookie)
                .send({ description: 'Holiday', price: 10000000, savedAmount: 3000000 });

            expect(res).to.have.status(201);
            expect(res.body.data.goal).to.have.property('savedAmount', 3000000);
            expect(res.body.data.goal).to.have.property('progress', 30);
            expect(res.body.data.goal).to.have.property('achieve', 0);
        });

        it('starts at zero when no saved amount is given', async () => {
            const res = await chai.request(server)
                .post('/api/goal/add')
                .set('Cookie', authCookie)
                .send({ description: 'Laptop', price: 10000000 });

            expect(res.body.data.goal).to.have.property('savedAmount', 0);
        });

        it('marks a goal achieved when it is already fully funded', async () => {
            const res = await chai.request(server)
                .post('/api/goal/add')
                .set('Cookie', authCookie)
                .send({ description: 'Already there', price: 5000000, savedAmount: 5000000 });

            expect(res.body.data.goal).to.have.property('achieve', 1);
            expect(res.body.data.goal).to.have.property('progress', 100);
        });

        it('rejects a negative saved amount', async () => {
            const res = await chai.request(server)
                .post('/api/goal/add')
                .set('Cookie', authCookie)
                .send({ description: 'Bad', price: 10000000, savedAmount: -1 });

            expect(res).to.have.status(400);
        });

        it('should create a new goal successfully', async () => {
            const res = await chai.request(server)
                .post('/api/goal/add')
                .set('Cookie', authCookie)
                .send(testGoal);

            expect(res).to.have.status(201);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'Goal created successfully');
            expect(res.body.data).to.have.property('goal');
            expect(res.body.data.goal).to.have.property('description', testGoal.description);
            expect(res.body.data.goal).to.have.property('price', testGoal.price);
            expect(res.body.data.goal).to.have.property('id');
        });

        it('should return 400 for validation errors', async () => {
            const invalidGoal = {
                description: '',
                price: -1000
            };

            const res = await chai.request(server)
                .post('/api/goal/add')
                .set('Cookie', authCookie)
                .send(invalidGoal);

            expect(res).to.have.status(400);
            expect(res.body).to.have.property('status', 0);
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server)
                .post('/api/goal/add')
                .send(testGoal);

            expect(res).to.have.status(401);
        });
    });

    describe('PATCH /api/goal/:id', () => {
        const create = (over = {}) => Goal.create({ user: userId, description: 'Laptop', price: 100, savedAmount: 40, ...over });
        const patch = (id, body) => chai.request(server).patch(`/api/goal/${id}`).set('Cookie', authCookie).send(body);
        const goalOf = (res) => res.body.data.goal;

        it('adds to what is saved', async () => {
            const goal = await create();
            const res = await patch(goal._id, { addSavings: 10.25 });
            expect(res).to.have.status(200);
            expect(goalOf(res)).to.include({ savedAmount: 50.25, progress: 50, achieve: 0, description: 'Laptop', price: 100 });
            expect(goalOf(res).updatedAt).to.not.equal(goal.updatedAt.toISOString());
        });

        it('keeps every one of several additions sent together', async () => {
            const goal = await create({ savedAmount: 0 });
            await Promise.all(Array.from({ length: 10 }, () => patch(goal._id, { addSavings: 0.1 })));
            expect((await Goal.findById(goal._id).lean()).savedAmount).to.equal(1);
        });

        it('takes money out but never below zero', async () => {
            const goal = await create();
            expect(goalOf(await patch(goal._id, { addSavings: -15 })).savedAmount).to.equal(25);
            expect(goalOf(await patch(goal._id, { addSavings: -500 })).savedAmount).to.equal(0);
        });

        it('reaches the goal, and leaves it when money is taken out again', async () => {
            const goal = await create();
            expect(goalOf(await patch(goal._id, { addSavings: 60 })).achieve).to.equal(1);
            expect(goalOf(await patch(goal._id, { addSavings: -1 })).achieve).to.equal(0);
        });

        it('is no longer reached when the saved amount drops or the price rises', async () => {
            const lowered = await create({ savedAmount: 100, achieve: 1 });
            expect(goalOf(await patch(lowered._id, { savedAmount: 30 })).achieve).to.equal(0);
            const raised = await create({ savedAmount: 100, achieve: 1 });
            expect(goalOf(await patch(raised._id, { price: 250 })).achieve).to.equal(0);
        });

        it('leaves a goal ticked by hand alone when nothing about its money changes', async () => {
            const goal = await create({ achieve: 1 });
            expect(goalOf(await patch(goal._id, {})).achieve).to.equal(1);
            const res = await patch(goal._id, { description: 'New laptop', price: 100, savedAmount: 40 });
            expect(goalOf(res)).to.include({ achieve: 1, description: 'New laptop' });
        });

        it('stores a name that starts with a dollar sign as it was typed', async () => {
            const goal = await create();
            expect(goalOf(await patch(goal._id, { description: '$price jar', addSavings: 1 })).description).to.equal('$price jar');
        });

        it('refuses an addition it cannot apply', async () => {
            const goal = await create();
            for (const body of [{ addSavings: '10' }, { addSavings: null }, { addSavings: 10, savedAmount: 5 }]) {
                expect(await patch(goal._id, body), JSON.stringify(body)).to.have.status(400);
            }
            expect((await Goal.findById(goal._id).lean()).savedAmount).to.equal(40);
        });

        it('refuses an amount that is not finite or too large, and a sum that would be', async () => {
            const goal = await create();
            // 1e400 reads back as Infinity, which JSON.stringify cannot write.
            const raw = (method, path, body) => chai.request(server)[method](path)
                .set('Cookie', authCookie).set('Content-Type', 'application/json').send(body);
            for (const field of ['savedAmount', 'price', 'addSavings']) {
                for (const value of ['1e400', '1e16']) {
                    expect(await raw('patch', `/api/goal/${goal._id}`, `{"${field}":${value}}`), `${field} ${value}`).to.have.status(400);
                }
            }
            for (const field of ['savedAmount', 'price']) {
                expect(await raw('post', '/api/goal/add', `{"description":"x","price":5,"${field}":1e400}`), field).to.have.status(400);
            }
            await Goal.updateOne({ _id: goal._id }, { savedAmount: 1e15 });
            expect(await patch(goal._id, { addSavings: 1 })).to.have.status(400);
            expect((await Goal.findById(goal._id).lean())).to.include({ savedAmount: 1e15, price: 100 });
        });

        it('answers 404 for a goal of someone else', async () => {
            const goal = await create({ user: new Goal()._id });
            expect(await patch(goal._id, { addSavings: 10 })).to.have.status(404);
        });
    });

    describe('GET /api/goal/goals', () => {
        beforeEach(async () => {
            await Goal.create([
                {
                    user: userId,
                    description: 'Buy a new laptop',
                    price: 15000000
                },
                {
                    user: userId,
                    description: 'Vacation trip',
                    price: 5000000
                }
            ]);
        });

        it('should return all user goals', async () => {
            const res = await chai.request(server)
                .get('/api/goal/goals')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'All goals retrieved');
            expect(res.body.data).to.have.property('goals');
            expect(res.body.data.goals).to.be.an('array');
            expect(res.body.data.goals).to.have.length(2);
        });

        it('should return empty array when no goals exist', async () => {
            await Goal.deleteMany({ user: userId });

            const res = await chai.request(server)
                .get('/api/goal/goals')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body.data.goals).to.be.an('array');
            expect(res.body.data.goals).to.have.length(0);
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server)
                .get('/api/goal/goals');

            expect(res).to.have.status(401);
        });
    });

    describe('GET /api/goal/goal/{goal}', () => {
        let goalId;

        beforeEach(async () => {
            const goal = await Goal.create({
                user: userId,
                description: 'Buy a new laptop',
                price: 15000000
            });
            goalId = goal._id;

            await Goal.findByIdAndUpdate(goalId, { savedAmount: 3000000 });
        });

        it('should return goal detail with progress calculation', async () => {
            const res = await chai.request(server)
                .get(`/api/goal/goal/${goalId}`)
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'Goal detail retrieved');
            expect(res.body.data).to.have.property('goal');
            expect(res.body.data.goal).to.have.property('description', 'Buy a new laptop');
            expect(res.body.data.goal).to.have.property('price', 15000000);
            expect(res.body.data.goal).to.have.property('savedAmount', 3000000);
            expect(res.body.data.goal).to.have.property('progress', 20);
        });

        it('should return 404 for non-existent goal', async () => {
            const nonExistentId = '507f1f77bcf86cd799439011';
            
            const res = await chai.request(server)
                .get(`/api/goal/goal/${nonExistentId}`)
                .set('Cookie', authCookie);

            expect(res).to.have.status(404);
            expect(res.body).to.have.property('status', 0);
            expect(res.body.message).to.include('Goal not found');
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server)
                .get(`/api/goal/goal/${goalId}`);

            expect(res).to.have.status(401);
        });
    });

    describe('Goal Business Logic Tests', () => {
        it('should calculate progress correctly with different saved amounts', async () => {
            const goal = await Goal.create({
                user: userId,
                description: 'Test goal',
                price: 10000000
            });

            const testCases = [
                { savedAmount: 0, expectedProgress: 0 },
                { savedAmount: 1000000, expectedProgress: 10 },
                { savedAmount: 5000000, expectedProgress: 50 },
                { savedAmount: 50000000, expectedProgress: 100 }
            ];

            for (const testCase of testCases) {
                await Goal.findByIdAndUpdate(goal._id, { savedAmount: testCase.savedAmount });

                const res = await chai.request(server)
                    .get(`/api/goal/goal/${goal._id}`)
                    .set('Cookie', authCookie);

                expect(res).to.have.status(200);
                expect(res.body.data.goal.savedAmount).to.equal(testCase.savedAmount);
                expect(res.body.data.goal.progress).to.equal(testCase.expectedProgress);
            }
        });

        it('should handle multiple goals for same user', async () => {
            const goals = await Goal.create([
                {
                    user: userId,
                    description: 'Goal 1',
                    price: 10000000
                },
                {
                    user: userId,
                    description: 'Goal 2',
                    price: 5000000
                }
            ]);

            for (const goal of goals) {
                const res = await chai.request(server)
                    .get(`/api/goal/goal/${goal._id}`)
                    .set('Cookie', authCookie);

                expect(res).to.have.status(200);
                expect(res.body.data.goal).to.have.property('description', goal.description);
                expect(res.body.data.goal).to.have.property('price', goal.price);
                expect(res.body.data.goal).to.have.property('progress', 0);
            }
        });
    });
});
