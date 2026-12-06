"use server";

import { env } from "cloudflare:workers";
import { revalidatePath } from "next/cache";
import { ensureDatabase } from "@/db/runtime";
import { getMongoDb } from "@/lib/mongodb";

export type MovieComment = {
  id: string;
  userId: string;
  profileId: string;
  movieId: string;
  userName: string;
  rating: number;
  comment: string;
  createdAt: string;
};

export type CommentActionState = {
  ok: boolean;
  message?: string;
};

function database() {
  if (!env.DB) {
    throw new Error("CineWave database binding is unavailable.");
  }
  return env.DB;
}

export async function getMovieComments(movieId: string): Promise<MovieComment[]> {
  try {
    const db = await getMongoDb();
    const docs = await db
      .collection("comments")
      .find({ movieId })
      .sort({ createdAt: -1 })
      .toArray();

    if (docs.length > 0) {
      return docs.map((d, idx) => ({
        id: String(d.id ?? d._id ?? `${movieId}-${idx}`),
        userId: String(d.userId ?? d.user_id ?? ""),
        profileId: String(d.profileId ?? d.profile_id ?? ""),
        movieId: String(d.movieId ?? d.movie_id ?? movieId),
        userName: String(d.userName ?? d.user_name ?? "Người xem"),
        rating: Number(d.rating ?? 5),
        comment: String(d.comment ?? d.content ?? ""),
        createdAt: String(d.createdAt ?? d.created_at ?? new Date().toISOString()),
      }));
    }
  } catch (mongoError) {
    console.warn("[getMovieComments] Mongo fallback:", mongoError);
  }

  try {
    await ensureDatabase();
    const result = await database()
      .prepare(
        `SELECT
          id,
          user_id AS userId,
          profile_id AS profileId,
          movie_id AS movieId,
          user_name AS userName,
          rating,
          comment,
          created_at AS createdAt
        FROM movie_comments
        WHERE movie_id = ?
        ORDER BY created_at DESC`,
      )
      .bind(movieId)
      .all<MovieComment>();

    return result.results ?? [];
  } catch (error) {
    console.error("Lỗi lấy bình luận:", error);
    return [];
  }
}

export async function addMovieComment(
  _prevState: CommentActionState,
  formData: FormData,
): Promise<CommentActionState> {
  const movieId = String(formData.get("movieId") ?? "").trim();
  const userId = String(formData.get("userId") ?? "").trim();
  const profileId = String(formData.get("profileId") ?? "").trim();
  const userName = String(formData.get("userName") ?? "").trim().slice(0, 80);
  const rating = Number(formData.get("rating"));
  const comment = String(formData.get("comment") ?? "").trim().slice(0, 1000);

  if (!movieId || !userId || !profileId) {
    return { ok: false, message: "Thiếu thông tin phiên đăng nhập hoặc ID phim." };
  }
  if (!userName || !comment) {
    return { ok: false, message: "Vui lòng nhập tên hiển thị và nội dung bình luận." };
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, message: "Số sao đánh giá phải từ 1 đến 5." };
  }

  const nowIso = new Date().toISOString();
  const commentId = crypto.randomUUID();

  try {
    await ensureDatabase();
    await database()
      .prepare(
        `INSERT INTO movie_comments (
          id, user_id, profile_id, movie_id, user_name, rating, comment, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(commentId, userId, profileId, movieId, userName, rating, comment, nowIso)
      .run();

    const db = await getMongoDb();
    await db.collection("comments").insertOne({
      id: commentId,
      userId,
      profileId,
      movieId,
      userName,
      rating,
      comment,
      createdAt: nowIso,
    });

    await db.collection("analytics_events").insertOne({
      userId,
      profileId,
      eventType: "comment.created",
      movieId,
      rating,
      category: "essential",
      createdAt: nowIso,
    });

    revalidatePath(`/watch/${movieId}`);
    revalidatePath(`/title/${movieId}`);
    return { ok: true, message: "Đã gửi đánh giá thành công." };
  } catch (error) {
    console.error("Lỗi khi đăng bình luận:", error);
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Không thể lưu bình luận.",
    };
  }
}

