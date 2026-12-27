const { expect } = require('chai');
const winston = require('winston');
const { Writable } = require('stream');
const logger = require('../helpers/logger');

describe('helpers/logger — output', () => {
    it('writes to the console only', () => {
        expect(logger.transports.map(t => t.constructor.name)).to.deep.equal(['Console']);
    });

    it('writes one line carrying the level, the message and the metadata', async () => {
        const chunks = [];
        const sink = new Writable({ write(chunk, _enc, done) { chunks.push(chunk.toString()); done(); } });
        const probe = new winston.transports.Stream({ stream: sink });

        logger.add(probe);
        logger.info('probe line', { probe: true, n: 7 });
        await new Promise(resolve => setImmediate(resolve));
        logger.remove(probe);

        expect(chunks.join('')).to.match(
            /^\[[^\]]+\] - \{"level": "info", "message": "probe line", "metadata": \{"probe":true,"n":7\}\}/
        );
    });
});
