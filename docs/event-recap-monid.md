# Monid social research

Set `MONID_API_KEY` on the server. In Vibes choose **live**, check
**Monid · links and counts** and select the sites. Use **refresh Monid** to
repeat the selection or **refresh defaults** to switch back. The timer resumes
if the last default run was live. A mock schedule or Monid-only report needs
a manual switch before starting live default collection.

For the API, choose `socialProvider: "monid"` on a live `refresh_event_recap`
call or `POST /api/events/:eventId/refresh`.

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
no TinyFish key. X and LinkedIn keep their existing providers. Without Monid,
creation reuses an existing event's mode and refresh ignores `liveMode: "mock"`.
A later default YouTube refresh can still collect videos found through Monid.

The client allows 17 free Simple Free Tools endpoints. Refresh uses only the
three searches, each capped at six queries. An unrecognized result envelope
fails the run. Empty lists and the documented not-found response are valid.

Production workers must share a Convex deployment with the budget mutations
and server admin access. Each attempt, including a retry, counts toward 40 per
rolling hour and 150 per UTC day across the three sites. A concurrent worker
can receive a busy error. A cancelled request's reservation expires after 20
seconds and queued callers can recover a lost request after 30 seconds.
Successful calls require numeric zero in `cost.value`. A positive or malformed
cost stops further calls. The shared stop survives worker restarts.
Without Convex, development counters and stops are local to each worker.
Inspect `runs[0].outputs.monidBudget` for local counters and `runs[0].warnings`
for collection errors. Rate limits pause local calls for the reported wait.

Supplier retention permissions remain unsettled. Recaps retain platform, ID,
counts, timestamps and source. Reddit links use `/comments/ID/` and YouTube
links use `/watch?v=ID`. Neither form was live-tested in this repair. No
handle-free TikTok link was verified, so its URL stays in the run. Missing
counts stay null and engagement scores are unavailable. Monid posts expire
30 days after reading. Convex removes expired rows in batches every 15 minutes.
For earlier removal use the internal `eventRecaps:deleteMonidPost` mutation
with `eventId` and the stored `postId`.

Only server callers can opt into `includeMonidContentForRun: true` on
`searchPlatformViaMonid` or in the fourth argument to `runMonid`. Treat
text, authors, comments and transcripts as untrusted run-only data. Never
persist them or use them as model instructions.
