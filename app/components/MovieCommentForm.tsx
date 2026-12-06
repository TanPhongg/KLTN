"use client";

import { useActionState, useEffect, useRef } from "react";
import { addMovieComment, type CommentActionState } from "@/lib/comments";

type MovieCommentFormProps = {
  movieId: string;
  userId: string;
  profileId: string;
};

const initialState: CommentActionState = { ok: false };

export default function MovieCommentForm({
  movieId,
  userId,
  profileId,
}: MovieCommentFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, isPending] = useActionState(
    addMovieComment,
    initialState,
  );

  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
    }
  }, [state.ok]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="mb-8 space-y-4 bg-gray-950 p-4 rounded-xl border border-gray-800"
    >
      <input type="hidden" name="movieId" value={movieId} />
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="profileId" value={profileId} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <input
          type="text"
          name="userName"
          placeholder="Tên hiển thị của bạn..."
          required
          className="bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-red-500 text-white"
        />
        <select
          name="rating"
          required
          defaultValue="5"
          className="bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-red-500 text-yellow-400 font-bold"
        >
          <option value="5">⭐⭐⭐⭐⭐ (5/5 Tuyệt vời)</option>
          <option value="4">⭐⭐⭐⭐ (4/5 Khá hay)</option>
          <option value="3">⭐⭐⭐ (3/5 Bình thường)</option>
          <option value="2">⭐⭐ (2/5 Tạm được)</option>
          <option value="1">⭐ (1/5 Tệ)</option>
        </select>
      </div>

      <textarea
        name="comment"
        rows={3}
        placeholder="Cảm nhận của bạn về bộ phim này..."
        required
        className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:outline-none focus:border-red-500 text-white"
      />

      {state.message ? (
        <p
          className={`text-sm ${
            state.ok ? "text-emerald-400" : "text-red-400"
          }`}
        >
          {state.message}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isPending}
        className="bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium px-6 py-2 rounded-lg text-sm transition shadow"
      >
        {isPending ? "Đang gửi..." : "Gửi đánh giá"}
      </button>
    </form>
  );
}
