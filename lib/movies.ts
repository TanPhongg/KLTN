import { db } from "@/db";
import { managedTitles } from "@/db/schema";
import { eq, desc } from "drizzle-orm";

export async function getPublishedMovies() {
  try {
    const movies = await db
      .select()
      .from(managedTitles) // Sửa thành managedTitles
      .where(eq(managedTitles.status, "published")) // Sửa thành managedTitles
      .orderBy(desc(managedTitles.createdAt)); // Sửa thành managedTitles

    return movies;
  } catch (error) {
    console.error("Lỗi khi lấy danh sách phim từ Supabase:", error);
    return [];
  }
}
