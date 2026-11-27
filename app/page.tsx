 "use client";

import { useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type Section = "home" | "tutor" | "vocabulary" | "grammar" | "practice" | "ielts" | "progress";
type Message = { role: "user" | "assistant"; content: string };

const words = [
  { word: "achieve", ipa: "/əˈtʃiːv/", type: "verb", meaning: "đạt được", example: "You can achieve your goals with consistent practice." },
  { word: "environment", ipa: "/ɪnˈvaɪrənmənt/", type: "noun", meaning: "môi trường", example: "We should protect the natural environment." },
  { word: "confident", ipa: "/ˈkɒnfɪdənt/", type: "adjective", meaning: "tự tin", example: "She feels confident when speaking English." },
  { word: "improve", ipa: "/ɪmˈpruːv/", type: "verb", meaning: "cải thiện", example: "Reading every day can improve your vocabulary." },
];
const quiz = [
  { q: "She _____ to school every morning.", options: ["go", "goes", "going", "gone"], answer: "goes", why: "Chủ ngữ ngôi thứ ba số ít (She) dùng động từ thêm -s/-es ở hiện tại đơn." },
  { q: "If I _____ more time, I would learn another language.", options: ["have", "had", "will have", "has"], answer: "had", why: "Câu điều kiện loại 2: If + quá khứ đơn, would + động từ nguyên mẫu." },
  { q: "The book _____ by millions of people every year.", options: ["reads", "is read", "read", "is reading"], answer: "is read", why: "Câu bị động hiện tại đơn: am/is/are + past participle." },
];

const nav: { id: Section; label: string; icon: string }[] = [
  { id: "home", label: "Overview", icon: "⌂" },
  { id: "tutor", label: "AI Tutor", icon: "✦" },
  { id: "vocabulary", label: "Vocabulary", icon: "▤" },
  { id: "grammar", label: "Grammar", icon: "Aa" },
  { id: "practice", label: "Practice", icon: "✓" },
  { id: "ielts", label: "IELTS Center", icon: "◎" },
  { id: "progress", label: "My Progress", icon: "↗" },
];

export default function Home() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [tutorMode, setTutorMode] = useState("general");
  const [section, setSection] = useState<Section>("home");
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Hello! I'm your English learning assistant. What would you like to practise today?" }
  ]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [wordIndex, setWordIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [quizIndex, setQuizIndex] = useState(0);
  const [selected, setSelected] = useState("");
  const [checked, setChecked] = useState(false);
  const [score, setScore] = useState(0);
  const [completed, setCompleted] = useState<number[]>([]);
  const [level, setLevel] = useState("A2");

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active) {
        setUser(data.user);
        setAuthReady(true);
      }
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setUser(session?.user ?? null);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !user) return;
    let active = true;
    async function loadLearnerData() {
      const { data: profile } = await supabase!.from("profiles").select("cefr_level").eq("id", user!.id).maybeSingle();
      if (active && profile?.cefr_level) setLevel(profile.cefr_level);
      try {
        const response = await fetch("/api/tutor", { cache: "no-store" });
        const data = await response.json();
        if (active && response.ok) {
          setConversationId(data.conversationId ?? null);
          if (Array.isArray(data.messages) && data.messages.length) setMessages(data.messages);
        }
      } catch {
        // The dashboard can still be used if chat history is temporarily unavailable.
      }
    }
    void loadLearnerData();
    return () => { active = false; };
  }, [supabase, user?.id]);

  async function handleAuthSubmit(values: { email: string; password: string; displayName?: string }) {
    if (!supabase) return;
    setAuthBusy(true);
    setAuthError("");
    setAuthNotice("");
    try {
      if (authMode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: values.email,
          password: values.password,
          options: {
            data: { display_name: values.displayName?.trim() || "English Learner" },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (error) throw error;
        if (!data.session) setAuthNotice("Account created. Check your email to confirm your account, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: values.email, password: values.password });
        if (error) throw error;
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Unable to complete sign-in.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setConversationId(null);
    setMessages([{ role: "assistant", content: "Hello! I'm your English learning assistant. What would you like to practise today?" }]);
  }

  function changeLevel(nextLevel: string) {
    setLevel(nextLevel);
    if (supabase && user) {
      void supabase.from("profiles").update({ cefr_level: nextLevel }).eq("id", user.id);
    }
  }

  const currentWord = words[wordIndex];
  const currentQuiz = quiz[quizIndex];
  const progress = useMemo(() => Math.min(100, completed.length * 12 + 24), [completed]);

  async function sendMessage(text?: string) {
    const content = (text ?? draft).trim();
    if (!content || sending) return;
    const next = [...messages, { role: "user" as const, content }];
    setMessages(next);
    setDraft("");
    setSending(true);
    try {
      const response = await fetch("/api/tutor", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: content, conversationId, level, mode: tutorMode }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The tutor is temporarily unavailable.");
      setConversationId(data.conversationId ?? conversationId);
      setMessages([...next, { role: "assistant", content: data.reply }]);
    } catch (error) {
      setMessages([...next, { role: "assistant", content: error instanceof Error ? error.message : "Something went wrong. Please try again." }]);
    } finally { setSending(false); }
  }

  function chooseSection(id: Section) { setSection(id); }
  function nextWord() { setWordIndex((wordIndex + 1) % words.length); setRevealed(false); }
  function submitQuiz() {
    if (!selected || checked) return;
    setChecked(true);
    if (selected === currentQuiz.answer) setScore(score + 1);
    setCompleted((old) => old.includes(quizIndex) ? old : [...old, quizIndex]);
    void fetch("/api/progress", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventType: "quiz_answered",
        metadata: { topic: "mixed_grammar", questionIndex: quizIndex, correct: selected === currentQuiz.answer, level },
      }),
    }).catch(() => undefined);
  }
  function nextQuestion() {
    setQuizIndex((quizIndex + 1) % quiz.length);
    setSelected(""); setChecked(false);
  }

  if (!supabase) return <SetupScreen />;
  if (!authReady) return <LoadingScreen />;
  if (!user) return <AuthScreen mode={authMode} setMode={next => { setAuthMode(next); setAuthError(""); setAuthNotice(""); }} busy={authBusy} error={authError} notice={authNotice} onSubmit={handleAuthSubmit} />;

  const learnerName = user.user_metadata?.display_name || user.email?.split("@")[0] || "English Learner";

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">C<span>+</span></div><div><strong>Chat with English</strong><small>LEARN • PRACTISE • GROW</small></div></div>
        <div className="side-label">WORKSPACE</div>
        <nav>{nav.map(item => <button key={item.id} className={`nav-item ${section === item.id ? "active" : ""}`} onClick={() => chooseSection(item.id)}><span className="nav-icon">{item.icon}</span>{item.label}{item.id === "tutor" && <i className="online-dot" />}</button>)}</nav>
        <div className="sidebar-bottom"><div className="level-card"><span className="tiny-label">YOUR LEVEL</span><select value={level} onChange={e => changeLevel(e.target.value)}><option>A1</option><option>A2</option><option>B1</option><option>B2</option><option>C1</option><option>C2</option></select><p>AI explanations adapt to your level.</p></div><div className="profile"><div className="avatar">{learnerName.slice(0,1).toUpperCase()}</div><div className="profile-copy"><strong>{learnerName}</strong><small>{user.email}</small></div><button className="signout-button" onClick={handleSignOut}>Sign out</button></div></div>
      </aside>

      <section className="main-area">
        <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> {nav.find(n => n.id === section)?.label}</div><div className="top-actions"><span className="streak">✦ <b>Build your streak</b></span><button className="icon-button" aria-label="Notifications">♧</button><div className="avatar small">{learnerName.slice(0,1).toUpperCase()}</div><button className="signout-top" onClick={handleSignOut}>Sign out</button></div></header>
        <div className="content">
          {section === "home" && <HomeView progress={progress} setSection={setSection} level={level} />}
          {section === "tutor" && <section className="panel tutor-panel"><div className="section-heading"><div><span className="eyebrow">YOUR PERSONAL LANGUAGE COACH</span><h1>AI Tutor <span className="sparkle">✦</span></h1><p>Ask questions, practise conversations, and get clear explanations.</p></div><span className="status-pill"><i /> Ready to help</span></div><div className="chat-window"><div className="chat-intro"><div className="bot-avatar">✦</div><div className="chat-intro-copy"><b>Chat with English Tutor</b><small>Adapting to {level} level · English & Vietnamese</small></div><select className="mode-select" value={tutorMode} onChange={e => setTutorMode(e.target.value)} aria-label="Tutor mode"><option value="general">General tutor</option><option value="vocabulary">Vocabulary</option><option value="grammar">Grammar</option><option value="speaking">Speaking coach</option><option value="writing">Writing coach</option><option value="reading">Reading coach</option><option value="listening">Listening coach</option><option value="pronunciation">Pronunciation</option><option value="ielts">IELTS coach</option></select></div><div className="messages">{messages.map((m, i) => <div key={i} className={`message-row ${m.role}`}><div className="message-avatar">{m.role === "assistant" ? "✦" : "E"}</div><div className="bubble"><span className="message-role">{m.role === "assistant" ? "AI TUTOR" : "YOU"}</span><p>{m.content}</p></div></div>)}{sending && <div className="typing">Tutor is thinking<span>•••</span></div>}</div><div className="suggestions"><button onClick={() => sendMessage("Explain the present perfect tense with examples.")}>Explain a grammar point</button><button onClick={() => sendMessage("Let's practise an English conversation about travel.")}>Practise speaking</button><button onClick={() => sendMessage("Give me 5 B1 vocabulary words about education.")}>Learn new words</button></div><form className="chat-input" onSubmit={e => {e.preventDefault(); sendMessage();}}><input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Ask anything about English..." /><button disabled={sending || !draft.trim()} aria-label="Send message">↑</button></form><div className="privacy-note">AI can make mistakes. Check important learning information with trusted materials.</div></div></section>}
          {section === "vocabulary" && <section className="panel"><div className="section-heading"><div><span className="eyebrow">BUILD YOUR WORD POWER</span><h1>Vocabulary</h1><p>Learn useful words in context, one card at a time.</p></div><span className="tag">A2–B1 starter set</span></div><div className="flashcard"><span className="eyebrow">WORD {wordIndex + 1} OF {words.length}</span><h2>{currentWord.word}</h2><div className="ipa">{currentWord.ipa} <span>· {currentWord.type}</span></div>{revealed ? <div className="word-answer"><h3>{currentWord.meaning}</h3><p>{currentWord.example}</p></div> : <p className="muted">Think of the meaning, then reveal the answer.</p>}<div className="card-actions"><button className="secondary-button" onClick={() => setRevealed(!revealed)}>{revealed ? "Hide meaning" : "Reveal meaning"}</button><button className="primary-button" onClick={nextWord}>Next word →</button></div></div><div className="tip-box"><b>Learning tip</b><p>Learn a word together with its part of speech and an example sentence. This helps you use it naturally.</p></div></section>}
          {section === "grammar" && <section className="panel"><div className="section-heading"><div><span className="eyebrow">UNDERSTAND THE RULES</span><h1>Grammar Studio</h1><p>Short explanations, clear examples, and focused practice.</p></div></div><div className="lesson-card"><span className="tag">A2 · TENSES</span><h2>Present Simple</h2><p>We use the present simple for habits, routines, facts, and situations that are generally true.</p><div className="formula"><b>Positive</b><code>Subject + V(s/es) + object</code><b>Negative</b><code>Subject + do/does + not + V</code><b>Question</b><code>Do/Does + subject + V?</code></div><div className="example"><b>Examples</b><p>• She <strong>studies</strong> English every evening.</p><p>• They <strong>do not play</strong> tennis on Mondays.</p><p>• <strong>Does</strong> he <strong>work</strong> here?</p></div><div className="tip-box"><b>Remember</b><p>With he, she, and it, add -s or -es to the main verb in affirmative sentences.</p></div><button className="primary-button" onClick={() => setSection("practice")}>Practise this lesson →</button></div></section>}
          {section === "practice" && <section className="panel"><div className="section-heading"><div><span className="eyebrow">CHECK YOUR UNDERSTANDING</span><h1>Quick Practice</h1><p>Choose the best answer. Read the explanation after checking.</p></div><span className="tag">Question {quizIndex + 1}/{quiz.length}</span></div><div className="quiz-card"><div className="quiz-meta"><span>GRAMMAR · MIXED LEVEL</span><span>Score: {score}/{completed.length || 0}</span></div><h2>{currentQuiz.q}</h2><div className="options">{currentQuiz.options.map((option, i) => <button key={option} disabled={checked} onClick={() => setSelected(option)} className={`option ${selected === option ? "chosen" : ""} ${checked && option === currentQuiz.answer ? "correct" : ""} ${checked && selected === option && option !== currentQuiz.answer ? "incorrect" : ""}`}><span>{String.fromCharCode(65+i)}</span>{option}{checked && option === currentQuiz.answer && <b>✓</b>}</button>)}</div>{checked && <div className="explanation"><b>{selected === currentQuiz.answer ? "Correct! Well done." : "Not quite. Let's learn from it."}</b><p>{currentQuiz.why}</p></div>}<div className="quiz-footer"><span>{completed.length} questions completed</span>{!checked ? <button className="primary-button" disabled={!selected} onClick={submitQuiz}>Check answer</button> : <button className="primary-button" onClick={nextQuestion}>Next question →</button>}</div></div></section>}
          {section === "ielts" && <section className="panel"><div className="section-heading"><div><span className="eyebrow">PREPARE WITH A PLAN</span><h1>IELTS Center</h1><p>Build all four skills with structured practice.</p></div><span className="tag">Practice mode</span></div><div className="ielts-grid">{[["Listening","耳","Audio comprehension and note completion"],["Reading","▤","Skimming, scanning, and question types"],["Writing","✎","Task 1, Task 2, coherence and vocabulary"],["Speaking","◖","Fluency, pronunciation, and topic practice"]].map(([title,icon,desc]) => <button className="ielts-card" key={title} onClick={() => {setSection("tutor"); setDraft(`Help me practise IELTS ${title}. Start with a suitable ${level} level activity.`);}}><span className="ielts-icon">{icon}</span><b>{title}</b><p>{desc}</p><span className="card-link">Start practice →</span></button>)}</div><div className="tip-box"><b>About estimated band scores</b><p>AI feedback can help you practise, but it is not an official IELTS result or a substitute for an accredited examiner.</p></div></section>}
          {section === "progress" && <section className="panel"><div className="section-heading"><div><span className="eyebrow">YOUR LEARNING JOURNEY</span><h1>My Progress</h1><p>Small steps add up. Keep showing up for your English.</p></div></div><div className="stats-grid"><Stat value={`${progress}%`} label="Starter progress" /><Stat value={`${completed.length}`} label="Quiz questions done" /><Stat value="—" label="Learning streak" /></div><div className="lesson-card"><h2>Learning focus</h2><p>Your starter profile is ready. Complete more lessons and quizzes to build a more meaningful progress record.</p><div className="progress-track"><span style={{width:`${progress}%`}} /></div><small>{progress}% starter checklist</small><button className="primary-button" onClick={() => setSection("practice")}>Continue learning →</button></div></section>}
        </div>
        <footer className="footer">CHAT WITH ENGLISH <span>·</span> Learn at your own pace.</footer>
      </section>
    </main>
  );
}

