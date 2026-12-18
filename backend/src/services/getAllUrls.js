import prisma from "../config/prisma.js";
import { flushPendingClicks } from "./flushPendingClicks.js";

export const getAllUrls = async (userId) => {
  // Save the user's pending Redis clicks first so the totals are current.
  const ids = await prisma.url.findMany({
    where: { userId },
    select: { id: true },
  });
  await flushPendingClicks(ids.map(({ id }) => id));

  const urls = await prisma.url.findMany({
    where: {
      userId: userId,
    },
    include: {
      click: true,
    },
  });
  return urls.map((url) => ({
    id: url.id,
    url: url.url,
    shortUrl: url.shortUrl,
    dateTime: url.dateTime,
    totalClicks: url.click.reduce((sum, day) => sum + day.clicks, 0),
  }));
};
