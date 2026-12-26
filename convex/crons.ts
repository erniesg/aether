import { anyApi, cronJobs } from 'convex/server';

const crons = cronJobs();
crons.interval('expire Monid evidence', { minutes: 15 }, anyApi.eventRecaps.expireMonidPosts);
export default crons;
