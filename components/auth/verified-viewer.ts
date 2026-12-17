"use client";

import { createContext } from "react";

/** The account verified by SessionGuard for the current private route. */
export const VerifiedViewerContext = createContext<string | null>(null);
