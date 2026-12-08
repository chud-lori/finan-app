// @ts-check
class BaseResponseDTO {
    /** @param {number} status @param {string} message @param {Record<string, any>|null} [data] @param {Record<string, any>|null} [error] */
    constructor(status, message, data = null, error = null) {
        this.status = status;
        this.message = message;
        if (data !== null) this.data = data;
        if (error !== null) this.error = error;
    }

    /** @param {string} message @param {Record<string, any>|null} [data] */
    static success(message, data = null) {
        return new BaseResponseDTO(1, message, data);
    }

    /** @param {string} message @param {Record<string, any>|null} [error] */
    static error(message, error = null) {
        return new BaseResponseDTO(0, message, null, error);
    }
}

class BaseRequestDTO {
    /** @param {Record<string, any>} data */
    constructor(data) {
        // A JSON body may carry __proto__; Object.assign routes it through the
        // prototype setter and strips every method off this instance.
        // Subclasses declare their own fields, so the copy target is addressed by key.
        const target = /** @type {Record<string, any>} */ (/** @type {unknown} */ (this));
        for (const key of Object.keys(Object(data))) {
            if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
            target[key] = data[key];
        }
    }

    validate() {
        /** @type {string[]} */
        const errors = [];
        return errors;
    }
}

module.exports = {
    BaseResponseDTO,
    BaseRequestDTO
};

