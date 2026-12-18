import prisma from "../config/prisma.js";
import redis from "../config/redis.js";
import { pendingClicksKey } from "./recordClick.js";

// Moves one link's pending clicks from Redis into the Clicks table.
const flushOne = async (urlId) => {
  const key = pendingClicksKey(urlId);

  // Take the counts atomically: HGETALL and DEL run in one transaction, so
  // if two requests flush the same link at once only one of them gets the
  // counts. Clicks recorded after this start a fresh hash.
  const [pending] = await redis.multi().hgetall(key).del(key).exec();
  if (!pending) return;

  const days = Object.entries(pending).map(([day, count]) => ({
    date: new Date(`${day}T00:00:00.000Z`),
    count: Number(count),
  }));

  try {
    // All days in one Postgres transaction: either every count is saved or
    // none is, so putting them all back on failure can't double count.
    await prisma.$transaction(
      days.map(({ date, count }) =>
        prisma.clicks.upsert({
          where: { urlId_date: { urlId, date } },
          update: { clicks: { increment: count } },
          create: { urlId, date, clicks: count },
        }),
      ),
    );
  } catch (error) {
    // Put the counts back so the next flush retries them.
    const restore = redis.multi();
    for (const [day, count] of Object.entries(pending)) {
      restore.hincrby(key, day, Number(count));
    }
    await restore.exec();
    throw error;
  }
};

// Saves pending clicks for the given links. Never throws: a failed flush is
// logged and its counts stay in Redis, and the caller goes on to read
// Postgres (just without the not-yet-saved clicks).
export const flushPendingClicks = async (urlIds) => {
  const results = await Promise.allSettled(urlIds.map(flushOne));
  results.forEach((result, i) => {
    if (result.status === "rejected") {
      console.error(
        `Could not save pending clicks for URL ${urlIds[i]}: ${result.reason}`,
      );
    }
  });
};
