"use client";

import { createContext } from "react";

// Set only after the layout has checked the private Record for this identity.
export const RecordOwner = createContext<{id:string; hide:()=>void} | null>(null);
