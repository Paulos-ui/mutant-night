# Night Shift (WeMakeDevs × Sonar × Future AGI): Brief

Dates: Dec 17–23, 2026, online. Submission deadline: **Wed Dec 23, 11:59 PM IST**.
Teams: solo or up to 4.

## The challenge
Pick a boring developer chore. Build a small team of AI agents that does it overnight without you, so the work still holds up in the morning.
Build it with **Tirion** (Sonar's coding agent) and run it on **Omega** (Future AGI's agent framework). A project that uses only one of them can't win.

## Qualifying requirements (checked for every submission)
- [ ] Built with Tirion. Repo connected to SonarQube Cloud, with the **quality gate passing on main**
- [ ] Agents run on Omega and work on their own for **at least 6 hours**, with a log in `runs/`
- [ ] **Pull-the-plug test:** stop it mid-job, start it again, and it carries on from the last saved step
- [ ] Demo video of **3 minutes or less** showing Tirion building the project, the agents at work and the pull-the-plug test
- [ ] Public GitHub repo started during the hackathon. README explains what the agents do and how to run them
- [ ] SonarQube Cloud project link
- [ ] Feedback form on Tirion and Omega
- [ ] Optional social prize: X and LinkedIn post links

## Scoring (finalists, 100 points)
| Points | Criterion | Judged by |
|---|---|---|
| 25 | How well Tirion and SonarQube were used | Sonar |
| 25 | How well Omega was used (clear agent roles, handoffs, progress saved properly) | Future AGI |
| 20 | How well the two tools work together (Good / Better / Best) | Sonar + Future AGI |
| 20 | Would a real team leave this running? (a real chore, trustworthy work) | WeMakeDevs |
| 10 | Demo video (clear, 3 minutes or less, both tools + pull-the-plug) | WeMakeDevs |

- **Good:** built with Tirion, runs on Omega.
- **Better:** Omega agents read SonarQube results and act on them.
- **Best:** Omega agents hand every code change to Tirion, and nothing merges until SonarQube passes.

Prizes: the highest total wins Best use of both tools. Sonar picks Best use of Tirion, and Future AGI picks Best use of Omega. The top finalists get the pull-the-plug test run by the judges themselves.

## Tool notes
- Omega needs Node ≥ 22.18. Install `@future-agi/omega-core`, `@future-agi/omega-sdk` and `@future-agi/omega-memory`. Never install from the `@omega/*` npm scope (it's unrelated).
- Omega reference recipes: 39 (checkpointed workflow), 41 (nightly scheduled agent), 52 (supervise CLI subagents).
- Omega's Windows support is partial, but the checkpoint and resume path works natively, so the agents run on Windows (see DECISIONS.md).
- Tirion has a headless mode, `tirion --prompt`, verified locally on 0.5.0.

## Not verified yet
- Judges list and FAQ (the wemakedevs.org page timed out from this machine)
