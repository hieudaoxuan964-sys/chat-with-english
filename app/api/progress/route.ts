import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return NextResponse.json({ error: "Please sign in to save progress." }, { status: 401 });

    const body = await request.json();
    const eventType = typeof body.eventType === "string" ? body.eventType.slice(0, 48) : "learning_activity";
    const metadata = body.metadata && typeof body.metadata === "object" ? body.metadata : {};
    const { error } = await supabase.from("learning_events").insert({
      user_id: user.id,
      event_type: eventType,
      metadata,
    });
    if (error) throw error;
    return NextResponse.json({ saved: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to save progress.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
