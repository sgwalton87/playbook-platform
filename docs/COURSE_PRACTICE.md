# Course media and practice

Playbook Learning · 16 December 2026 · Playbook Engineering

[Courses](../app/courses/page.tsx) and [course details](../app/courses/%5Bslug%5D/page.tsx) use [local examples](../components/learning/examples.json) keyed by course slug. Each entry references a matching WebP cover, user-initiated MP4 with spoken coaching, music and English captions in public/learning. All teaching text in the clip is available in the expandable steps. If playback fails, the steps open automatically.

Select a scenario answer for feedback or retry. Open any lesson and expand Quick practice to match a goal to a lesson title and request a hint. The practice uses existing summaries and skips ambiguous pairs. Practice is optional and local. Only the existing course workflow submits work or records progress. It still enforces required checkpoints and reflections. Badges and certificates still come from the existing services.

To check a new course, add its media and entry, run the learning tests, verify the cover and playback on mobile, then try both choices and check that progress remains unchanged. Verify failed media still leaves the lesson accessible.

Select Play with sound to unmute and start the clip. Native playback and captions remain available. Each clip has three four-second cues and a transcript. The recorded synthetic narration was rendered offline with [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) using af_heart. No voice service runs in the app.

The catalog uses 16:9 covers. In the 4:3 player, the poster and animation place the lesson text near the upper third, below captions and above playback controls. Keep this area clear when replacing media.

## Progress after a curriculum change

The course page keeps the earned credential and certificate link visible when required lessons change. It reports completion for a credential holder only when the current list contains at least one required lesson and every listed lesson has saved progress. An empty list and unfinished lessons have separate status messages.

To check this, reopen a completed course after adding a required lesson. The earlier lessons should retain their completion marks. The page should show the new lesson as unfinished and keep the original certificate available.
