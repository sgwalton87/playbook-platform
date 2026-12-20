"use client";

import Link from "next/link";
import { useState } from "react";
import { findWorkspaces } from "@/lib/office/directory";
import styles from "./office.module.css";

export default function Directory() {
  const [query, setQuery] = useState("");
  const matches = findWorkspaces(query);
  return (
    <main className={styles.office}>
      <div className={styles.hero}>
        <div>
          <small>Playbook Series Inc.</small>
          <h1>Back office</h1>
          <p>Choose a workspace to review applications, manage programs or check a release.</p>
        </div>
        <label>
          Find a workspace
          <input type="search" placeholder="Try events or Brand Partner" value={query}
            onChange={event => setQuery(event.target.value)} />
        </label>
      </div>
      <nav className={styles.cards} aria-label="Workspaces">
        {matches.map(([group, title, detail, href]) => (
          <Link href={href} key={href} prefetch={false}>
            <small>{group}</small>
            <strong>{title} <span aria-hidden="true">↗</span></strong>
            <span>{detail}</span>
          </Link>
        ))}
      </nav>
      {!matches.length && <p role="status">No matching workspace. Try another search.</p>}
    </main>
  );
}
