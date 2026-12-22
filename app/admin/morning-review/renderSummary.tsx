import { Document, Page, Text, View, pdf } from "@react-pdf/renderer";
import type { Report } from "@/lib/morning-review/report";

export function renderSummary({ activity, checkedAt, drafts, items, limited }: Report) {
  const timestamp = new Date(checkedAt).toLocaleString("en-US", {
    timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short",
  });
  const heading = { fontSize: 16, marginTop: 24, marginBottom: 6, color: "#075d56" };
  return pdf(<Document title="Playbook morning review">
    <Page size="LETTER" style={{ padding: 48, fontSize: 11, lineHeight: 1.6, color: "#102840" }}>
      <Text style={{ fontSize: 24, lineHeight: 1.4, marginBottom: 8 }}>Playbook morning review</Text>
      <Text>Checked {timestamp} Pacific</Text>
      <Text style={heading}>GitHub queue / Last 24 hours</Text>
      {activity ? <View>
        <Text>Scheduled {activity.scheduled}    Manual {activity.manual}    Other {activity.other}</Text>
        <Text>In progress {activity.running}    Unsuccessful {activity.failed}</Text>
        {activity.latest && <Text>Latest run #{activity.latest}</Text>}
      </View> : <Text>Run counts unavailable</Text>}
      <Text style={heading}>Review queue{limited ? " (limited view)" : ""}</Text>
      <Text>Open drafts {drafts}</Text>
      {!items.length && <Text>No non-draft changes in this queue.</Text>}
      {items.map(item => <Text key={item.number}>#{item.number}    {item.sha.slice(0, 7)}    {item.status}</Text>)}
      <Text style={{ marginTop: 30 }}>Verify current checks on GitHub before making a release decision.</Text>
    </Page>
  </Document>).toBlob();
}
