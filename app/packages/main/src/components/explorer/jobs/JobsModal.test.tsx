import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import { Job } from "./JobEntry";
import JobsModal from "./JobsModal";
import { jobsContext } from "./context";

describe("<JobsModal />", () => {
    function renderComponent(
        props: { jobs: Map<string, Job> },
        isShown: boolean,
        setIsShown: React.Dispatch<React.SetStateAction<boolean>>,
    ) {
        return render(
            <IonApp>
                <jobsContext.Provider
                    value={{
                        jobs: props.jobs,
                        addJob: (_id: string, _job: Job) => {},
                        getJob: (_id: string) => {
                            return { id: _id, name: "", description: "", progress: 0, direction: "upload" };
                        },
                        updateJob: (_id: string, _newStatus: string, _newProgress?: number | null) => {},
                        updateProgress: (_id: string, _newProgress: number | null) => {},
                        cancelJob: () => {},
                        deleteJob: (_id: string) => {},
                        clearComplete: () => {},
                    }}
                >
                    <JobsModal isShown={isShown} setIsShown={setIsShown} />
                    <style>
                        {`
                        ion-modal ion-content {
                            min-height: 50vh;
                        }
                    `}
                    </style>
                </jobsContext.Provider>
            </IonApp>,
        );
    }

    it("renders no jobs correctly", async () => {
        const jobs = new Map<string, Job>();
        await renderComponent({ jobs }, true, () => {});

        await expect.element(page.getByCss("ion-modal ion-title").getByText("No Jobs")).toBeVisible();
        await page.getByCss("ion-button[aria-label='Expand Modal']").click();
        await expect.element(page.getByCss("ion-modal ion-content").getByText("No active jobs")).toBeVisible();
    });

    describe("renders jobs correctly", () => {
        for (let completed = 0; completed <= 2; completed++) {
            for (let failed = 0; failed <= 2; failed++) {
                for (let pending = 0; pending <= 2; pending++) {
                    const numJobs = completed + failed + pending;
                    if (numJobs === 0) {
                        continue;
                    }

                    const pieces = [];
                    if (pending > 0) {
                        pieces.push(`${pending} Pending`);
                    }
                    if (completed > 0) {
                        pieces.push(`${completed} Done`);
                    }
                    if (failed > 0) {
                        pieces.push(`${failed} Failed`);
                    }
                    const expectedText = pieces.join(", ");

                    it(expectedText, async () => {
                        const jobs = new Map<string, Job>();

                        for (let i = 0; i < numJobs; i++) {
                            let progress;
                            if (i < completed) {
                                progress = true;
                            } else if (i < completed + failed) {
                                progress = false;
                            } else {
                                progress = 0.5;
                            }

                            jobs.set(`job-${i}`, {
                                name: `Job ${i}`,
                                description: `Description ${i}`,
                                progress,
                                direction: "upload",
                            });
                        }

                        await renderComponent({ jobs }, true, () => {});
                        await expect
                            .element(page.getByCss("ion-modal ion-title").getByText(expectedText))
                            .toBeVisible();
                    });
                }
            }
        }
    });
});
