# Pilot test kit

A 15-minute beginner study that produces the one slide judges remember:
"average quiz score rose from X to Y".

## What you need
- 5-10 beginners who have never used the game (classmates are fine, but not
  the three of you).
- One device per participant, or one shared device.
- `pilot/quiz.html` opened in a browser.
- `pilot/results-template.csv` for the numbers.
- 15 minutes per participant.

## Run it (15 minutes each)
1. **Consent (1 min).** Explain it is a short usability test, answers are
   anonymous, and they can stop at any time. Do not explain the game first.
2. **Pre-quiz (2 min).** Open `pilot/quiz.html`, choose **Before**, enter a code
   name (P1, P2...), answer the 5 questions, press **Finish**. Copy the CSV line.
3. **Play (8 min).** Open `https://the-lost-protocol-v2.vercel.app/webgame.html`.
   Let them play freely: the intro, the first mission, then one challenge mode.
   Only help with the interface, never with the answers.
4. **Post-quiz (2 min).** Open `pilot/quiz.html`, choose **After**, same code
   name, same 5 questions, press **Finish**. Copy the CSV line.
5. **Two quick questions (2 min).** "What was the most fun part?" and "What was
   confusing?" Write one line each in the notes column.

## Collect the results
Paste the two CSV lines per participant into `pilot/results.csv` with the
header from `pilot/results-template.csv`, then run:

```
node pilot/analyze.js pilot/results.csv
```

It prints the mean pre score, mean post score, the average gain, and how many
participants improved. Put those three numbers on a slide.

## Rules that keep the result honest
- Do not teach the quiz answers between the two quizzes.
- Use the same 5 questions before and after.
- Report the participant count, and mention that it is a small pilot.
- Keep the raw CSV so the numbers can be checked.
