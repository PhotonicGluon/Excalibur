import { describe, expect, test, vi } from "vitest";

import { runPool } from "./pool";

describe("runPool", () => {
    test("runs every item", async () => {
        const seen: number[] = [];
        await runPool([1, 2, 3, 4, 5], 2, async (item) => {
            seen.push(item);
        });
        expect(seen.sort()).toEqual([1, 2, 3, 4, 5]);
    });

    test("never runs more than the limit at once", async () => {
        let running = 0;
        let maxRunning = 0;
        await runPool([1, 2, 3, 4, 5, 6, 7], 3, async () => {
            running++;
            maxRunning = Math.max(maxRunning, running);
            await new Promise((resolve) => setTimeout(resolve, 5));
            running--;
        });
        expect(maxRunning).toBe(3);
    });

    test("starts items in order", async () => {
        const started: number[] = [];
        await runPool([1, 2, 3, 4], 1, async (item) => {
            started.push(item);
        });
        expect(started).toEqual([1, 2, 3, 4]);
    });

    test("keeps going after a task rejects", async () => {
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const seen: number[] = [];
        await runPool([1, 2, 3], 1, async (item) => {
            if (item === 2) throw new Error("boom");
            seen.push(item);
        });
        expect(seen).toEqual([1, 3]);
        expect(errorSpy).toHaveBeenCalledOnce();
        errorSpy.mockRestore();
    });

    test("handles an empty list and a zero limit", async () => {
        const task = vi.fn(async () => {});
        await runPool([], 4, task);
        expect(task).not.toHaveBeenCalled();

        await runPool([1, 2], 0, task);
        expect(task).toHaveBeenCalledTimes(2);
    });
});
