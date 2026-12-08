export const MATERIALITY_FRACTION = 0.02;

const magnitude = (n: unknown): number => Math.abs(Number(n) || 0);

export const materialityFloor = (...bases: unknown[]): number => Math.max(0, ...bases.map(magnitude)) * MATERIALITY_FRACTION;

export const isMaterial = (amount: unknown, floor: unknown): boolean => {
    const size = magnitude(amount);
    return size > 0 && size >= magnitude(floor);
};
