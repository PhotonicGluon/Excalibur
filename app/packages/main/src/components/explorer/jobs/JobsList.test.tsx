import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import { Job } from "./JobEntry";
import JobsList from "./JobsList";
import { jobsContext } from "./context";

describe("<JobsList />", () => {
    function renderComponent(props: { jobs: Map<string, Job> }, onCancelJob?: () => void) {
        return render(
            <IonApp>
                <jobsContext.Provider
                    value={{
                        jobs: props.jobs ?? new Map(),
                        addJob: (_id: string, _job: Job) => {},
                        getJob: (_id: string) => {
                            return { id: _id, name: "", description: "", progress: 0, direction: "upload" };
                        },
                        updateJob: (_id: string, _newStatus: string, _newProgress?: number | null) => {},
                        updateProgress: (_id: string, _newProgress: number | null) => {},
                        cancelJob: onCancelJob ?? (() => {}),
                        deleteJob: (_id: string) => {},
                        clearComplete: () => {},
                    }}
                >
                    <JobsList />
                </jobsContext.Provider>
            </IonApp>,
        );
    }

    const entries = () => page.getByCss("div.flex-col > *");

    it("renders the 'No active jobs' message when the jobs map is empty", async () => {
        const jobs = new Map<string, Job>();
        await renderComponent({ jobs });

        await expect.element(page.getByText("No active jobs")).toBeVisible();
    });

    it("does not render the 'No active jobs' message when there are jobs", async () => {
        const jobs = new Map<string, Job>([
            ["job1", { name: "file1.txt", direction: "upload", description: "Uploading", progress: 0.25 }],
        ]);
        await renderComponent({ jobs });

        await expect.element(page.getByText("No active jobs")).not.toBeInTheDocument();
    });

    it("renders a list of JobEntry components when jobs are provided", async () => {
        const jobs = new Map<string, Job>([
            ["job1", { name: "file1.txt", direction: "upload", description: "Uploading", progress: 0.25 }],
            ["job2", { name: "image.png", direction: "upload", description: "Processing", progress: 0.8 }],
            ["job3", { name: "archive.zip", direction: "upload", description: "Complete", progress: true }],
        ]);

        await renderComponent({ jobs });

        await expect.element(page.getByText(jobs.get("job1")!.name)).toBeVisible();
        await expect.element(page.getByText(jobs.get("job2")!.name)).toBeVisible();
        await expect.element(page.getByText(jobs.get("job3")!.name)).toBeVisible();
        await expect.poll(() => entries().elements().length).toBe(3);
    });

    it("renders a single job entry correctly", async () => {
        const jobs = new Map<string, Job>([
            ["single-job", { name: "document.pdf", direction: "download", description: "Downloading", progress: 0.6 }],
        ]);
        await renderComponent({ jobs });

        await expect.element(page.getByText("document.pdf")).toBeVisible();
        await expect.element(page.getByText("Downloading")).toBeVisible();
        await expect.element(page.getByCss(".circular-progress-bar")).toHaveAttribute("aria-valuenow", "60");
        await expect.poll(() => entries().elements().length).toBe(1);
    });

    it("renders jobs that completed earlier first", async () => {
        const done = { direction: "upload", description: "Complete", progress: true } as const;
        const jobs = new Map<string, Job>([
            ["job_late", { ...done, name: "late", finishedAt: 2000 }],
            ["job_early", { ...done, name: "early", finishedAt: 1000 }],
        ]);
        await renderComponent({ jobs });

        await expect.element(entries().nth(0).getByText("early")).toBeVisible();
        await expect.element(entries().nth(1).getByText("late")).toBeVisible();
    });

    it("renders jobs in the correct order", async () => {
        const jobs = new Map<string, Job>([
            ["job_fail1", { name: "fail1", direction: "upload", description: "Failed", progress: false }],
            ["job_succ1", { name: "succ1", direction: "upload", description: "Complete", progress: true }],
            ["job_prog1", { name: "prog1", direction: "upload", description: "Thinking", progress: 0.25 }],
            ["job_prog2", { name: "prog2", direction: "upload", description: "Processing", progress: 0.8 }],
            ["job_fail2", { name: "fail2", direction: "upload", description: "Failed", progress: false }],
            ["job_succ2", { name: "succ2", direction: "upload", description: "Complete", progress: true }],
            ["job_pend", { name: "pend", direction: "upload", description: "Loading", progress: null }],
        ]);
        const correctOrder = ["prog1", "prog2", "pend", "fail1", "fail2", "succ1", "succ2"];
        await renderComponent({ jobs });

        await expect.poll(() => entries().elements().length).toBe(7);
        for (let i = 0; i < 7; i++) {
            await expect.element(entries().nth(i).getByText(correctOrder[i])).toBeVisible();
        }
    });
});
