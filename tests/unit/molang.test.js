import { describe, expect, it } from 'vitest';
import { compileMolang, evaluate } from '../../src/engine/bedrock/molang.js';

const run = (src, ctx = { animTime: 0, lifeTime: 0 }) => evaluate(compileMolang(src), ctx);

describe('Molang subset', () => {
  it('keeps plain numbers as numbers', () => {
    expect(compileMolang(12.5)).toBe(12.5);
    expect(compileMolang('-4')).toBe(-4);
    expect(compileMolang(' .5 ')).toBe(0.5);
  });

  it('follows arithmetic precedence, unary minus and parentheses', () => {
    expect(run('1+2*3')).toBe(7);
    expect(run('(1+2)*3')).toBe(9);
    expect(run('8/2/2')).toBe(2);
    expect(run('2*-3')).toBe(-6);
    expect(run('-(2+3)*-1')).toBe(5);
    expect(run('1.5f*2')).toBe(3);
  });

  it('does trigonometry in degrees, as Bedrock does', () => {
    expect(run('math.sin(90)')).toBeCloseTo(1);
    expect(run('math.cos(180)')).toBeCloseTo(-1);
    expect(run('math.atan2(1, 1)')).toBeCloseTo(45);
  });

  it('reads the animation clock under both spellings, in any case', () => {
    const ctx = { animTime: 0.25, lifeTime: 3 };
    expect(run('5+1*math.sin(q.anim_time*90*4)', ctx)).toBeCloseTo(5 + Math.sin(Math.PI / 2));
    expect(run('Query.Anim_Time*2', ctx)).toBe(0.5);
    expect(run('query.life_time', ctx)).toBe(3);
  });

  it('has the helpers Cobblemon animations use', () => {
    expect(run('math.clamp(5, 0, 2)')).toBe(2);
    expect(run('math.clamp(-5, 0, 2)')).toBe(0);
    expect(run('math.mod(7, 3)')).toBe(1);
    expect(run('math.lerp(10, 20, 0.25)')).toBe(12.5);
    expect(run('math.pi')).toBeCloseTo(Math.PI);
  });

  it('reads unknown queries and variables as 0, like Bedrock', () => {
    expect(run('q.is_on_ground + v.speed + 1')).toBe(1);
  });

  it('rejects anything outside the subset instead of running it', () => {
    for (const bad of ['math.sin(90)*', 'alert(1)', 'constructor', 'math.sin(', '1;2', "'a'", 'a = 1', 'x[0]']) {
      expect(() => compileMolang(bad), bad).toThrow(/Molang/);
    }
  });
});
