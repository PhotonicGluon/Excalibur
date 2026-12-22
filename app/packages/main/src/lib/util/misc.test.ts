import { expect, vi } from "vitest";

import { chunk, pluralise, sleep } from "./misc";

describe("sleep", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("should sleep for the given duration", async () => {
        const duration = 1000;
        const sleepPromise = sleep(duration);
        await vi.advanceTimersByTimeAsync(duration);
        await expect(sleepPromise).resolves.toBeUndefined();
    });

    it("should not resolve before the specified duration has passed", async () => {
        const duration = 5000;
        const onResolve = vi.fn();

        // Initial call should not resolve
        sleep(duration).then(onResolve);
        expect(onResolve).not.toHaveBeenCalled();

        // Advancing by `duration - 1` should not resolve
        await vi.advanceTimersByTimeAsync(duration - 1);
        expect(onResolve).not.toHaveBeenCalled();

        // Advancing 1 more millisecond should resolve
        await vi.advanceTimersByTimeAsync(1);
        expect(onResolve).toHaveBeenCalledTimes(1);
    });
});

describe("chunk", () => {
    it("should chunk an array into smaller arrays", () => {
        const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        const chunks = chunk(items, 3);
        expect(chunks).toEqual([[1, 2, 3], [4, 5, 6], [7, 8, 9], [10]]);
    });
});

describe("pluralise", () => {
    it("only adds an 's' when there is not exactly one", () => {
        expect(pluralise(0, "item")).toBe("0 items");
        expect(pluralise(1, "item")).toBe("1 item");
        expect(pluralise(10000, "item")).toBe("10000 items");
    });
});
