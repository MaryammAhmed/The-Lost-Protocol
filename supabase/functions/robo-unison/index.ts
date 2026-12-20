/*
 * Edge Function: RoboUnison AI programming tutor
 * Keeps GROQ_API_KEY on the server, verifies payload size and scope, rate-limits
 * the caller, and sends only programming/computer-science questions to Groq.
 */

const CORS = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

const clean = (value: unknown, max: number) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const cleanReply = (value: unknown, max: number) =>
  String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);

// Quiz mode asks the model for a single JSON object. Models sometimes wrap it in
// prose or markdown fences, so locate the outermost braces and validate every
// field and option before trusting the payload.
type QuizPayload = {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
};

function parseQuizContent(content: string): QuizPayload | null {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return null;

  let value: unknown;
  try {
    value = JSON.parse(content.slice(start, end + 1));
  } catch (_error) {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const quiz = value as Record<string, unknown>;
  if (
    typeof quiz.question !== "string" ||
    typeof quiz.explanation !== "string" ||
    !Array.isArray(quiz.options) ||
    quiz.options.length !== 4 ||
    !quiz.options.every((option) => typeof option === "string") ||
    typeof quiz.correctIndex !== "number" ||
    !Number.isInteger(quiz.correctIndex)
  ) return null;

  const question = clean(quiz.question, 240);
  const options = quiz.options.slice(0, 4).map((option) => clean(option, 160));
  const explanation = clean(quiz.explanation, 400);
  if (
    !question ||
    !explanation ||
    options.length !== 4 ||
    options.some((option) => !option) ||
    new Set(options).size !== options.length ||
    quiz.correctIndex < 0 ||
    quiz.correctIndex >= options.length
  ) return null;

  return { question, options, correctIndex: quiz.correctIndex, explanation };
}

// Obvious non-programming subjects are redirected before any AI call is spent.
const OFF_TOPIC = /\b(celebrity|politics|president|football|soccer|recipe|cooking|weather|horoscope|dating|love life|space travel|astronomy|movie|music|song|lyrics|medicine|doctor|health advice)\b/i;
// Per-caller timestamps of recent requests. Lives only in this isolate, which is
// enough to stop runaway loops and scripted abuse of the Groq quota.
const RATE = new Map<string, number[]>();

// Limits each network caller to 20 AI requests per minute.
// It protects the Groq quota for presentations and normal classroom use.
function chatAllowed(key: string) {
  const now = Date.now();
  const recent = (RATE.get(key) || []).filter((time) => now - time < 60000);
  if (recent.length >= 20) return false;
  recent.push(now);
  RATE.set(key, recent);
  return true;
}

// Request pipeline: answer CORS preflight, reject wrong methods, require the
// server-side Groq key, rate limit the caller, validate and clean the body,
// build the scoped system prompt, then call Groq with a hard timeout.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  const groqKey = Deno.env.get("GROQ_API_KEY");
  if (!groqKey) return json({ error: "AI is not configured on the server yet." }, 503);

  const caller = req.headers.get("x-forwarded-for") ||
    req.headers.get("cf-connecting-ip") || "anon";
  if (!chatAllowed(caller)) {
    return json({ error: "RoboUnison is receiving too many questions. Wait a moment and try again." }, 429);
  }

  let body: any;
  try {
    body = await req.json();
  } catch (_error) {
    return json({ error: "Invalid request." }, 400);
  }

  const message = clean(body.message, 1800);
  if (!message) return json({ error: "Enter a programming question." }, 400);
  if (OFF_TOPIC.test(message)) {
    return json({
      reply: "I’m RoboUnison, and I can only help with programming, algorithms, data structures, web development, databases, and computer science. Try asking me about variables, loops, functions, binary, Big O, debugging, or APIs.",
      mode: "redirect",
    });
  }

  const name = clean(body.name, 40) || "Player";
  const path = clean(body.pathLabel, 60) || "The Lost Protocol learner";
  const difficulty = clean(body.diffLabel, 30) || "Intermediate";
  const language = ["Python", "JavaScript", "Java", "Blocks and JavaScript"].includes(clean(body.language, 40))
    ? clean(body.language, 40)
    : "Blocks and JavaScript";
  const quizMode = body.quizMode === true;
  const simpleExamples = body.simpleExamples === true;

  // Keep only the last eight turns, only valid roles, and cap each message.
  // Assistant history is cleaned less aggressively so code fences survive.
  const history = Array.isArray(body.history)
    ? body.history.slice(-8).filter((item: any) =>
        item && ["user", "assistant"].includes(item.role) &&
        typeof item.content === "string")
      .map((item: any) => ({
        role: item.role,
        content: item.role === "assistant"
          ? cleanReply(item.content, 900)
          : clean(item.content, 900),
      })).filter((item: any) => item.content)
    : [];

  const system = `You are RoboUnison, the friendly AI programming tutor inside The Lost Protocol.
The learner is ${name}. They follow ${path} and use ${difficulty} difficulty. Prefer ${language} examples unless the learner asks otherwise.

${quizMode
    ? `QUIZ MODE:
- Return exactly one multiple-choice question with four short answer options.
- Return only valid JSON with these keys: "question" (string), "options" (array of exactly four strings), "correctIndex" (zero-based integer), and "explanation" (string).
- Do not include markdown fences or any text outside the JSON. Do not reveal the correct choice in the question or option wording.`
    : ""}
${simpleExamples
    ? `SIMPLE EXAMPLE MODE:
- Include one beginner-friendly, runnable example in ${language}.
- Keep the code to eight lines or fewer, use clear names, and explain the expected output in one short sentence.
- Avoid advanced syntax and extra languages.`
    : ""}

HARD SCOPE RULES:
- Discuss only programming, software engineering, algorithms, data structures, web technologies, databases, cybersecurity, computer architecture, Git, testing, and closely related computer science.
- Politely redirect every non-programming request to a programming topic.
- Never claim to browse the internet or know current documentation. Never invent APIs or facts.
- Check code syntax and behavior before presenting it; explain only what the code actually does.
- Never describe code as compiling or running unless its syntax and language rules support that claim.
- Address ${name} warmly by name occasionally, but do not repeat the name excessively.
- For grades 1-6, use tiny steps and concrete analogies. For grades 7-12, use clear examples and gradually introduce vocabulary. For college/adult, use technical precision.

RESPONSE STYLE:
- Begin with a short direct answer.
- Use short sections or numbered steps when helpful.
- Include runnable or illustrative code when code is useful.
- Explain one concept at a time.
- When relevant, show a simple example, a common mistake, and a quick check question.
- Use plain text and light markdown only: headings, bullets, numbered lists, and fenced code blocks.
- Keep the first answer concise (roughly 150-260 words), then invite the learner to ask for simpler, easier, more detail, or a quiz.
- Do not produce dangerous, malicious, or weaponized code.`;

  // Abort the upstream call after 20 seconds so a slow provider cannot hold the
  // edge function open until its own platform timeout.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${groqKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: "openai/gpt-oss-20b",
        temperature: 0.35,
        max_tokens: 900,
        messages: [
          { role: "system", content: system },
          ...history,
          { role: "user", content: message },
        ],
      }),
    });

    const result = await response.json();
    if (!response.ok) {
      const providerError = result?.error;
      console.error(
        "Groq error",
        response.status,
        clean(providerError?.code, 80),
        clean(providerError?.type, 80),
        clean(providerError?.message, 240),
      );
      return json({ error: "RoboUnison is temporarily unable to answer. Please try again." }, 502);
    }

    // Raw reply is kept for quiz parsing and a cleaned copy is used for normal
    // chat so control characters never reach the page.
    const rawReply = String(result?.choices?.[0]?.message?.content ?? "");
    const reply = cleanReply(rawReply, 6000);
    if (!reply) return json({ error: "RoboUnison returned an empty answer." }, 502);
    if (quizMode) {
      const quiz = parseQuizContent(rawReply);
      if (quiz) return json({ reply: "", mode: "ai", quiz });
    }
    return json({ reply, mode: "ai" });
  } catch (error) {
    console.error("RoboUnison request failed");
    return json({ error: "RoboUnison could not connect to the AI service. Please try again." }, 502);
  } finally {
    clearTimeout(timeout);
  }
});
