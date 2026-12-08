export class BaseResponseDTO {
    declare status: number;
    declare message: string;
    declare data?: Record<string, any> | null;
    declare error?: Record<string, any> | null;

    constructor(status: number, message: string, data: Record<string, any> | null = null, error: Record<string, any> | null = null) {
        this.status = status;
        this.message = message;
        if (data !== null) this.data = data;
        if (error !== null) this.error = error;
    }

    static success(message: string, data: Record<string, any> | null = null) {
        return new BaseResponseDTO(1, message, data);
    }

    static error(message: string, error: Record<string, any> | null = null) {
        return new BaseResponseDTO(0, message, null, error);
    }
}

export class BaseRequestDTO {
    constructor(data: Record<string, any>) {
        // A JSON body may carry __proto__; Object.assign routes it through the
        // prototype setter and strips every method off this instance.
        // Subclasses declare their own fields, so the copy target is addressed by key.
        const target = this as unknown as Record<string, any>;
        for (const key of Object.keys(Object(data))) {
            if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
            target[key] = data[key];
        }
    }

    validate(): string[] {
        const errors: string[] = [];
        return errors;
    }
}
