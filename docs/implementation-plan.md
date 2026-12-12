# Tataru implementation plan

Build a mobile-first personal activity planner for FFXIV. The dashboard should answer what to do next, where to go, and whether there is still time to finish.

1. Keep each character’s module settings, manual unlocks, story progress and task completions in Supabase behind username/password sign-in. Deactivating a module hides its tasks and menu entry while retaining its configuration and progress.
2. Derive tasks from the clock, the character and the module catalog. Start each module on Optimized. Minimum trims the commitment within that module. Full includes eligible activities. Advanced choices can refine individual goals.
3. Rank available tasks using the deadline and estimated duration. Group tasks with insufficient time at the top. Give Wondrous Tails an early start and surface one of its nine seal tasks at a time. Completion, undo, configuration changes, remote updates and reset boundaries should refresh the plan.
4. Allocate society allowances among unlocked societies that still need reputation. Give each quest its own completion and show its giver and location. Skip unavailable expansions. Recalculate from the character’s actual progress after edits and resets. Support starting mid-rank by entering points manually.
5. Include duty roulettes, Wondrous Tails, Gold Saucer, societies and custom deliveries in the first four modules. Keep activity-specific links close to their tasks.
6. Fetch public character information from Lodestone on explicit request. Preserve manual society data. Report upstream failures without erasing previously saved character data.
7. Use calculation-focused unit tests for prioritization, changing eligibility, limited allowances and reset boundaries. Keep browser and end-to-end testing out of this phase.
