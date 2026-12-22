import {
  Document,
  Page,
  Text,
  View,
  Svg,
  Path,
  renderToBuffer,
} from "@react-pdf/renderer";
import qrcode from "qrcode-generator";
import { bodyFont, boldFont } from "./pdfFonts";
import type { Entry } from "@/lib/playbook-record/supervisor-proof";

export function sealedRecordPdf(
  entries: ReadonlyArray<Entry>,
  serial: string,
  origin: string,
) {
  const url = origin + "/api/record/seal?id=" + serial;
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (qr.isDark(y, x)) path += "M" + (x + 4) + " " + (y + 4) + "h1v1h-1z";
  return renderToBuffer(
    <Document title="Digital Scholar Record™ • Verified">
      <Page
        size="LETTER"
        style={{
          padding: 42,
          paddingBottom: 134,
          fontFamily: bodyFont,
          color: "#102840",
          fontSize: 11,
          lineHeight: 1.45,
        }}
      >
        <Text
          fixed
          style={{
            position: "absolute",
            top: 345,
            left: 62,
            fontSize: 46,
            color: "#eaf1f5",
            transform: "rotate(-32deg)",
          }}
        >
          PLAYBOOK • VERIFIED
        </Text>
        <Text
          style={{ fontFamily: boldFont, color: "#985021", letterSpacing: 2 }}
        >
          PLAYBOOK SERIES INC. / OFFICIAL DSR
        </Text>
        <Text style={{ fontFamily: boldFont, fontSize: 24, marginBottom: 14 }}>
          Digital Scholar Record™
        </Text>
        <Text style={{ fontSize: 16, marginBottom: 16 }}>
          {entries[0].name}
        </Text>
        {entries.map((e, i) => (
          <View
            key={i}
            style={{
              marginBottom: 12,
              borderTopWidth: 1,
              borderColor: "#bacbd4",
              paddingTop: 8,
            }}
          >
            <Text style={{ fontFamily: boldFont, color: "#006359" }}>
              ✓ Verified {e.kind} / {i + 1} of {entries.length}
            </Text>
            <Text
              style={{ fontSize: 14, marginBottom: 4, fontFamily: boldFont }}
            >
              {e.title}
            </Text>
            <Text>
              {[
                e.organization,
                e.dates,
                e.hours === null ? "" : e.hours + " hours",
              ]
                .filter(Boolean)
                .join("   •   ")}
            </Text>
            <Text>{e.details}</Text>
          </View>
        ))}
        <Text
          wrap={false}
          style={{
            borderTopWidth: 2,
            paddingTop: 6,
            textAlign: "center",
            fontFamily: boldFont,
          }}
        >
          END OF VERIFIED RECORD
        </Text>
        <View
          fixed
          style={{
            position: "absolute",
            top: 674,
            height: 84,
            left: 42,
            right: 42,
            flexDirection: "row",
            alignItems: "center",
            fontSize: 9,
          }}
        >
          <Svg
            style={{ width: 84, height: 84 }}
            width={84}
            height={84}
            viewBox={"0 0 " + (n + 8) + " " + (n + 8)}
          >
            <Path d={path} fill="#000000" />
          </Svg>
          <View style={{ marginLeft: 10 }}>
            <Text style={{ fontFamily: boldFont, color: "#006359" }}>
              PLAYBOOK SEAL • Digitally signed in the Playbook registry
            </Text>
            <Text>{serial}</Text>
            <Text>
              Scan to check status and match the original PDF at{" "}
              {new URL(origin).hostname}.
            </Text>
          </View>
        </View>
        <Text
          fixed
          style={{ position: "absolute", top: 750, left: 136, fontSize: 10 }}
          render={({ pageNumber, totalPages }) =>
            "Page " + pageNumber + " of " + totalPages
          }
        />
      </Page>
    </Document>,
  );
}
