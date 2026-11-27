import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildTutorInstructions, isCefrLevel, isTutorMode } from "@/lib/ai/prompts";

export const runtime = "nodejs";

function extractOutputText(data: { output_text?: string; output?: Array<{ content?: Array<{ type?: string; text?: string }> }> }) {
  if (typeof data.output_text === "string" && data.output_text.trim()) return data.output_text.trim();
  return (data.output ?? [])
    .flatMap((item) => item.content ?? [])
    .filter((part) => part.type === "output_text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n")
    .trim();
}

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return NextResponse.json({ error: "Please sign in to access your learning history." }, { status: 401 });

    const { data: conversation, error: conversationError } = await supabase
      .from("conversations")
      .select("id, title, mode, cefr_level")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (conversationError) throw conversationError;
    if (!conversation) return NextResponse.json({ conversationId: null, messages: [] });

    const { data: messages, error: messagesError } = await supabase
      .from("messages")
      .select("role, content")
      .eq("conversation_id", conversation.id)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(40);

    if (messagesError) throw messagesError;
    return NextResponse.json({ conversationId: conversation.id, messages: (messages ?? []).reverse() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load your learning history.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "AI tutor is not connected. Add OPENAI_API_KEY to .env.local and restart the app." }, { status: 503 });
    }

    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return NextResponse.json({ error: "Please sign in before chatting with your AI tutor." }, { status: 401 });

    const body = await request.json();
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const level = isCefrLevel(body.level) ? body.level : "A2";
    const mode = isTutorMode(body.mode) ? body.mode : "general";
    const requestedConversationId = typeof body.conversationId === "string" ? body.conversationId : null;

    if (!message) return NextResponse.json({ error: "Please write a message first." }, { status: 400 });
    if (message.length > 3000) return NextResponse.json({ error: "Please keep each message under 3,000 characters." }, { status: 413 });

    // Basic per-account guardrail for the development version. Add a shared
    // edge/WAF limiter before public launch to handle concurrent requests.
    const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString();
    const { count: recentUserMessages, error: rateLimitError } = await supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("role", "user")
      .gte("created_at", oneMinuteAgo);
    if (rateLimitError) throw rateLimitError;
    if ((recentUserMessages ?? 0) >= 10) {
      return NextResponse.json({ error: "You have reached the short practice limit. Please pause briefly and try again." }, { status: 429 });
    }

    let conversationId = requestedConversationId;
    if (conversationId) {
      const { data: existing, error } = await supabase
        .from("conversations")
        .select("id")
        .eq("id", conversationId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;
      if (!existing) return NextResponse.json({ error: "This conversation could not be found." }, { status: 404 });
    } else {
      const title = message.replace(/\s+/g, " ").slice(0, 58) || "New English lesson";
      const { data: created, error } = await supabase
        .from("conversations")
        .insert({ user_id: user.id, title, mode, cefr_level: level })
        .select("id")
        .single();
      if (error) throw error;
      conversationId = created.id;
    }

    const { error: insertUserError } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      user_id: user.id,
      role: "user",
      content: message,
    });
    if (insertUserError) throw insertUserError;

    const { data: history, error: historyError } = await supabase
      .from("messages")
      .select("role, content")
      .eq("conversation_id", conversationId)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(18);
    if (historyError) throw historyError;

    const input = (history ?? []).reverse().map((item) => ({
      role: item.role as "user" | "assistant",
      content: item.content,
    }));

    const aiResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-6.2-sol",
        instructions: buildTutorInstructions(level, mode),
        input,
        max_output_tokens: 1400,
      }),
    });

    const aiData = await aiResponse.json();
    if (!aiResponse.ok) {
      const providerMessage = aiData?.error?.message || "The AI service could not complete the request.";
      return NextResponse.json({ error: providerMessage }, { status: aiResponse.status });
    }

    const reply = extractOutputText(aiData);
    if (!reply) return NextResponse.json({ error: "The AI returned an empty response. Please try again." }, { status: 502 });

    const { error: insertAssistantError } = await supabase.rpc("add_assistant_message", {
      p_conversation_id: conversationId,
      p_content: reply,
    });
    if (insertAssistantError) throw insertAssistantError;

    await supabase.from("conversations").update({ updated_at: new Date().toISOString(), cefr_level: level, mode }).eq("id", conversationId).eq("user_id", user.id);

    return NextResponse.json({ reply, conversationId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to process your message.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
