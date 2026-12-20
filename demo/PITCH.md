# Pitch outline and live demo script

## Slides (7 slides, 3 minutes)

1. **Hook - the problem.** Learning to code is abstract: you cannot see what
   your line of code does. Beginners also freeze when code breaks, because
   debugging is barely taught.
2. **The answer.** The Lost Protocol: a browser game where a robot executes
   your blocks, so every mistake is visible. No install, works offline, and
   English/Arabic (RTL).
3. **Live demo.** (Run the script below.)
4. **Evidence.** Pilot numbers from `pilot/`: "In a pilot of N beginners, the
   average quiz score rose from X to Y out of 5."
5. **How it works.** Deterministic seeded puzzle engine + verifier, local-first
   progress, Supabase auth with row-level security, AI tutor behind an Edge
   Function, service worker for offline.
6. **Trust and safety.** Private-by-default data, RLS on every table, the AI
   tutor refuses off-topic questions, kid-safe friends and chat controls.
7. **What is next.** Online duel and real-time co-op rooms, trusted server-side
   scoring, teacher analytics, more concept templates.

## The 3-minute live path

- **0:00-0:15** Hook: "Every beginner has pasted code and prayed. Our game
  makes the computer's thinking visible."
- **0:15-0:45** Open the live link. Skip the intro. Play the first guided
  mission: read the lesson, drag two blocks, press Run, reach the chip.
- **0:45-1:15** Press Hint once and show the hint cost. Open **Time-travel** and
  scrub to the error: "this is where the robot stopped, and here is the memory
  box that was wrong."
- **1:15-1:45** Back to the map. Start **Wildcard Protocol**: "a random mission
  from anywhere, even one she has not unlocked, with double points." Show the
  x2 HUD and a modifier chip.
- **1:45-2:20** Open Friends, click **Invite to co-op**, read the tutorial one
  line at a time, start the run. Show the pass-the-device card and the two
  player scores in the HUD.
- **2:20-2:40** Back to the map. Scroll to the **mastery map**: "this is where
  she shines, this is what she practises next - and Wildcard now favours the
  weaker concepts."
- **2:40-3:00** Evidence slide + close: "We teach writing code, reading code,
  and debugging code. Thank you."

## If something breaks
- Keep the QR slide visible and switch to the recorded backup (see
  `BACKUP-DEMO.md`).
- If the AI tutor is slow, show a built-in topic answer instead (it works
  offline).
- If the network is down, the service worker still serves the game shell after
  one prior visit.

## Judge questions - short answers
- **Is it just a game?** Every mission maps to a curriculum concept and ends
  with an explanation of what each block did.
- **How do you stop cheating?** Today scores are personal and local; the design
  for trusted scoring is a server that regenerates the puzzle from the seed and
  replays the submitted solution.
- **Why Arabic?** The same app is bilingual with RTL support, which matters for
  the local classroom.
- **Is the AI doing the teaching?** No. The curriculum and verifier are
  deterministic; the AI is a hint layer that refuses non-programming requests.
