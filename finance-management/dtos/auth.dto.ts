import { BaseRequestDTO, BaseResponseDTO } from './base.dto';

// The bound controllers/profile.js#updateIdentity already applies, so creation and update agree.
const MAX_NAME_LENGTH = 100;

export class RegisterRequestDTO extends BaseRequestDTO {
    declare name: any;
    declare username: any;
    declare email: any;
    declare password: any;

    constructor(data: Record<string, any>) {
        super(data);
        this.name = data.name;
        this.username = data.username;
        // Every lookup path lowercases, so the stored address has to be lowercase too.
        this.email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : data.email;
        this.password = data.password;
    }

    validate(): string[] {
        const errors: string[] = [];
        if (!this.name || typeof this.name !== 'string') {
            errors.push('Name is required and must be a string');
        } else if (this.name.length > MAX_NAME_LENGTH) {
            errors.push(`Name must be ${MAX_NAME_LENGTH} characters or fewer`);
        }
        if (!this.username || typeof this.username !== 'string') {
            errors.push('Username is required and must be a string');
        }
        if (!this.email || typeof this.email !== 'string') {
            errors.push('Email is required and must be a string');
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim())) {
            errors.push('Email must be a valid email address');
        }
        if (!this.password || typeof this.password !== 'string') {
            errors.push('Password is required and must be a string');
        }
        return errors;
    }
}

export class LoginRequestDTO extends BaseRequestDTO {
    declare identifier: any;
    declare password: any;

    constructor(data: Record<string, any>) {
        super(data);
        // 'username' is the legacy field name, still accepted.
        this.identifier = data.identifier || data.username;
        this.password = data.password;
    }

    validate(): string[] {
        const errors: string[] = [];
        if (!this.identifier || typeof this.identifier !== 'string') {
            errors.push('Username or email is required');
        }
        if (!this.password || typeof this.password !== 'string') {
            errors.push('Password is required and must be a string');
        }
        return errors;
    }
}

export class UserResponseDTO {
    declare id: any;
    declare name: any;
    declare username: any;
    declare email: any;
    declare createdAt: any;

    constructor(user: Record<string, any>) {
        this.id = user._id;
        this.name = user.name;
        this.username = user.username;
        this.email = user.email;
        this.createdAt = user.createdAt;
    }
}

export class BalanceResponseDTO {
    declare id: any;
    declare amount: any;
    declare updatedAt: any;

    constructor(balance: Record<string, any>) {
        this.id = balance._id;
        this.amount = balance.amount;
        this.updatedAt = balance.updatedAt;
    }
}

export class RegisterResponseDTO {
    declare user: UserResponseDTO;
    declare balance: BalanceResponseDTO;

    constructor(user: Record<string, any>, balance: Record<string, any>) {
        this.user = new UserResponseDTO(user);
        this.balance = new BalanceResponseDTO(balance);
    }
}

export class LoginResponseDTO {
    declare token: string;
    declare token_type: string;
    declare user: { id: any; name: any };

    constructor(token: string, user: Record<string, any>) {
        this.token = token;
        this.token_type = 'bearer';
        this.user = {
            id: user._id,
            name: user.name
        };
    }
}

export class AuthCheckResponseDTO {
    declare authorized: boolean;

    constructor(isAuthorized: boolean) {
        this.authorized = isAuthorized;
    }
}

export { BaseResponseDTO };
