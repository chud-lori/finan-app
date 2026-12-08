import { BaseRequestDTO, BaseResponseDTO } from './base.dto';
import { sanitizeText } from './transaction.dto';
import InsightDismissal from '../models/insightDismissal.model';

// The model attaches these as statics, which Mongoose's own types do not carry through.
const { DISMISSIBLE_KINDS, DISMISS_REASONS, MAX_SUBJECT_LENGTH } = InsightDismissal as any;

const normalizeSubject = (value: any) =>
    typeof value === 'string' ? sanitizeText(value).toLowerCase() : null;

export class DismissInsightRequestDTO extends BaseRequestDTO {
    declare kind: any;
    declare subject: any;
    declare reason: any;

    constructor(data: Record<string, any>) {
        super(data);
        this.kind    = data.kind;
        this.subject = normalizeSubject(data.subject);
        this.reason  = data.reason;
    }

    validate(): string[] {
        const errors: string[] = [];
        if (!DISMISSIBLE_KINDS.includes(this.kind)) {
            errors.push(`kind must be one of: ${DISMISSIBLE_KINDS.join(', ')}`);
        }
        if (!this.subject || this.subject.length > MAX_SUBJECT_LENGTH) {
            errors.push(`subject is required and must be at most ${MAX_SUBJECT_LENGTH} characters`);
        }
        if (!DISMISS_REASONS.includes(this.reason)) {
            errors.push(`reason must be one of: ${DISMISS_REASONS.join(', ')}`);
        }
        return errors;
    }
}

export class InsightDismissalResponseDTO {
    declare id: any;
    declare kind: any;
    declare subject: any;
    declare reason: any;
    declare dismissedAt: any;
    declare expiresAt: any;

    constructor(doc: Record<string, any>) {
        this.id          = doc._id;
        this.kind        = doc.kind;
        this.subject     = doc.subject;
        this.reason      = doc.reason;
        this.dismissedAt = doc.updatedAt;
        this.expiresAt   = doc.expiresAt;
    }
}

export { BaseResponseDTO };
