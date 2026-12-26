import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { Document, Font, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { requireUser } from "@/lib/supabase/server";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { parsePacketDraft, type PacketDraft } from "@/lib/opportunity-toolkit/packetDraft";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers });
const denied = () => fail(403, "Reopen the toolkit with your active learner account.");
const invalid = () => fail(400, "Check your name, purpose and included sections.");
const limit = 65536;
Font.register({family: "PacketUnicode", src: join(process.cwd(), "public/fonts/unifont.ttf")});

function PortfolioDocument({draft}: {draft: PacketDraft}) {
  const rows = [...draft.sections];
  if (draft.goals) rows.push({title: "My goals", text: draft.goals});
  if (draft.proudMoments) rows.push({title: "What I am proud of", text: draft.proudMoments});
  const unicode = /[^\x20-\x7e\n]/u.test([draft.scholarName, draft.headline, ...rows.map(row => row.text)].join(""));
  const fontFamily = unicode ? ["Helvetica", "PacketUnicode"] : "Helvetica";
  return (
    <Document title="Personal portfolio draft">
      <Page size="LETTER" style={{padding: 42, paddingBottom: 64, fontFamily, color: "#102A45", fontSize: 11}}>
        <View style={{backgroundColor: "#102A45", padding: 18, borderTop: "4px solid #FF973D"}}>
          <Text style={{fontSize: 10, color: "#FFC382"}}>PLAYBOOK   /   {draft.targetUse.toUpperCase()} PORTFOLIO</Text>
          <Text style={{fontSize: 23, color: "white", marginVertical: 8}}>{draft.scholarName}</Text>
          {draft.headline && <Text style={{color: "white"}}>{draft.headline}</Text>}
        </View>
        {rows.map(row => <View key={row.title}>
          <Text minPresenceAhead={32} style={{color: "#086454", fontSize: 15, marginTop: 18, marginBottom: 6}}>{row.title}</Text>
          <Text style={{lineHeight: 1.45}}>{row.text}</Text>
        </View>)}
        <Text fixed style={{position: "absolute", left: 42, bottom: 26, color: "#536881", fontSize: 9}}
          render={({pageNumber,totalPages}) => "Personal draft   /   Unverified   /   Review before sharing     " + pageNumber + " of " + totalPages}/>
      </Page>
    </Document>
  );
}

function renderPacket(draft: PacketDraft) {
  return renderToBuffer(<PortfolioDocument draft={draft}/>);
}

export async function POST(req: NextRequest) {
  try {
    const { user, supabase } = await requireUser();
    if (!user) return fail(401, "Sign in to download your portfolio.");
    if (req.nextUrl.search) return invalid();
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return fail(415, "Use the portfolio form.");
    }
    const reader = req.body?.getReader();
    if (!reader) return invalid();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        return fail(413, "Shorten your portfolio and try again.");
      }
      chunks.push(value);
    }
    let draft: PacketDraft | null;
    try {
      draft = parsePacketDraft(JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(Buffer.concat(chunks))));
    } catch { return invalid(); }
    if (!draft) return invalid();
    if (draft.scholarId !== user.id) return denied();
    const check = () => requireLearnerAuthority(supabase, user.id, {
      requireOnboarding: true, requireActiveOwner: true,
    }).catch(() => null);
    const pathway = await check();
    if (!pathway) return denied();
    const buffer = await renderPacket(draft);
    if (await check() !== pathway) return denied();
    return new Response(new Uint8Array(buffer), { headers: {
      ...headers,
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="Playbook-Portfolio.pdf"',
    } });
  } catch {
    return fail(503, "Your PDF could not be prepared. Keep this tab open and try again.");
  }
}
