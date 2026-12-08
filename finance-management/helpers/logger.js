// @ts-check
const winston = require('winston');
require('winston-daily-rotate-file');

/** @typedef {import('winston-daily-rotate-file').DailyRotateFileTransportOptions} RotateOptions */
/** @typedef {import('winston/lib/winston/transports').FileTransportOptions} FileOptions */

const logFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.metadata({ fillExcept: ['message', 'level', 'timestamp', 'label'] }),
  winston.format.printf(info => {
    const meta = Object.keys(/** @type {object} */ (info.metadata)).length ? JSON.stringify(info.metadata) : '';
    return `[${info.timestamp}] - {"level": "${info.level}", "message": "${info.message}"${meta ? `, "metadata": ${meta}` : ''}}`;
  })
);


// `logFormat` is not an option this transport reads; the logger-level `format` below is what applies.
const transportInfoRotate = new winston.transports.DailyRotateFile(/** @type {RotateOptions & { logFormat: unknown }} */ ({
    level: 'info',
    filename: './logs/app-%DATE%.log',
    datePattern: 'YYYY-MM-DD',
    zippedArchive: true,
    json: true,
    maxSize: '20m',
    maxFiles: '14d',
    logFormat: logFormat
  }));

transportInfoRotate.on('rotate', function(oldFilename, newFilename) {
});

const logger = winston.createLogger({
    format: logFormat,
    transports: [
        transportInfoRotate,
        new winston.transports.Console({
            level: 'info'
        }),
        // `json` is not a winston 3 File-transport option; `format` decides the line shape.
        new winston.transports.File(/** @type {FileOptions & { json: boolean }} */ ({
            filename: './logs/error.log', level: 'error',
            json: true,
            handleExceptions: true,

        })),
    ]
});

module.exports = logger;
