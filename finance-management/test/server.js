// One listening server for the whole suite; setup.js listens before the first test and closes after the last.
// chai-http closes any server it is handed once each request ends, so call sites get only its address.
const http = require('http');
const app = require('../app');

const httpServer = http.createServer(app);

module.exports = { address: () => httpServer.address(), httpServer };
