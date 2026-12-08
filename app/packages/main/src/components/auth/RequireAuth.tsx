import React from "react";
import { Navigate } from "react-router";

import RequireServerURL from "@components/auth/RequireServerURL";
import { useAuth } from "@components/auth/context";

/**
 * Renders its children only if authenticated, redirecting to the login page otherwise.
 */
const RequireAuth: React.FC<React.PropsWithChildren> = ({ children }) => {
    // Contexts
    const auth = useAuth();

    // Render
    return (
        <RequireServerURL>{auth.getToken() !== null ? children : <Navigate to="/login" replace />}</RequireServerURL>
    );
};

export default RequireAuth;
