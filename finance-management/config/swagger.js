const swaggerJSDoc = require('swagger-jsdoc');

const swaggerDefinition = {
    openapi: '3.0.3',
    info: {
        title: 'Finance Management API',
        version: '1.0.0',
        description: 'API documentation for the Finance Management service',
    },
    servers: [
        { url: '/'}
    ],
    components: {
        securitySchemes: {
            bearerAuth: {
                type: 'apiKey',
                in: 'cookie',
                name: 'token',
                description: 'The session cookie set by sign-in'
            }
        }
    }
};

const options = {
    swaggerDefinition,
    apis: [
        './routers/*.js'
    ]
};

const swaggerSpec = swaggerJSDoc(options);

module.exports = swaggerSpec;





