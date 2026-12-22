import { privateResponse } from "@/lib/pbos/private-response";
import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/supabase/server";

export async function GET(_request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });

    const [course, modules, progress, responses, credential] = await Promise.all([
      supabase.from("learning_courses").select("slug,title,description,pillar,image_url,status,xp_per_module,coins_per_module,course_xp_bonus,course_coin_bonus,certificate_name").eq("slug", slug).eq("status", "published").maybeSingle(),
      supabase.from("learning_modules").select("module_key,position,title,duration_minutes,module_type,summary,content,completion_mode,required,learning_objectives,activity,knowledge_checkpoint,interactions").eq("course_slug", slug).order("position"),
      supabase.from("learning_module_progress").select("module_key,reflection,completed_at").eq("user_id", user.id).eq("course_slug", slug),
      supabase.from("learning_module_responses").select("module_key,activity_response,interaction_responses,checkpoint_selected_index,checkpoint_passed,updated_at").eq("user_id", user.id).eq("course_slug", slug),
      supabase.from("learning_credentials").select("id,credential_name,issued_at").eq("user_id", user.id).eq("course_slug", slug).maybeSingle(),
    ]);

    const error = course.error || modules.error || progress.error || responses.error || credential.error;
    if (error) throw new Error(error.message);
    if (!course.data) return privateResponse({ error: "Published course not found." }, { status: 404 });

    const progressMap = new Map((progress.data || []).map((item) => [item.module_key, item]));
    const responseMap = new Map((responses.data || []).map((item) => [item.module_key, item]));
    return privateResponse({
      ok: true,
      course: course.data,
      modules: (modules.data || []).filter((module) => module.required).map((module) => ({
        ...module,
        progress: progressMap.get(module.module_key) || null,
        response: responseMap.get(module.module_key) || null,
      })),
      credential: credential.data || null,
    });
  } catch {
    return privateResponse({ error: "Course could not be loaded." }, { status: 400 });
  }
}

function saveError(slug: string, moduleKey: string, error: { code: string; message: string }) {
  if (error.code === "P0039") {
    const feedback = slug === "money-in-the-game" && moduleKey === "budget"
      ? "Complete Money 101 for Athletes first, then return to Build Your First Budget and try again."
      : "Complete the prerequisite lessons listed in the course before trying again.";
    return privateResponse({ error: feedback }, { status: 400 });
  }
  if (error.code === "42501") return privateResponse({ error: "Sign in with a learner account and finish setup before saving work." }, { status: 403 });
  if (error.code === "P0002") return privateResponse({ error: "This lesson is unavailable. Refresh the course list." }, { status: 404 });
  if (error.code === "22023") {
    const message = error.message === "A meaningful reflection of at least 20 characters is required."
      ? "Write a reflection of at least 20 characters before completing this lesson."
      : "Answer the checkpoint correctly before completing this lesson.";
    return privateResponse({ error: message }, { status: 400 });
  }
  return privateResponse({ error: "Learning work could not be saved." }, { status: 400 });
}

export async function POST(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });

    const body = await request.json() as {
      action?: unknown;
      moduleKey?: unknown;
      reflection?: unknown;
      activityResponse?: unknown;
      interactionResponses?: unknown;
      checkpointIndex?: unknown;
    };
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return privateResponse({ error: "A learning request is required." }, { status: 400 });
    }
    if (body.action !== undefined && body.action !== "save-work" && body.action !== "complete") {
      return privateResponse({ error: "Unknown learning action." }, { status: 400 });
    }
    const moduleKey = typeof body.moduleKey === "string" ? body.moduleKey.trim() : "";
    if (!moduleKey) return privateResponse({ error: "Module is required." }, { status: 400 });

    if (body.action === "save-work") {
      const checkpointIndex = typeof body.checkpointIndex === "number" ? body.checkpointIndex : null;
      const result = await supabase.rpc("submit_learning_module_work", {
        requested_course_slug: slug,
        requested_module_key: moduleKey,
        activity_payload: body.activityResponse ?? null,
        interaction_payload: body.interactionResponses ?? {},
        checkpoint_index: checkpointIndex,
      });
      if (result.error) return saveError(slug, moduleKey, result.error);
      return privateResponse({ ok: true, assessment: result.data?.[0] || null });
    }

    if (body.reflection != null && typeof body.reflection !== "string") {
      return privateResponse({ error: "Reflection must be text." }, { status: 400 });
    }
    const reflection = typeof body.reflection === "string" ? body.reflection.trim() : null;
    const result = await supabase.rpc("complete_learning_module", {
      requested_course_slug: slug,
      requested_module_key: moduleKey,
      reflection_text: reflection,
    });
    if (result.error) return saveError(slug, moduleKey, result.error);

    const outcome = result.data?.[0] || null;
    return privateResponse({ ok: true, outcome });
  } catch {
    return privateResponse({ error: "Learning work could not be saved." }, { status: 400 });
  }
}
