import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";
import { arrowDown, arrowUp } from "ionicons/icons";

import JobEntry, { Job } from "./JobEntry";

describe("<JobEntry />", () => {
    function renderComponent(props: Job, onCancel?: () => void) {
        return render(
            <IonApp>
                <JobEntry {...props} onCancel={onCancel ?? (() => {})} />
            </IonApp>,
        );
    }

    const baseJob: Job = {
        direction: "upload",
        name: "my-file.zip",
        description: "Uploading",
        progress: 0.5,
    };

    it("renders the filename, status, and progress bar", async () => {
        await renderComponent(baseJob);

        await expect.element(page.getByCss("ion-label").filter({ hasText: baseJob.name })).toBeVisible();
        await expect.element(page.getByCss("ion-note").filter({ hasText: baseJob.description })).toBeVisible();
        await expect.element(page.getByCss(".circular-progress-bar")).toBeVisible();
    });

    describe("display different directions", () => {
        it("upload", async () => {
            const job: Job = { ...baseJob, direction: "upload" };
            await renderComponent(job);

            await expect.element(page.getByCss("ion-icon").first()).toHaveAttribute("icon", arrowUp);
        });
        it("download", async () => {
            const job: Job = { ...baseJob, direction: "download" };
            await renderComponent(job);

            await expect.element(page.getByCss("ion-icon").first()).toHaveAttribute("icon", arrowDown);
        });
    });

    it("cancels the job when onCancel is called", async () => {
        const onCancel = vi.fn();
        const job: Job = { ...baseJob, progress: 0.5 };
        await renderComponent(job, onCancel);

        const cancelArea = page.getByCss(".group");
        await expect.element(cancelArea).toBeInTheDocument();
        await cancelArea.click();
        await expect.poll(() => onCancel).toHaveBeenCalled();
    });

    it("displays different descriptions correctly", async () => {
        const job: Job = { ...baseJob, description: "My Custom Description" };
        await renderComponent(job);

        await expect.element(page.getByCss("ion-note").filter({ hasText: "My Custom Description" })).toBeVisible();
    });

    it("truncates a long filename", async () => {
        const longFilename = "this-is-a-very-long-filename-that-should-be-truncated.zip";
        const job: Job = { ...baseJob, name: longFilename };
        await renderComponent(job);

        await expect.element(page.getByCss("ion-label.truncate")).toHaveTextContent(longFilename);
        await expect.element(page.getByCss("ion-label.truncate")).toHaveClass("truncate");
    });

    it("passes the correct progress value to the CircularProgressBar", async () => {
        const job: Job = { ...baseJob, progress: 0.75 };
        await renderComponent(job);

        await expect.element(page.getByCss(".circular-progress-bar")).toHaveAttribute("aria-valuenow", "75");
        await expect.element(page.getByCss(".circular-progress-bar")).toHaveAttribute("aria-label", "In progress");
    });

    it("displays an indeterminate progress bar when progress is null", async () => {
        const job: Job = { ...baseJob, progress: null };
        await renderComponent(job);

        await expect.element(page.getByCss(".circular-progress-bar")).not.toHaveAttribute("aria-valuenow");
    });

    it("displays a green circle when progress is true", async () => {
        const job: Job = { ...baseJob, progress: true };
        await renderComponent(job);

        await expect.element(page.getByCss(".circular-progress-bar")).toHaveAttribute("aria-valuenow", "100");
        await expect.element(page.getByCss(".circular-progress-bar")).toHaveAttribute("aria-label", "Completed");
    });

    it("displays a red circle when progress is false", async () => {
        const job: Job = { ...baseJob, progress: false };
        await renderComponent(job);

        await expect.element(page.getByCss(".circular-progress-bar")).toHaveAttribute("aria-valuenow", "100");
        await expect.element(page.getByCss(".circular-progress-bar")).toHaveAttribute("aria-label", "Failed");
    });
});
