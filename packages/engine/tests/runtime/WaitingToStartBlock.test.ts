import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ExecutionContextTestHarness } from '@wod-wiki/lang-harness/harness';
import { BehaviorTestHarness } from '@wod-wiki/lang-harness/harness/BehaviorTestHarness';
import { WaitingToStartBlock } from '../../../lang/src/runtime/blocks/WaitingToStartBlock';
import type { IBehaviorContext } from '../../../lang/src/runtime/contracts/IBehaviorContext';
import {
    ReportOutputBehavior,
    ExitBehavior,
    LabelingBehavior,
    ButtonBehavior
} from '../../../lang/src/runtime/behaviors';

describe('WaitingToStartBlock', () => {

    describe('Behavior Composition', () => {
        let harness: ExecutionContextTestHarness;

        beforeEach(() => {
            harness = new ExecutionContextTestHarness();
        });

        afterEach(() => {
            harness.dispose();
        });

        it('should include all required behaviors', () => {
            const block = new WaitingToStartBlock(harness.runtime);

            expect(block.getBehavior(ReportOutputBehavior)).toBeDefined();
            expect(block.getBehavior(LabelingBehavior)).toBeDefined();
            expect(block.getBehavior(ButtonBehavior)).toBeDefined();
            expect(block.getBehavior(ExitBehavior)).toBeDefined();
        });

        it('should set correct block type and label', () => {
            const block = new WaitingToStartBlock(harness.runtime);

            expect(block.blockType).toBe('WaitingToStart');
            expect(block.label).toBe('Ready to Start');
        });

        it('should have no source IDs', () => {
            const block = new WaitingToStartBlock(harness.runtime);

            expect(block.sourceIds).toEqual([]);
        });
    });

    describe('Lifecycle', () => {
        let harness: BehaviorTestHarness;

        beforeEach(() => {
            harness = new BehaviorTestHarness()
                .withClock(new Date('2024-01-01T12:00:00Z'));
        });

        afterEach(() => {
            harness?.dispose();
        });

        it('should mount without errors', () => {
            const block = new WaitingToStartBlock(harness.runtime);

            harness.push(block);

            expect(() => harness.mount()).not.toThrow();
        });

        it('should have WaitingToStart block type on stack after mount', () => {
            const block = new WaitingToStartBlock(harness.runtime);

            harness.push(block);
            harness.mount();

            expect(harness.currentBlock).toBeDefined();
            expect(harness.currentBlock!.blockType).toBe('WaitingToStart');
        });

        it('should NOT auto-complete on mount', () => {
            const block = new WaitingToStartBlock(harness.runtime);

            harness.push(block);
            harness.mount();

            expect(block.isComplete).toBe(false);
        });

        it('should mark complete and pop on next()', () => {
            const block = new WaitingToStartBlock(harness.runtime);

            harness.push(block);
            harness.mount();

            // Simulate user clicking "Start"
            harness.next();

            expect(block.isComplete).toBe(true);
        });

        it('should be disposable without errors', () => {
            const block = new WaitingToStartBlock(harness.runtime);

            harness.push(block);
            harness.mount();

            expect(() => harness.unmount()).not.toThrow();
        });

        it('should NOT emit a segment on mount, and still write result memory on unmount (WW-370)', () => {
            const block = new WaitingToStartBlock(harness.runtime);
            const behavior = block.getBehavior(ReportOutputBehavior)!;
            const emittedSegments: unknown[] = [];
            const resultMemory: unknown[][] = [];
            const ctx = {
                block,
                clock: { currentDate: new Date('2024-01-01T12:00:10Z') },
                emitOutput: (type: string, metrics: unknown[]) => {
                    if (type === 'segment') emittedSegments.push(metrics);
                },
                getMemoryByTag: (tag: string) => block.getMemoryByTag(tag),
                pushMemory: (_tag: string, metrics: unknown[]) => { resultMemory.push(metrics); },
                updateMemory: () => {},
            } as unknown as IBehaviorContext;

            behavior.onMount(ctx);
            expect(emittedSegments).toHaveLength(0);

            behavior.onUnmount(ctx);
            expect(resultMemory.length).toBeGreaterThan(0);
        });
    });

    describe('Static buildBehaviors', () => {
        it('should return correct behavior count', () => {
            const behaviors = WaitingToStartBlock.buildBehaviors();

            // Expected: Segment(1) + Display(1) + Button(1) + LeafExit(1) = 4
            expect(behaviors.length).toBe(4);
        });
    });
});
