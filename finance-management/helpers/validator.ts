import { body, validationResult } from 'express-validator';
import type { FieldValidationError } from 'express-validator';

export const loginValidatorRules = () => {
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

export const registerValidatorRules = () => {
    return [
        body('name').notEmpty().withMessage('Invalid value'),
        body('email').notEmpty().isEmail().withMessage('Invalid value'),
        body('username').notEmpty().withMessage('Please isi'),
        body('password').isLength({ min: 8 }).withMessage('must be at least 8 chars long'),
    ]
}

export const transactionValidatorRules = () => {
    return [
        body('description').notEmpty().withMessage('Invalid value'),
        body('category').notEmpty().withMessage('Invalid value'),
        body('amount').isNumeric().withMessage('Invalid value'),
        body('type').isIn(['income', 'expense']).withMessage('Invalid value'),
    ]
}


// No `@types/express` in this package, so the middleware signature stays loose.
export const validate = (req: any, res: any, next: any) => {
    const errors = validationResult(req);
    if (errors.isEmpty()) {
        return next();
    }
    const extractedErrors: Array<Record<string, string>> = [];
    // `oneOf` and `checkExact` are the rules that yield a ValidationError without a `path`, and neither is mounted here.
    (errors.array() as FieldValidationError[]).map(err => extractedErrors.push({ [err.path]: err.msg }));

    return res.status(422).json({
        status: 0,
        message: 'invalid input',
        errors: extractedErrors,
    });
}
