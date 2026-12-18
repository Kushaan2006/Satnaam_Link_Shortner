import redis from "../config/redis.js";

// Clicks are counted in Redis so a redirect never waits on Postgres.
// One hash per link: field = UTC day (YYYY-MM-DD), value = clicks not yet
// saved. flushPendingClicks moves them into the Clicks table when the
// owner's dashboard or analytics are read.
export const pendingClicksKey = (urlId) => `clicks:pending:${urlId}`;

export const recordClick = async (id) => {
  const day = new Date().toISOString().slice(0, 10);
  await redis.hincrby(pendingClicksKey(id), day, 1);
};
