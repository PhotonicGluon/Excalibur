/**
 * Runs `task()` over every item, with at most `limit` tasks running at any one time.
 *
 * Tasks are expected to handle their own errors; a rejection from one does not stop the others.
 *
 * @param items the items to process, started in order
 * @param limit maximum number of concurrent tasks
 * @param task the task to run for each item
 * @returns a promise which resolves when every task has settled
 */
export async function runPool<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
    let next = 0;
    const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
        while (next < items.length) {
            const item = items[next++];
            try {
                await task(item);
            } catch (e) {
                console.error(e);
            }
        }
    });
    await Promise.all(runners);
}
