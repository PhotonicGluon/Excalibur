import React from "react";
import { Navigate } from "react-router";

import { useAuth } from "@components/auth/context";

/**
 * Renders its children only if the server URL is known, redirecting to the server choice page otherwise.
 */
const RequireServerURL: React.FC<React.PropsWithChildren> = ({ children }) => {
    // Contexts
    const auth = useAuth();

    // Render
    return auth.serverInfo !== null ? children : <Navigate to="/server-choice" replace />;
};

export default RequireServerURL;
