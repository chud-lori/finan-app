// @ts-check
const MATERIALITY_FRACTION = 0.02;

/** @param {unknown} n @returns {number} */
const magnitude = (n) => Math.abs(Number(n) || 0);

/** @param {...unknown} bases @returns {number} */
const materialityFloor = (...bases) => Math.max(0, ...bases.map(magnitude)) * MATERIALITY_FRACTION;

/** @param {unknown} amount @param {unknown} floor @returns {boolean} */
const isMaterial = (amount, floor) => {
    const size = magnitude(amount);
    return size > 0 && size >= magnitude(floor);
};

module.exports = { MATERIALITY_FRACTION, materialityFloor, isMaterial };
