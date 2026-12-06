import { getMovieComments } from "@/lib/comments";
import MovieCommentForm from "./MovieCommentForm";

type MovieCommentsProps = {
  movieId: string;
  userId: string;
  profileId: string;
};

export default async function MovieComments({
  movieId,
  userId,
  profileId,
}: MovieCommentsProps) {
  const comments = await getMovieComments(movieId);

  const avgRating =
    comments.length > 0
      ? (
          comments.reduce((acc, curr) => acc + curr.rating, 0) / comments.length
        ).toFixed(1)
      : "Chưa có";

  return (
    <div className="mt-8 bg-gray-900 border border-gray-800 rounded-2xl p-6 text-white shadow-xl">
      <div className="flex justify-between items-center mb-6">
        <h3 className="text-xl font-bold">💬 Đánh giá & Bình luận</h3>
        <span className="bg-yellow-500/10 text-yellow-400 border border-yellow-500/20 px-3 py-1 rounded-full text-sm font-semibold">
          ⭐ {avgRating} / 5 ({comments.length} đánh giá)
        </span>
      </div>

      <MovieCommentForm
        movieId={movieId}
        userId={userId}
        profileId={profileId}
      />

      <div className="space-y-4">
        {comments.length === 0 ? (
          <p className="text-gray-500 text-center py-4">
            Chưa có bình luận nào. Hãy là người đầu tiên đánh giá bộ phim này!
          </p>
        ) : (
          comments.map((item) => (
            <div
              key={item.id}
              className="bg-gray-950 p-4 rounded-xl border border-gray-800/60"
            >
              <div className="flex justify-between items-center mb-2">
                <span className="font-semibold text-gray-200">
                  {item.userName}
                </span>
                <span className="text-yellow-400 text-sm">
                  {"⭐".repeat(item.rating)}
                </span>
              </div>
              <p className="text-gray-300 text-sm">{item.comment}</p>
              <span className="text-xs text-gray-500 mt-2 block">
                {new Date(item.createdAt).toLocaleDateString("vi-VN")}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}