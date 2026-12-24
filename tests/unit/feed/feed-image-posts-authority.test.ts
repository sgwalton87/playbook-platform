import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const feedPage = readFileSync("app/feed/page.tsx", "utf8");
const migration = readFileSync("supabase/migrations/202608170088_feed_image_posts_media_authority.sql", "utf8");
const spec = readFileSync("docs/ENGINEERING/FEED_IMAGE_POSTS_SPEC.md", "utf8");

describe("Feed Image Posts authority", () => {
  it("keeps story uploads owner-scoped and image-only browser guidance intact", () => {
    const upload = readFileSync("lib/supabase/story-upload.ts", "utf8");
    expect(upload).toContain('owner + "/feed/" + id');
    expect(upload).toContain('supabase.storage.from(bucket).upload');
    expect(upload).toContain('upsert: false');
    expect(upload).not.toContain("getPublicUrl");
    expect(feedPage).toContain('uploadStoryMedia(userId, id, pendingFile, "image")');
    expect(upload).toContain('"story-images"');
    expect(feedPage).toContain("<GalleryPicker");
    expect(readFileSync("app/u/[username]/page.tsx","utf8")).toContain("<GalleryPicker");
    expect(readFileSync("components/feed/GalleryPicker.tsx","utf8")).toContain('accept="image/png,image/jpeg,image/webp"');
    expect(upload).toContain('if (upload.error) throw new Error(upload.error.message)');
  });

  it("makes Storage, not browser hints, the authoritative MIME and size boundary", () => {
    expect(migration).toContain("10485760");
    expect(migration).toContain("image/jpeg");
    expect(migration).toContain("image/png");
    expect(migration).toContain("image/webp");
    expect(migration).toContain("photos_owner_upload");
    expect(migration).toContain("photos_public_read");
    expect(spec).toContain("Browser `accept=` is usability guidance, not authorization.");
    expect(spec).toContain("Storage policy and bucket configuration are authoritative.");
  });
});
