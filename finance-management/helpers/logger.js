// @ts-check
const winston = require('winston');

const logFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.metadata({ fillExcept: ['message', 'level', 'timestamp', 'label'] }),
  winston.format.printf(info => {
    const meta = Object.keys(/** @type {object} */ (info.metadata)).length ? JSON.stringify(info.metadata) : '';
    return `[${info.timestamp}] - {"level": "${info.level}", "message": "${info.message}"${meta ? `, "metadata": ${meta}` : ''}}`;
  })
);

// Console only: Docker keeps and rotates this output, while files inside the container are lost on each deploy.
const logger = winston.createLogger({
    format: logFormat,
    transports: [new winston.transports.Console({ level: 'info' })],
});

module.exports = logger;