function Stat({value,label}:{value:string;label:string}) { return <div className="stat-card"><strong>{value}</strong><span>{label}</span></div>; }
function HomeView({progress,setSection,level}:{progress:number;setSection:(s:Section)=>void;level:string}) {
  return <><div className="welcome"><div><span className="eyebrow">YOUR LEARNING SPACE</span><h1>Make English part of <em>your everyday.</em></h1><p>A little practice today can make a big difference tomorrow.</p><button className="primary-button" onClick={() => setSection("tutor")}>Meet your AI tutor <span>→</span></button></div><div className="welcome-art"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="book-illustration"><span>EN</span><b>ABC</b><small>LEARN</small></div><div className="floating-note note-one">✦ New words</div><div className="floating-note note-two">Hello!</div></div></div><div className="section-title"><div><h2>Your learning overview</h2><p>Keep your momentum going.</p></div><button className="text-button" onClick={() => setSection("progress")}>View progress →</button></div><div className="stats-grid"><Stat value={level} label="Current level" /><Stat value="—" label="Learning streak" /><Stat value="15 min" label="Suggested today" /></div><div className="section-title"><div><h2>Pick up where you left off</h2><p>Choose a learning activity to get started.</p></div></div><div className="activity-grid"><Activity icon="✦" title="Chat with AI" desc="Ask, explore, and practise." onClick={() => setSection("tutor")} /><Activity icon="▤" title="Learn vocabulary" desc="Build useful words and phrases." onClick={() => setSection("vocabulary")} /><Activity icon="Aa" title="Grammar studio" desc="Understand grammar step by step." onClick={() => setSection("grammar")} /><Activity icon="✓" title="Quick practice" desc="Test what you have learned." onClick={() => setSection("practice")} /></div><div className="progress-banner"><div><b>Your learning journey</b><p>Complete short activities to build your learning record.</p></div><div className="mini-progress"><strong>{progress}%</strong><div className="progress-track"><span style={{width:`${progress}%`}} /></div></div><button className="text-button" onClick={() => setSection("progress")}>Details →</button></div></>;
}
function Activity({icon,title,desc,onClick}:{icon:string;title:string;desc:string;onClick:()=>void}) { return <button className="activity-card" onClick={onClick}><span className="activity-icon">{icon}</span><b>{title}</b><p>{desc}</p><span className="card-link">Explore →</span></button>; }


