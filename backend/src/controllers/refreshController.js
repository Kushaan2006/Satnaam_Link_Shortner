import { deleteSession, getSession } from "../services/sessionService.js";
import { generateAccessToken } from "../utils/generateTokens.js";
import { refreshCookieOptions } from "../utils/cookieOptions.js";
import prisma from "../config/prisma.js";

export const refreshController = async (req, res) => {
  try {
    const refreshToken = req.cookies.refreshToken;
    if (!refreshToken) {
      return res.status(401).json({
        message: "No refresh session",
      });
    }
    const userId = await getSession(refreshToken);
    if (!userId) {
      return res.status(401).json({
        message: "Invalid or Session Expired",
      });
    }

    const user = await prisma.user.findUnique({
      where: {
        id: Number(userId),
      },
      select: {
        id: true,
        name: true,
        email: true,
      },
    });

    // The session can outlive the user (e.g. the account was deleted).
    // Drop the orphaned session so the client stops retrying with it.
    if (!user) {
      await deleteSession(refreshToken);
      res.clearCookie("refreshToken", refreshCookieOptions);
      return res.status(401).json({
        message: "Invalid or Session Expired",
      });
    }

    const accessToken = generateAccessToken(Number(userId));

    console.log(`${user.id} - ${user.email} - Welcome Back!`);

    return res.status(200).json({
      accessToken,
      user,
    });
  } catch (error) {
    console.error(`Refresh failed - ${error}`);
    console.error(error);
    return res.status(500).json({
      message: "Could not refresh the session",
    });
  }
};
