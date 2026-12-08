// @ts-check
const { body, validationResult } = require('express-validator');

/** @typedef {import('express-validator').FieldValidationError} FieldError */

const loginValidatorRules = () => {
    return [
        // accept either 'identifier' (new) or legacy 'username'
        body('identifier').custom((_, { req }) => {
            if (!req.body.identifier && !req.body.username) {
                throw new Error('Username or email is required');
            }
            return true;
        }),
        body('password').notEmpty().withMessage('Password is required'),
    ]
}

const registerValidatorRules = () => {
    return [
        body('name').notEmpty().withMessage('Invalid value'),
        body('email').notEmpty().isEmail().withMessage('Invalid value'),
        body('username').notEmpty().withMessage('Please isi'),
        body('password').isLength({ min: 8 }).withMessage('must be at least 8 chars long'),
    ]
}

const transactionValidatorRules = () => {
    return [
        body('description').notEmpty().withMessage('Invalid value'),
        body('category').notEmpty().withMessage('Invalid value'),
        body('amount').isNumeric().withMessage('Invalid value'),
        body('type').isIn(['income', 'expense']).withMessage('Invalid value'),
    ]
}


// No `@types/express` in this package, so the middleware signature stays loose.
/** @param {any} req @param {any} res @param {any} next */
const validate = (req, res, next) => {
    const errors = validationResult(req);
    if (errors.isEmpty()) {
        return next();
    }
    /** @type {Array<Record<string, string>>} */
    const extractedErrors = [];
    // `oneOf` and `checkExact` are the rules that yield a ValidationError without a `path`, and neither is mounted here.
    /** @type {FieldError[]} */ (errors.array()).map(err => extractedErrors.push({ [err.path]: err.msg }));

    return res.status(422).json({
        status: 0,
        message: 'invalid input',
        errors: extractedErrors,
    });
}

module.exports = {
    loginValidatorRules,
    transactionValidatorRules,
    registerValidatorRules,
    validate
}