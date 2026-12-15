// Proposed event names. Only workshop previews are wired in the rehearsal.
const entries=[];
function group(category,audience,replyToType,rows){
 for(const [event,subject,headline,body,next,guard] of rows)
  entries.push(Object.freeze({category,audience,replyToType,event,subject,headline,body,next,guard,version:1,status:'draft'}));
}
group('Community workshops','Host organization','onboarding',[
 ['workshop.invited','Let’s plan {title} together','Bring Playbook to your community.','We’d love to lead {title} with you. Families will get time to ask questions, practice together and choose a next step they can try at home.','Use the private link below to submit one fee per workshop or one honorarium for the entire series. Please don’t email an amount. We’ll email our decision. A signed agreement confirms the booking.','Verified host contact and outreach permission'],
 ['workshop.approved','We accept your offer for {title}','Let’s take the next step.','We accept your proposed {amount} for {title}. Thank you for making time for your community.','We’ll follow up with an agreement. A signed copy confirms the booking. No payment is due now.','Approved decision on the exact submitted amount'],
 ['workshop.declined','An update on your offer for {title}','Thank you for inviting us.','We’re unable to accept your proposed {amount} for {title}. We appreciate the work you’re doing for families.','No action is needed. We hope there’s an opportunity to work together in the future.','Final declined decision'],
 ['workshop.confirmed','Your workshop is confirmed','We’re on the calendar.','Both parties have signed the agreement for {title}. Please share the event details with your team.','Reply if the venue, access needs or primary contact changes.','Current signed agreement and confirmed schedule']
]);
group('Events','Participant','support',[
 ['event.registered','Your place at {title}','You’re on the list.','We received your registration for {title}. Registration reserves your place. Check in when you arrive so the facilitator can record your attendance.','Open your event details in Playbook to review the time and location.','Confirmed registration and active event'],
 ['event.reminder','Coming up soon · {title}','Make a plan to join us.','We’re looking forward to seeing you at {title}. Bring your questions and something to take notes with.','Check your event details for the latest start time and instructions.','Upcoming event, opted into reminders, no cancellations'],
 ['event.changed','The details for {title} changed','Please check the updated plan.','The organizer changed the details for {title}. Your previous calendar entry may be out of date.','Review the new details in Playbook before traveling or joining online.','New published schedule revision and active registration'],
 ['event.cancelled','{title} has been canceled','A change of plans.','We’re sorry we won’t be able to meet for {title} as scheduled. Thank you for setting aside the time.','Remove this event from your calendar. No check-in is needed.','Confirmed cancellation and affected registration'],
 ['event.attended','Thank you for joining {title}','What will you try first?','Thanks for joining us for {title}. Pick one idea from the workshop and give it a try this week.','Sign in to revisit the activity. Reply if you need help finding a resource.','Verified attendance and current follow-up consent'],
 ['event.missed','Resources from {title}','Catch up when you’re ready.','We’d like you to have the resources from {title}, even if you weren’t able to attend.','Reply to ask about the next session or request the materials.','Closed roster, verified absence and current follow-up consent']
]);
group('Agreement & billing','Authorized partner contact','onboarding',[
 ['agreement.ready','Your agreement is ready for review','Please check the details.','We prepared the agreement for {title}. Please check the scope, dates, payment terms and organization name.','Use the agreed secure signing process. Let us know if anything needs a correction before signing.','Authorized signer and reviewed contract revision'],
 ['agreement.signed','Agreement complete · {title}','Both signatures are in.','The agreement for {title} has been signed. Thank you for partnering with Playbook Series Inc.','Keep your executed copy and confirm your program contact.','Both signatures verified against the latest revision'],
 ['invoice.issued','Your Playbook invoice is ready','An invoice is available.','We issued an invoice for the services in your signed agreement.','Use your established billing portal to check the amount and due date. Never send banking details by email.','Finance-approved issued invoice and verified billing contact. Suppress duplicate provider mail'],
 ['invoice.reminder','A reminder about your Playbook invoice','Please check the balance.','Our records show an open balance on a Playbook invoice. A recent payment may still be processing.','Check the billing portal before making a payment. Contact us if the balance looks incorrect.','Reconciled outstanding balance, no pending payment, dispute or hold'],
 ['payment.received','Your payment was recorded','Thank you for your payment.','We recorded a payment against your invoice. This notice does not certify that the full balance has been paid.','Review your updated balance in the billing portal.','Reconciled receipt, no reversal, one notice per receipt']
]);
group('Scholar support','Scholar','support',[
 ['account.ready','Welcome to Playbook','Start with one goal.','Think about one thing you want to accomplish this year. You can come back to your plan as it changes.','Sign in to Playbook and choose Start Here.','Active verified account'],
 ['support.requested','We received your request','Your request is in the queue.','You can follow your request in Playbook. You don’t need to submit it again.','Check your support page for an update or withdraw your request if you no longer need help.','Consented request accepted by staffed queue'],
 ['support.unavailable','Your support options','Here’s another way to get help.','No navigator is available right now. Your request has not been assigned.','Ask your school counselor privately or try the support page again later.','Verified unstaffed status and communication consent'],
 ['support.assigned','Your Playbook support update','Someone is ready to help.','A team member has accepted your request. Your conversation stays inside Playbook.','Sign in to see the next step. Keep personal information out of email.','Accepted assignment and current learner access'],
 ['message.received','A new message in Playbook','You have a new message.','Someone in your support network has sent you a message.','Sign in to read it privately.','Active relationship, allowed notification preferences and recipient access'],
 ['action.assigned','A new task in Playbook','Your next step is ready.','A task has been added to your plan.','Sign in and review the details before deciding how to proceed.','Current authorized assignee and notification preferences']
]);
group('Learning','Scholar','support',[
 ['course.enrolled','Ready to learn?','Start your first lesson.','Your course is ready. You can work at your own pace and come back to your next available lesson.','Open Courses in Playbook and choose your course.','Confirmed enrollment and published course'],
 ['course.completed','You finished your course','Take a moment to celebrate.','You completed the required lessons. What’s one skill you’ll use outside the course?','Sign in to review your progress and choose what to practice next.','Verified course completion, once per completion'],
 ['badge.issued','You earned a badge','A new achievement is yours.','A badge was added to your Playbook record.','Open Badges in Playbook to see what you earned.','Current issued badge, no revocation'],
 ['record.ready','Your Scholar Record is ready','Tell your story.','Your saved information is ready to review. You decide what you want to share.','Open your Record to check the details before downloading a PDF.','Owner-only notification, current saved revision']
]);
group('Scholar Vault','Recommender','recommendations',[
 ['letter.requested','A Playbook recommendation request','Would you write a recommendation?','A scholar has asked you for a recommendation. You can review the request privately before deciding.','Sign in with the invited email address. Please do not send the letter by email.','Active request, authorized recommender and unexpired deadline']
]);
group('Scholar Vault','Scholar','recommendations',[
 ['letter.sealed','Your Scholar Vault has an update','Your letter is sealed.','A confidential recommendation has been deposited in your Scholar Vault. The contents are not included here.','Sign in to review the submission status and applicable access rules.','Confirmed sealed submission and authorized owner'],
 ['letter.status','Check your Scholar Vault','Your letter status changed.','There is an update to a recommendation in your Scholar Vault.','Sign in to check which actions are available. Access depends on the rules for that letter.','Current access decision. Never infer release from a date alone']
]);
group('Pilot reporting','Authorized staff reviewer','notifications',[
 ['review.pending','A report needs independent review','A revision is waiting.','New evidence or a correction paused the report. Earlier approval does not cover this revision.','Sign in to compare the current evidence with the reported totals.','Current independent reviewer, active staff role and matching cohort'],
 ['review.approved','Internal report ready','Review recorded.','The current version passed independent review. External release requires separate authorization.','Sign in to check the review history and the current report.','Exact reviewed revision, valid evidence and current reporting access']
]);
export const templates=Object.freeze(entries);
