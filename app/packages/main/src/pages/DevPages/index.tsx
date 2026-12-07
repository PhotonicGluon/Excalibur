import React from "react";
import { Redirect, Route } from "react-router";

import { IS_DEV } from "@lib/consts";

import CryptoBenchPage from "./CryptoBenchPage";
import ExEFPage from "./ExEFPage";
import JobsPage from "./JobsPage";
import ModalPage from "./ModalPage";
import TestPage from "./TestPage";

const DevPages: React.FC = () => {
    if (!IS_DEV) {
        return <Redirect from={location.pathname} to="/" />;
    }

    return (
        <>
            <Route path="/dev/test" element={<TestPage />} />
            <Route path="/dev/exef" element={<ExEFPage />} />
            <Route path="/dev/jobs" element={<JobsPage />} />
            <Route path="/dev/modal" element={<ModalPage />} />
            <Route path="/dev/bench" element={<CryptoBenchPage />} />
        </>
    );
};

export default DevPages;
