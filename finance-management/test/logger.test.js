const { expect } = require('chai');
const winston = require('winston');
const { Writable } = require('stream');
const logger = require('../helpers/logger');

const rotateTransport = logger.transports.find(t => t.constructor.name === 'DailyRotateFile');

describe('helpers/logger — transport options', () => {
    it('keeps the json option that gates the rotating transport query()', () => {
        expect(rotateTransport.options.json).to.equal(true);
    });

    it('passes no logFormat option to the rotating transport', () => {
        // winston-daily-rotate-file reads no such option, so it never shaped a line.
        expect(rotateTransport.options).to.not.have.property('logFormat');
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
