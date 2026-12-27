import { describe, it, expect } from 'vitest';
import { goalPatch } from './goals';

const goal = { description: 'Laptop', price: 1500, savedAmount: 400.5, achieve: 0 };
const edit = (over) => ({ description: 'Laptop', price: 1500, savedAmount: 400.5, ...over });

describe('goalPatch', () => {
  it('sends only what changed', () => {
    expect(goalPatch(goal, edit())).toEqual({});
    expect(goalPatch(goal, edit({ description: ' New laptop ' }))).toEqual({ description: 'New laptop' });
    expect(goalPatch(goal, edit({ savedAmount: 0 }))).toEqual({ savedAmount: 0 });
  });

  it('marks a goal done when either amount reaches the target', () => {
    expect(goalPatch(goal, edit({ savedAmount: 1500 }))).toEqual({ savedAmount: 1500, achieve: 1 });
    expect(goalPatch(goal, edit({ price: 400 }))).toEqual({ price: 400, achieve: 1 });
  });

  it('reopens a funded goal that falls below its target', () => {
    const funded = { ...goal, savedAmount: 1500, achieve: 1 };
    expect(goalPatch(funded, edit({ savedAmount: 900 }))).toEqual({ savedAmount: 900, achieve: 0 });
    expect(goalPatch(funded, edit({ savedAmount: 1500, price: 2000 }))).toEqual({ price: 2000, achieve: 0 });
  });

  it('judges a target against the newest saved amount, without sending it', () => {
    const newest = { ...goal, savedAmount: 900.5 };
    expect(goalPatch(goal, edit({ description: 'Work laptop' }), newest)).toEqual({ description: 'Work laptop' });
    expect(goalPatch(goal, edit({ price: 800 }), newest)).toEqual({ price: 800, achieve: 1 });
  });

  it('leaves a goal marked done by hand as it is', () => {
    expect(goalPatch({ ...goal, achieve: 1 }, edit({ savedAmount: 500 }))).toEqual({ savedAmount: 500 });
  });
});
