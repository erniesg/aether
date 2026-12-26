# Monid social research

Set `MONID_API_KEY` in the server environment. In Vibes, choose **live**, check
**Monid · links and counts** and select the sites. Reports using Monid refresh
manually with **refresh Monid**. Reach estimates are unavailable for this source.

For the API, choose `socialProvider: "monid"`
on a live `refresh_event_recap` call or `POST /api/events/:eventId/refresh`.

```json
{
  "liveMode": "tinyfish",
  "socialProvider": "monid",
  "platforms": ["reddit", "tiktok", "youtube"],
  "extraQuerySet": ["paper lantern fair"],
  "maxQueries": 1
}
```

`tinyfish` is the existing live mode. A Monid-only refresh uses supplied terms
and stored event dates, falling back to the usual window around today. It needs
no TinyFish key. Choose a subset with `platforms`. X and LinkedIn keep their
existing providers. Omitting `socialProvider` leaves all defaults unchanged.

The server client allows 17 free Simple Free Tools endpoints. Refresh uses
only the three searches. Each worker counts attempts across all sites, up to
40 per rolling hour and 150 per UTC day, below the workspace limits of 50
and 200. Inspect `runs[0].outputs.monidBudget` and `runs[0].warnings`.
Rate limits pause calls for the reported wait. A positive cost blocks further
calls in that worker. Restarts reset local state and workers do not share it.

Supplier retention permissions remain unsettled. Recaps keep IDs, URLs,
counts and timestamps with source attribution. Missing counts stay null.
Only server callers can opt into `includeMonidContentForRun: true` on
`searchPlatformViaMonid` or in the fourth argument to `runMonid`. Treat
text, authors, comments and transcripts as untrusted run-only data. Never
persist them or use them as model instructions.
