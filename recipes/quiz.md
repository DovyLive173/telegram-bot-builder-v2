# Recipe: Quiz / Survey / Poll

## When to use
Trivia, surveys, lead-gen quizzes, learning assessments. Native polls
are simpler; use a Mini App for richer logic, branching, results dashboards.

## Two paths

### Path A: Native polls (no Mini App needed)

```ts
bot.command("quiz", async (ctx) => {
  await ctx.api.sendPoll(
    ctx.chat.id,
    "What's the capital of France?",
    [
      { text: "London" },
      { text: "Paris" },
      { text: "Berlin" },
      { text: "Madrid" },
    ],
    {
      type: "quiz",
      correct_option_id: 1,
      explanation: "Paris is the capital and largest city of France.",
      is_anonymous: false,
    },
  );
});

// Bot API 9.6: multi-correct quizzes
await ctx.api.sendPoll(
  ctx.chat.id,
  "Which are programming languages?",
  [
    { text: "Python" }, { text: "Carrot" },
    { text: "Rust" }, { text: "Banana" },
  ],
  {
    type: "quiz",
    correct_option_ids: [0, 2], // multi-correct (Bot API 9.6+)
  },
);

bot.on("poll_answer", async (ctx) => {
  // Track user's answer
});
```

### Path B: Mini App quiz (full control)

```tsx
// Quiz state machine in Zustand
import { create } from "zustand";

type QuizStore = {
  questions: Question[];
  currentIdx: number;
  answers: Map<number, number>;
  score: number;
  pickAnswer(qid: number, optionIdx: number): void;
  next(): void;
  reset(): void;
};

const useQuiz = create<QuizStore>((set, get) => ({
  questions: [],
  currentIdx: 0,
  answers: new Map(),
  score: 0,
  pickAnswer(qid, optionIdx) {
    set((s) => {
      const map = new Map(s.answers);
      map.set(qid, optionIdx);
      const correct = s.questions.find(q => q.id === qid)?.correct_idx === optionIdx;
      return {
        answers: map,
        score: s.score + (correct ? 1 : 0),
      };
    });
    if (hapticFeedback.notificationOccurred.isAvailable()) {
      const correct = get().questions.find(q => q.id === qid)?.correct_idx === optionIdx;
      hapticFeedback.notificationOccurred(correct ? "success" : "error");
    }
  },
  next() { set(s => ({ currentIdx: s.currentIdx + 1 })); },
  reset() { set({ currentIdx: 0, answers: new Map(), score: 0 }); },
}));
```

```tsx
// Question UI
const q = questions[currentIdx];
const picked = answers.get(q.id);

<List>
  <Section header={`Question ${currentIdx + 1} of ${questions.length}`}>
    <Cell multiline>{q.text}</Cell>
    {q.options.map((opt, i) => {
      const isPicked = picked === i;
      const isCorrect = picked != null && q.correct_idx === i;
      const isWrong = picked === i && q.correct_idx !== i;
      return (
        <Cell
          key={i}
          onClick={() => picked == null && pickAnswer(q.id, i)}
          before={isPicked ? "✓" : null}
          subtitle={isCorrect ? "Correct" : isWrong ? "Wrong" : null}
          mode={isWrong ? "destructive" : undefined}
        >
          {opt.text}
        </Cell>
      );
    })}
  </Section>
</List>
```

```tsx
// MainButton: Next / Submit
useMainButton(
  picked != null
    ? {
        text: currentIdx === questions.length - 1 ? "Submit" : "Next",
        onClick: async () => {
          if (currentIdx === questions.length - 1) {
            await api("POST", "/api/quiz/submit", { answers: [...answers] });
            navigate("/results");
          } else {
            next();
          }
        },
      }
    : null,
);
```

## Scoring + leaderboards

Server-side validation (anti-cheat):

```ts
app.post("/api/quiz/submit", telegramAuth(), async (c) => {
  const user = c.get("tgUser");
  const { quiz_id, answers } = await c.req.json();
  const questions = await db.query.questions.findMany({ where: eq(questions.quiz_id, quiz_id) });
  let score = 0;
  for (const q of questions) {
    if (answers[q.id] === q.correct_idx) score++;
  }
  await db.insert(quizResults).values({
    user_id: user.id,
    quiz_id,
    score,
    total: questions.length,
    submitted_at: new Date(),
  });
  return c.json({ score, total: questions.length });
});
```

## Pitfalls
- **Showing correct answer client-side** = trivial cheating. Either hide
  `correct_idx` from the API response, or score server-side only and
  only reveal correctness on submit.
- **Time limits:** if you're enforcing them, server-validate the
  duration too — don't trust client timer.
- **Native polls are limited to 10 options, 100 chars per option, 300
  chars for question.**

## Variants
- **Branching:** next question depends on previous answer. Encode as a
  graph; server returns next question after each submission.
- **Stars-gated quizzes:** unlock with `paywall.md`.
- **Leaderboards:** combine with `mini-game.md` Redis pattern.
- **Lead-gen:** at end, ask for `requestContact` to capture phone.
