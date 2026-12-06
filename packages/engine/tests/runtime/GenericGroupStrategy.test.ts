import { describe, it, expect } from 'vitest';
import { apply, makeStatement, stubRuntime } from '@wod-wiki/lang-harness/harness/StrategyTestHarness';
import { MetricType } from '@bitcobblers/wod-wiki-core';
import { GenericGroupStrategy } from '../../../lang/src/runtime/compiler/strategies/components/GenericGroupStrategy';
import {
    LabelingBehavior,
    MetricPromotionBehavior,
    CountdownTimerBehavior,
    CountupTimerBehavior,
} from '../../../lang/src/runtime/behaviors';

const runtime = stubRuntime();

describe('GenericGroupStrategy', () => {
    const strategy = new GenericGroupStrategy();

    describe('match', () => {
        it('returns true when statements have children but no timer and no rounds', () => {
            const stmts = [makeStatement([], { children: [[1]] })];
            expect(strategy.match(stmts, runtime)).toBe(true);
        });
        it('returns false when there are no children', () => {
            const stmts = [makeStatement([])];
            expect(strategy.match(stmts, runtime)).toBe(false);
        });
        it('returns false when a timer is present', () => {
            const stmts = [
                makeStatement([{ type: MetricType.Duration, value: 300_000, origin: 'parser' }], { children: [[1]] }),
            ];
            expect(strategy.match(stmts, runtime)).toBe(false);
        });
        it('returns false when rounds are present', () => {
            const stmts = [
                makeStatement([{ type: MetricType.Rounds, value: 3, origin: 'parser' }], { children: [[1]] }),
            ];
            expect(strategy.match(stmts, runtime)).toBe(false);
        });
    });

    describe('apply', () => {
        it('sets blockType to Group and adds LabelingBehavior', () => {
            const stmts = [makeStatement([], { children: [[1]] })];
            const result = apply(strategy, stmts, runtime);
            expect(result.blockType).toBe('Group');
            expect(result.hasBehavior(LabelingBehavior)).toBe(true);
        });
        it('adds MetricPromotionBehavior when resistance is present', () => {
            const stmts = [
                makeStatement([{ type: MetricType.Resistance, value: 135, origin: 'parser' }], { children: [[1]] }),
            ];
            const result = apply(strategy, stmts, runtime);
            expect(result.hasBehavior(MetricPromotionBehavior)).toBe(true);
        });
        it('adds MetricPromotionBehavior when distance is present', () => {
            const stmts = [
                makeStatement([{ type: MetricType.Distance, value: 400, origin: 'parser' }], { children: [[1]] }),
            ];
            const result = apply(strategy, stmts, runtime);
            expect(result.hasBehavior(MetricPromotionBehavior)).toBe(true);
        });
        it('does not add timer or repeater behaviors', () => {
            const stmts = [makeStatement([], { children: [[1]] })];
            const result = apply(strategy, stmts, runtime);
            expect(result.hasBehavior(CountdownTimerBehavior)).toBe(false);
            expect(result.hasBehavior(CountupTimerBehavior)).toBe(false);
            expect(result.matched).toBe(true);
        });
        it('promotes header Rep metrics via fallbackOnly MetricPromotionBehavior without leaking Rep onto parent fragments', () => {
            const stmts = [
                makeStatement([{ type: MetricType.Rep, value: 21, image: '21', origin: 'parser' }], { children: [[1]] }),
            ];
            const result = apply(strategy, stmts, runtime);
            const promo = result.getBehavior(MetricPromotionBehavior);
            expect(promo).toBeDefined();
            expect(promo?.repScheme).toEqual([21]);
            // Parent fragments must not carry Rep(21) or child + parent double-count reps.
            const parentReps = result.fragments.flat().filter((m) => m.type === MetricType.Rep);
            expect(parentReps).toHaveLength(0);
        });
    });
});
