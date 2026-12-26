import { createClient } from "@supabase/supabase-js";
import { createPrivateKey, createPublicKey } from "node:crypto";
import {
  authenticDigest,
  issueRecord,
  verifiedEntry,
  type State,
} from "./supervisor-proof";
import { sealedRecordPdf } from "@/lib/scholar/sealedRecordPdf";

export type Row = State & { token: string | null; until: number | null };
type Registry = {
  owner: string;
  states: Row[];
  receipt: {
    serial: string;
    fileHash: string;
    signature: string;
    issuedAt: number;
  };
};
export function sealStore() {
  const origin = process.env.DSR_ORIGIN ?? "";
  if (
    process.env.DSR_ENABLED !== "true" ||
    !origin ||
    new URL(origin).origin !== origin ||
    !origin.startsWith("https://") ||
    (process.env.VERCEL && process.env.VERCEL_ENV !== "production")
  )
    throw new Error("Sealing disabled");
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  async function exchange<T>(
    op: string,
    actor: string | null,
    payload: object = {},
  ): Promise<T> {
    const { data, error } = await db.rpc("dsr_exchange", {
      op,
      actor,
      payload,
    });
    if (error || !data) throw new Error("Request no longer available");
    return data as T;
  }
  const list = (owner: string) => exchange<Row[]>("list", owner);
  const publicKey = () =>
    createPublicKey(
      process.env.DSR_SIGNING_PUBLIC_KEY!.replaceAll("\\n", "\n"),
    );
  async function check(serial: string) {
    const { owner, states, receipt } = await exchange<Registry>(
      "lookup",
      null,
      { serial },
    );
    if (
      receipt.serial !== serial ||
      !authenticDigest(
        owner,
        states,
        receipt.fileHash,
        { ...receipt, revoked: false },
        publicKey(),
        Date.now(),
      )
    )
      throw new Error("Invalid proof");
    return receipt.fileHash;
  }
  async function seal(
    owner: string,
    expected: string[],
    stillAllowed: () => Promise<boolean>,
  ) {
    let current: Row[] = [];
    const read = async () => {
      current = (await list(owner)).filter((s) =>
        verifiedEntry(s, owner, Date.now()),
      );
      if (
        JSON.stringify(current.map((s) => s.receipt?.digest)) !==
        JSON.stringify(expected)
      )
        throw new Error("Review entries again");
      return current;
    };
    const key = createPrivateKey(
      process.env.DSR_SIGNING_PRIVATE_KEY!.replaceAll("\\n", "\n"),
    );
    const { bytes, receipt } = await issueRecord(
      owner,
      read,
      key,
      (entries, id) => sealedRecordPdf(entries, id, origin),
    );
    if (
      !authenticDigest(
        owner,
        current,
        receipt.fileHash,
        { ...receipt, revoked: false },
        publicKey(),
        Date.now(),
      )
    )
      throw new Error("Signing unavailable");
    // Rendering can outlive the learner's original permission.
    if (!(await stillAllowed())) return null;
    await exchange("register", owner, { states: current, receipt });
    await check(receipt.serial);
    return bytes;
  }
  return { origin, exchange, list, seal, check };
}
