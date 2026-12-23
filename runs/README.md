# Run logs

Each night writes one `.jsonl` log with a UTC timestamp on every line. The `.html` file with the same name is its morning report.

| Started (UTC) | Log | Report | Worked | What happened |
|---|---|---|---|---|
| 2026-12-22 11:47 | [log](2026-12-22T11-43-44-275Z.jsonl) | [report](2026-12-22T11-43-44-275Z.html) | 3 h 30 min | Stopped early at 20 of 39 mutants. The PC crashed twice. After the first crash I resumed it by hand from its checkpoint, so the log has a gap from 15:02 to 16:13. |
| 2026-12-23 07:44 | [log](2026-12-23T07-42-10-157Z.jsonl) | [report](2026-12-23T07-42-10-157Z.html) | 6 h 21 min | 63 of 147 mutants, 46 PRs, all past the quality gate. I pulled the plug twice at the start, for the demo video, and it restarted itself both times. From 08:02 to 14:08 it ran without a restart. That includes about 7 minutes of waiting after internet drops. It ended at Omega's 64-step limit, and the resume after that stopped at the same place. |

The other logs here are short test runs from the days before.
