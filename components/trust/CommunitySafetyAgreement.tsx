import { COMMUNITY_CONDUCT_PARAGRAPHS, COMMUNITY_POLICY_VERSION } from "@/lib/trust/communityStandards";
export default function CommunitySafetyAgreement() {
 return <section><h3 style={{ marginTop: 0 }}>The Playbook Community Safety Agreement</h3><p style={{overflowWrap:"anywhere"}}>Safety version · {COMMUNITY_POLICY_VERSION}</p>{COMMUNITY_CONDUCT_PARAGRAPHS.map(paragraph=><p key={paragraph}>{paragraph}</p>)}</section>;
}
