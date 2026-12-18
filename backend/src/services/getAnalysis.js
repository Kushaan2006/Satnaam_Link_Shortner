import prisma from "../config/prisma.js";
import { flushPendingClicks } from "./flushPendingClicks.js";

export const getAnalysis = async (urlId) => {
  await flushPendingClicks([urlId]);
  const analytics = await prisma.clicks.findMany({
    where: {
      urlId,
    },
    orderBy: {
      date: "asc",
    },
  });
  return analytics;
};
