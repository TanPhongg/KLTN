import { getPublishedMovies } from "@/lib/movies";

export default async function HomePage() {
  // Lấy danh sách phim trực tiếp từ Supabase PostgreSQL
  const movies = await getPublishedMovies();

  return (
    <main className="min-h-screen bg-[#0f1014] text-white p-8">
      <div className="max-w-7xl mx-auto">
        <header className="mb-8 flex justify-between items-center">
          <h1 className="text-3xl font-extrabold tracking-wide text-red-500">CineWave Hub</h1>
          <span className="text-sm bg-gray-800 px-3 py-1 rounded-full text-gray-300 border border-gray-700">
            Trạng thái: Đã kết nối Supabase 🚀
          </span>
        </header>

        <section className="mb-6">
          <h2 className="text-xl font-bold mb-4 text-gray-200">🎬 Phim Quản Lý Từ Database</h2>
        </section>

        {movies.length === 0 ? (
          <div className="bg-gray-900 border border-dashed border-gray-700 rounded-xl p-8 text-center text-gray-400">
            <p className="mb-2 text-lg">Chưa có bộ phim nào ở trạng thái <code className="text-yellow-400 font-semibold">published</code> trong Database.</p>
            <p className="text-sm text-gray-500">Hãy mở Drizzle Studio hoặc Supabase Dashboard, thêm một phim mới vào bảng <code className="text-indigo-400">managed_titles</code> và đổi status thành <code className="text-yellow-400">published</code> nhé!</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
            {movies.map((movie) => (
              <div key={movie.id} className="bg-gray-900 rounded-xl overflow-hidden border border-gray-800 shadow-lg flex flex-col justify-between hover:scale-105 transition duration-300">
                <div>
                  {movie.posterUrl ? (
                    <img src={movie.posterUrl} alt={movie.title} className="w-full h-64 object-cover" />
                  ) : (
                    <div className="w-full h-64 bg-gray-800 flex items-center justify-center text-gray-500 text-sm">Không có Poster</div>
                  )}
                  <div className="p-4">
                    <h3 className="font-bold text-base truncate mb-1" title={movie.title}>{movie.title}</h3>
                    <p className="text-xs text-gray-400 mb-2">{movie.releaseYear} • {movie.contentType}</p>
                    <p className="text-xs text-gray-300 line-clamp-2">{movie.synopsis}</p>
                  </div>
                </div>
                <div className="p-4 pt-0">
                  <button className="w-full bg-red-600 hover:bg-red-700 text-white py-2 rounded-lg font-medium text-xs transition shadow">
                    Xem Ngay
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}