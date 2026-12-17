import { PlaybookHero, PlaybookPage } from "@/components/ui";
import { requireUser } from "@/lib/supabase/server";
import ReviewForm from "./ReviewForm";

export default async function RecordPublicationReviewPage() {
  const { user, supabase } = await requireUser();
  const result = user ? await supabase.rpc("can_review_record_publication") : null;
  const eligible: unknown = result?.data;
  return <PlaybookPage>
    <PlaybookHero eyebrow="Verification Review Center" title="Public Record review" />
    {eligible === true ? <ReviewForm /> : <p>Active verification reviewer access is required.</p>}
  </PlaybookPage>;
}