function SetupScreen() {
  return <main className="auth-screen"><section className="auth-card setup-card"><div className="auth-brand"><div className="brand-mark">C<span>+</span></div><span>CHAT WITH ENGLISH</span></div><span className="eyebrow">FIRST-TIME SETUP</span><h1>Connect your learning space.</h1><p className="auth-subtitle">The app is ready for Supabase. Add your project URL and public publishable key to activate accounts and saved learning history.</p><div className="setup-step"><b>1. Create a Supabase project</b><p>Open <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Supabase Dashboard</a> and create a new project.</p></div><div className="setup-step"><b>2. Add these settings to .env.local</b><pre>NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co{`\n`}NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...</pre></div><div className="setup-step"><b>3. Create the database tables</b><p>Run the SQL file <code>supabase/schema.sql</code> in Supabase → SQL Editor.</p></div><div className="setup-step"><b>4. Add your OpenAI API key</b><pre>OPENAI_API_KEY=your_api_key{`\n`}OPENAI_MODEL=gpt-6.2-sol</pre></div><p className="auth-footnote">Keep secret API keys on the server. Never share them in chat or commit them to Git.</p></section></main>;
}

function LoadingScreen() {
  return <main className="auth-screen"><div className="auth-card loading-card"><div className="brand-mark">C<span>+</span></div><h1>Preparing your learning space…</h1><p>Connecting your Chat with English account.</p></div></main>;
}

