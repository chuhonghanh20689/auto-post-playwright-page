# Facebook Page - Shared Monthly Campaign Schedule

This patch is based on the uploaded `auto-post-playwright-page-main (6).zip`.

## Scope
Only two source files are changed/added:
- `fbpost/select-campaign.ts` (replaced old campaign rotation selector with shared monthly schedule selection)
- `fbpost/shared-month-schedule.ts` (new shared monthly schedule reader/generator)

All other project files are preserved byte-for-byte from the uploaded ZIP.

## Behavior
- Reads `autopost/campaign-calendar.json` for the allowed campaign IDs by month.
- Reads and creates `autopost/campaign-month-schedule.json` as the shared day-by-day schedule.
- Reads the existing `autopost/campaign-cutoff.json`; it does not create a new cutoff file.
- Uses 4-day consecutive campaign blocks by default (`cycleDays` in campaign-calendar.json can override).
- Rejects/rebuilds an existing month schedule if it violates the 4-day block/cutoff rules.
- Supports the Page-specific override file:
  `autopost/auto-post-playwright-page-main_month_schedule.json`
- Resolves relative `SHARED_*` environment paths from the shared `autopost` root.
- Writes today's selected campaign to the Page project's existing `fbpost/config/campaign-config.json`, and writes the current block start/end to shared `autopost/campaign-state.json`. This keeps the existing Page caption generator/checker and batch preparation pipeline intact.

## Install
Extract the ZIP over the existing Facebook Page project folder. Keep your `.env`, `fbpost/data`, browser profile, campaign config files, cutoff file, and shared captions as they are.

The daily BAT already invokes `fbpost/select-campaign.ts`, so no BAT or posting workflow changes are needed.
