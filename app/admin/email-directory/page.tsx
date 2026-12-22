import Link from "next/link";
import EmailDirectory from "@/components/founder/EmailDirectory";

export default function StaffEmailDirectory() {
  return <main style={{maxWidth:1120, margin:"auto", padding:16}}>
    <Link href="/admin?area=communications">← Communications &amp; email</Link>
    <h1>Staff training</h1>
    <EmailDirectory />
  </main>;
}