function AuthScreen({ mode, setMode, busy, error, notice, onSubmit }: {
  mode: "signin" | "signup";
  setMode: (mode: "signin" | "signup") => void;
  busy: boolean;
  error: string;
  notice: string;
  onSubmit: (values: { email: string; password: string; displayName?: string }) => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  return <main className="auth-screen"><section className="auth-card"><div className="auth-brand"><div className="brand-mark">C<span>+</span></div><span>CHAT WITH ENGLISH</span></div><span className="eyebrow">YOUR PERSONAL ENGLISH TUTOR</span><h1>{mode === "signin" ? "Welcome back." : "Start learning with us."}</h1><p className="auth-subtitle">{mode === "signin" ? "Sign in to continue your English learning journey." : "Create an account to save your lessons and progress."}</p><form className="auth-form" onSubmit={e => { e.preventDefault(); onSubmit({ email, password, displayName }); }}>
    {mode === "signup" && <label>Display name <input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="A nickname is fine" maxLength={40} /></label>}
    <label>Email address <input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" /></label>
    <label>Password <input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={8} value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters" /></label>
    {error && <div className="auth-alert error">{error}</div>}{notice && <div className="auth-alert success">{notice}</div>}
    <button className="primary-button auth-submit" disabled={busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}</button>
  </form><p className="auth-switch">{mode === "signin" ? "New to Chat with English?" : "Already have an account?"} <button onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>{mode === "signin" ? "Create an account" : "Sign in"}</button></p><p className="auth-footnote">Use only an email you are allowed to use. A nickname is enough; do not add private details to your profile.</p></section></main>;
}
